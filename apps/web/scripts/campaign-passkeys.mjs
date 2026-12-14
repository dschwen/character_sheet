import { randomBytes } from "node:crypto";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { authenticateAccount } from "./campaign-accounts.mjs";
import { RequestError } from "./campaign-errors.mjs";
import { checkFactor } from "./campaign-factor.mjs";

const timeout = 120000;
const maxKeys = 10;
const rejected = () =>
  new RequestError(401, "Passkey verification failed. Start again or use another sign-in method.");

export function initPasskeys(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS passkeys (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users, label TEXT NOT NULL,
    public_key BLOB NOT NULL, counter INTEGER NOT NULL, created INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS passkeys_owner ON passkeys(user_id);`);
}

// A single campaign process owns the outstanding ceremonies. Restarting invalidates them.
export function campaignPasskeys(db, origin) {
  const pending = new Map();
  const rpID = () => new URL(origin()).hostname;
  const secure = () => origin().startsWith("https:");
  const cookieName = () => (secure() ? "__Host-campaign_passkey" : "campaign_passkey");
  function remember(key, challenge, extra = {}) {
    const now = Date.now();
    for (const [id, item] of pending) if (item.expires <= now) pending.delete(id);
    if (pending.size >= 512)
      throw new RequestError(429, "Too many pending requests. Try again shortly.");
    pending.set(key, { ...extra, challenge, expires: now + timeout });
  }
  function take(key) {
    const item = pending.get(key);
    pending.delete(key);
    if (!item || item.expires <= Date.now()) throw rejected();
    return item;
  }
  function setCookie(response, value) {
    response.appendHeader(
      "Set-Cookie",
      cookieName() +
        "=" +
        value +
        "; Path=/; SameSite=Strict; HttpOnly; Max-Age=" +
        (value ? timeout / 1000 : 0) +
        (secure() ? "; Secure" : ""),
    );
  }
  function expected(challenge) {
    return {
      expectedChallenge: challenge,
      expectedOrigin: origin(),
      expectedRPID: rpID(),
      requireUserVerification: true,
    };
  }
  async function options(response) {
    const data = await generateAuthenticationOptions({
      rpID: rpID(),
      userVerification: "required",
      timeout,
    });
    const token = randomBytes(32).toString("base64url");
    remember("login:" + token, data.challenge);
    setCookie(response, token);
    return data;
  }

  async function login(request, response, assertion) {
    const prefix = cookieName() + "=";
    const token = request.headers.cookie
      ?.split(/;\s*/)
      .find((value) => value.startsWith(prefix))
      ?.slice(prefix.length);
    setCookie(response, "");
    const { challenge } = take("login:" + token);
    if (typeof assertion?.id !== "string") throw rejected();
    const row = db
      .prepare("SELECT id,user_id,public_key,counter FROM passkeys WHERE id=?")
      .get(assertion.id);
    if (!row || assertion.response?.userHandle !== Buffer.from(row.user_id).toString("base64url"))
      throw rejected();
    const result = await verifyAuthenticationResponse({
      ...expected(challenge),
      response: assertion,
      credential: { id: row.id, publicKey: row.public_key, counter: row.counter },
    }).catch(() => {
      throw rejected();
    });
    if (!result.verified) throw rejected();
    // Recheck ownership, revocation and the counter after asynchronous signature verification.
    const update = db
      .prepare(
        `UPDATE passkeys SET counter=? WHERE id=? AND user_id=? AND counter=? AND public_key=?
      AND NOT EXISTS (SELECT 1 FROM account_auth WHERE user_id=? AND deleted=1)`,
      )
      .run(
        result.authenticationInfo.newCounter,
        row.id,
        row.user_id,
        row.counter,
        row.public_key,
        row.user_id,
      );
    if (!update.changes) throw rejected();
    return row.user_id;
  }

  const list = (id) =>
    db.prepare("SELECT id,label,created FROM passkeys WHERE user_id=? ORDER BY created").all(id);
  async function manage(action, user, session, body, atomic) {
    const current = () => {
      if (
        !db
          .prepare("SELECT 1 FROM sessions WHERE hash=? AND user_id=? AND expires>?")
          .get(session, user.id, Date.now())
      )
        throw rejected();
    };
    const key = "enroll:" + session;
    if (action === "register") {
      const { challenge, label } = take(key);
      const result = await verifyRegistrationResponse({
        ...expected(challenge),
        response: body.passkey,
        requireUserPresence: true,
      }).catch(() => {
        throw rejected();
      });
      if (!result.verified) throw rejected();
      const { id, publicKey, counter } = result.registrationInfo.credential;
      current();
      if (list(user.id).length >= maxKeys)
        throw new RequestError(409, "Remove a passkey before adding another.");
      const added = db
        .prepare("INSERT OR IGNORE INTO passkeys VALUES(?,?,?,?,?,?)")
        .run(id, user.id, label, publicKey, counter, Date.now());
      if (!added.changes) throw new RequestError(409, "That passkey is already registered.");
      return {};
    }
    const actor = await authenticateAccount(db, {
      username: user.name,
      password: body.password,
      key: body.key,
    });
    current();
    if (actor !== user.id) throw new RequestError(401, "Confirm your current sign-in credentials.");
    checkFactor(db, user.id, body.otp);
    if (action === "remove") {
      return atomic(() => {
        if (
          typeof body.id !== "string" ||
          !db.prepare("DELETE FROM passkeys WHERE id=? AND user_id=?").run(body.id, user.id).changes
        )
          throw new RequestError(404, "Passkey not found.");
        db.prepare("DELETE FROM sessions WHERE user_id=? AND hash<>?").run(user.id, session);
        return {};
      });
    }
    const label = typeof body.label === "string" ? body.label.trim() : "";
    if (!label || label.length > 60)
      throw new RequestError(400, "Give your passkey a name of up to 60 characters.");
    const existing = list(user.id);
    if (existing.length >= maxKeys)
      throw new RequestError(409, "Remove a passkey before adding another.");
    const data = await generateRegistrationOptions({
      rpID: rpID(),
      rpName: "Adventurer’s Ledger",
      userName: user.name,
      userID: Buffer.from(user.id),
      timeout,
      attestationType: "none",
      excludeCredentials: existing.map(({ id }) => ({ id })),
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    });
    remember(key, data.challenge, { label });
    return data;
  }
  return { options, login, manage };
}
