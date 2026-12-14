import { logSecurity } from "./campaign-security.mjs";
import { base32, checkFactor } from "./campaign-factor.mjs";
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import { RequestError } from "./campaign-errors.mjs";

const digest = (token) => createHash("sha256").update(token).digest("hex");
const secret = () => randomBytes(32).toString("base64url");
const password = z.string().min(12).max(128);
const username = z
  .string()
  .trim()
  .min(3)
  .max(40)
  .regex(/^[a-z0-9_.-]+$/i);
const validToken = z.string().regex(/^[a-zA-Z0-9_-]{43}$/);
const derive = promisify(scrypt);
let pendingHashes = 0;

const version = "scrypt-v2:";
async function passwordHash(value, salt = randomBytes(16).toString("hex"), legacy = false) {
  if (pendingHashes >= 3)
    throw new RequestError(429, "Too many sign-in requests. Try again shortly.");
  pendingHashes += 1;
  try {
    const hash = await derive(value, salt, 64, {
      N: legacy ? 16384 : 131072,
      r: 8,
      p: 1,
      maxmem: 160 * 1024 * 1024,
    });
    return (legacy ? "" : version) + salt + ":" + hash.toString("hex");
  } finally {
    pendingHashes -= 1;
  }
}

export function initAccounts(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS authenticators (
      user_id TEXT PRIMARY KEY REFERENCES users, secret BLOB NOT NULL, enabled INTEGER NOT NULL,
      expires INTEGER NOT NULL, counter INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS account_auth (
      user_id TEXT PRIMARY KEY REFERENCES users, password_hash TEXT, admin INTEGER NOT NULL DEFAULT 0,
      deleted INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS account_tokens (
      hash TEXT PRIMARY KEY, purpose TEXT NOT NULL CHECK(purpose IN ('invite','reset')),
      user_id TEXT REFERENCES users, expires INTEGER NOT NULL
    );
  `);
}

export function makeAdmin(db, name) {
  if (!name) throw new RequestError(400, "Use make-admin USERNAME.");
  const user = db
    .prepare(
      `SELECT u.id FROM users u LEFT JOIN account_auth a ON a.user_id=u.id
     WHERE u.name=? AND coalesce(a.deleted,0)=0`,
    )
    .get(name);
  if (!user) throw new RequestError(404, "Account not found.");
  db.prepare(
    `INSERT INTO account_auth (user_id,admin) VALUES (?,1)
    ON CONFLICT(user_id) DO UPDATE SET admin=1`,
  ).run(user.id);
}

export async function authenticateAccount(db, body) {
  if (typeof body.key === "string") {
    return db
      .prepare(
        `SELECT u.id FROM users u LEFT JOIN account_auth a ON a.user_id=u.id
      WHERE u.key_hash=? AND coalesce(a.deleted,0)=0 AND a.password_hash IS NULL`,
      )
      .get(digest(body.key))?.id;
  }
  const parsed = z.object({ username: z.string().trim().min(1).max(80), password }).safeParse(body);
  if (!parsed.success) return undefined;
  const entry = db
    .prepare(
      `SELECT u.id,a.password_hash FROM users u JOIN account_auth a ON a.user_id=u.id
     WHERE u.name=? AND a.deleted=0`,
    )
    .get(parsed.data.username);
  const stored = entry?.password_hash;
  const legacy = !!stored && !stored.startsWith(version);
  const salt = stored?.split(":").at(-2) ?? "0".repeat(32);
  const hash = await passwordHash(parsed.data.password, salt, legacy);
  const same =
    !!stored &&
    hash.length === stored.length &&
    timingSafeEqual(Buffer.from(hash), Buffer.from(stored));
  if (legacy && same) {
    const upgraded = await passwordHash(parsed.data.password);
    return db
      .prepare(
        "UPDATE account_auth SET password_hash=? WHERE user_id=? AND password_hash=? AND deleted=0 RETURNING user_id",
      )
      .get(upgraded, entry.id, stored)?.user_id;
  }
  if (!same) return undefined;
  // Recheck concurrent deletion or password reset after asynchronous key derivation.
  return db
    .prepare("SELECT user_id FROM account_auth WHERE user_id=? AND password_hash=? AND deleted=0")
    .get(entry.id, stored)?.user_id;
}

export async function redeemAccountToken(db, withTransaction, body, purpose) {
  const schema = z.object({ code: validToken, password });
  const parsed = (purpose === "invite" ? schema.extend({ username }) : schema).safeParse(body);
  if (!parsed.success)
    throw new RequestError(
      400,
      "Use a valid code and a password of 12 to 128 characters. New usernames must be 3 to 40 letters, numbers, dots, dashes, or underscores.",
    );
  const codeHash = digest(parsed.data.code);
  const findToken = db.prepare(
    "SELECT user_id FROM account_tokens WHERE hash=? AND purpose=? AND expires>?",
  );
  const expired = () => new RequestError(400, "This link or code is invalid or expired.");
  if (!findToken.get(codeHash, purpose, Date.now())) throw expired();
  const hash = await passwordHash(parsed.data.password);
  return withTransaction(() => {
    const token = findToken.get(codeHash, purpose, Date.now());
    if (!token) throw expired();
    let id = token.user_id;
    if (purpose === "invite") {
      if (db.prepare("SELECT 1 FROM users WHERE name=?").get(parsed.data.username))
        throw new RequestError(409, "That username is already in use.");
      id = randomUUID();
      db.prepare("INSERT INTO users VALUES (?,?,?)").run(
        id,
        parsed.data.username,
        digest(secret()),
      );
    } else {
      if (db.prepare("SELECT 1 FROM account_auth WHERE user_id=? AND deleted=1").get(id))
        throw expired();
      checkFactor(db, id, body.otp);
      db.prepare("DELETE FROM passkeys WHERE user_id=?").run(id);
      db.prepare("DELETE FROM sessions WHERE user_id=?").run(id);
    }
    db.prepare(
      `INSERT INTO account_auth (user_id,password_hash) VALUES (?,?)
      ON CONFLICT(user_id) DO UPDATE SET password_hash=excluded.password_hash`,
    ).run(id, hash);
    db.prepare("DELETE FROM account_tokens WHERE hash=?").run(codeHash);
    return id;
  });
}

export function accountAdmin(db, path, method, body, user, withTransaction, origin) {
  if (!user.admin) throw new RequestError(403, "Only an account admin can do that.");
  if (path === "/api/admin/accounts" && method === "GET") {
    return {
      users: db
        .prepare(
          `SELECT u.id,u.name,coalesce(a.admin,0) AS admin
      FROM users u LEFT JOIN account_auth a ON a.user_id=u.id WHERE coalesce(a.deleted,0)=0 ORDER BY u.name`,
        )
        .all(),
    };
  }
  if (path === "/api/admin/invite" && method === "POST") {
    const code = secret();
    db.prepare("INSERT INTO account_tokens VALUES (?,'invite',NULL,?)").run(
      digest(code),
      Date.now() + 86400000,
    );
    return { code, link: origin + "/#register=" + code };
  }
  const match = /^\/api\/admin\/accounts\/([\w-]+)\/(reset|delete)$/.exec(path);
  if (!match || method !== "POST") throw new RequestError(404, "Account resource not found.");
  const [, id, action] = match;
  return withTransaction(() => {
    const target = db
      .prepare(
        `SELECT u.name FROM users u LEFT JOIN account_auth a ON a.user_id=u.id
      WHERE u.id=? AND coalesce(a.deleted,0)=0`,
      )
      .get(id);
    if (!target) throw new RequestError(404, "Account not found.");
    if (action === "reset") {
      const code = secret();
      db.prepare("DELETE FROM account_tokens WHERE purpose='reset' AND user_id=?").run(id);
      db.prepare("INSERT INTO account_tokens VALUES (?,'reset',?,?)").run(
        digest(code),
        id,
        Date.now() + 3600000,
      );
      return { link: origin + "/#reset=" + code };
    }
    if (id === user.id || body.confirm !== target.name)
      throw new RequestError(400, "Confirm the username of another account.");
    if (db.prepare("SELECT 1 FROM active_campaign_members WHERE user_id=? AND role='gm'").get(id))
      throw new RequestError(
        409,
        "Transfer or delete this user's GM campaigns before deleting the account.",
      );
    const campaigns = db
      .prepare("SELECT campaign_id AS id FROM active_campaign_members WHERE user_id=?")
      .all(id);
    db.prepare(
      `INSERT INTO account_auth (user_id,deleted) VALUES (?,1)
      ON CONFLICT(user_id) DO UPDATE SET deleted=1,password_hash=NULL,admin=0`,
    ).run(id);
    db.prepare("DELETE FROM sessions WHERE user_id=?").run(id);
    db.prepare("DELETE FROM account_tokens WHERE user_id=?").run(id);
    db.prepare("DELETE FROM authenticators WHERE user_id=?").run(id);
    db.prepare("DELETE FROM passkeys WHERE user_id=?").run(id);
    db.prepare("DELETE FROM personal_characters WHERE owner_id=?").run(id);
    db.prepare("DELETE FROM browser_character_imports WHERE owner_id=?").run(id);
    db.prepare("DELETE FROM dice_preferences WHERE user_id=?").run(id);
    db.prepare("DELETE FROM dice_faces WHERE user_id=?").run(id);
    db.prepare(
      `INSERT OR IGNORE INTO removed_campaign_members SELECT campaign_id,user_id FROM members WHERE user_id=?`,
    ).run(id);
    return { campaigns };
  });
}

const reference = (hash) => createHash("sha256").update(hash).digest("hex");

export async function accountSecurity(db, user, current, method, body, atomic) {
  const id = user.id;
  const enabled = () =>
    !!db.prepare("SELECT 1 FROM authenticators WHERE user_id=? AND enabled=1").get(id);
  const sessions = () =>
    db
      .prepare(
        "SELECT hash,expires FROM sessions WHERE user_id=? AND expires>? ORDER BY expires DESC",
      )
      .all(id, Date.now());
  if (method === "GET")
    return {
      enabled: enabled(),
      passkeys: db
        .prepare("SELECT id,label,created FROM passkeys WHERE user_id=? ORDER BY created")
        .all(id),
      legacy: !db
        .prepare("SELECT 1 FROM account_auth WHERE user_id=? AND password_hash IS NOT NULL")
        .get(id),
      sessions: sessions().map(({ hash, expires }) => ({
        id: reference(hash),
        expires,
        current: hash === current,
      })),
    };
  const { action, otp } = body;
  if (action === "revoke") {
    const target = sessions().find(
      ({ hash }) => reference(hash) === body.sessionId && hash !== current,
    );
    if (!target) throw new RequestError(404, "Session no longer available.");
    db.prepare("DELETE FROM sessions WHERE hash=? AND user_id=?").run(target.hash, id);
  } else if (action === "revoke-others") {
    db.prepare("DELETE FROM sessions WHERE user_id=? AND hash<>?").run(id, current);
  } else {
    if (!["begin", "enable", "disable"].includes(action))
      throw new RequestError(400, "Unknown security action.");
    const actor = await authenticateAccount(db, {
      username: user.name,
      password: body.password,
      key: body.key,
    });
    if (actor !== id || !sessions().some(({ hash }) => hash === current))
      throw new RequestError(401, "Confirm your current sign-in credentials.");
    if (action === "begin") {
      if (enabled()) throw new RequestError(409, "An authenticator is already active.");
      const secret = randomBytes(20);
      db.prepare("INSERT OR REPLACE INTO authenticators VALUES (?,?,0,?,-1)").run(
        id,
        secret,
        Date.now() + 600000,
      );
      logSecurity("authenticator.begin", { actor: id });
      return { secret: base32(secret) };
    }
    atomic(() => {
      if (action === "enable") checkFactor(db, id, otp, true);
      else {
        checkFactor(db, id, otp);
        db.prepare("DELETE FROM authenticators WHERE user_id=?").run(id);
      }
      db.prepare("DELETE FROM sessions WHERE user_id=? AND hash<>?").run(id, current);
      db.prepare("DELETE FROM account_tokens WHERE user_id=?").run(id);
    });
  }
  logSecurity("security." + action, { actor: id });
  return {};
}
