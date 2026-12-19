import { readBoard, updateBoard } from "./campaign-board.mjs";
import { campaignPasskeys, initPasskeys } from "./campaign-passkeys.mjs";
import {
  auditRequest,
  checkStructure,
  clientAddress,
  securityHeaders,
  trafficLimits,
} from "./campaign-security.mjs";
import { checkFactor } from "./campaign-factor.mjs";
// Run from the repository root with Node 24.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { campaignEffects, endLapsedCast } from "./campaign-casting.mjs";
import { campaignCommandDefinitions, runCampaignCommand } from "./campaign-commands.mjs";
import { RequestError } from "./campaign-errors.mjs";
import {
  descendingInitiative,
  loadCampaignSystems,
  parseRulesCharacter,
  pinColumns,
  resolveCampaignPin,
  writeCampaignPin,
} from "./campaign-rules.mjs";
import { emptyTeamEncounter } from "../../../packages/system-workflows/encounter.mjs";
import { campaignSheetEvents } from "./campaign-events.mjs";
import { loadEncounter, touchEncounter } from "./campaign-encounters.mjs";
import { syncCharacterTimers } from "./campaign-status-timers.mjs";
import {
  diceStyle,
  listCampaignRolls,
  saveGmRollVisibility,
  recordCampaignRoll,
  saveDiceStyle,
} from "./campaign-rolls.mjs";
import { serveExport } from "./serve-export.mjs";
import {
  accountAdmin,
  accountSecurity,
  authenticateAccount,
  initAccounts,
  redeemAccountToken,
} from "./campaign-accounts.mjs";
import {
  checkCharacterQuota,
  deleteCampaign,
  deleteCampaignCharacter,
  initPersonalCharacters,
  personalCharacters,
  savePersonalCopy,
} from "./campaign-characters.mjs";

const day = 86400000;
const token = () => randomBytes(32).toString("base64url");
const digest = (value) => createHash("sha256").update(value).digest("hex");

export function openDatabase(filename) {
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 3000;
    PRAGMA max_page_count = 262144;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, key_hash TEXT NOT NULL UNIQUE
    );
    CREATE TABLE IF NOT EXISTS sessions (
      hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS campaigns (id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS campaign_boards (
      campaign_id TEXT PRIMARY KEY REFERENCES campaigns ON DELETE CASCADE,
      revision INTEGER NOT NULL, public_revision INTEGER NOT NULL, entries TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS campaign_rules (
      campaign_id TEXT PRIMARY KEY REFERENCES campaigns, engine_version TEXT NOT NULL, bundle_digest TEXT NOT NULL,
      system_id TEXT NOT NULL, edition TEXT NOT NULL, package_version TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS campaign_encounters (
      campaign_id TEXT PRIMARY KEY REFERENCES campaigns, revision INTEGER NOT NULL, state TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS members (
      campaign_id TEXT NOT NULL REFERENCES campaigns, user_id TEXT NOT NULL REFERENCES users,
      role TEXT NOT NULL CHECK(role IN ('gm','player')), PRIMARY KEY(campaign_id,user_id)
    );
    CREATE TABLE IF NOT EXISTS removed_campaign_members (
      campaign_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY(campaign_id,user_id),
      FOREIGN KEY(campaign_id,user_id) REFERENCES members(campaign_id,user_id)
    );
    CREATE VIEW IF NOT EXISTS active_campaign_members AS
      SELECT m.campaign_id,m.user_id,m.role FROM members m
      LEFT JOIN removed_campaign_members r ON r.campaign_id=m.campaign_id AND r.user_id=m.user_id
      WHERE r.user_id IS NULL;
    CREATE TABLE IF NOT EXISTS invitations (
      hash TEXT PRIMARY KEY, campaign_id TEXT NOT NULL REFERENCES campaigns, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS characters (
      id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL, owner_id TEXT NOT NULL,
      source_id TEXT NOT NULL, name TEXT NOT NULL, document TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1 CHECK(revision >= 1),
      UNIQUE(campaign_id,owner_id,source_id),
      FOREIGN KEY(campaign_id,owner_id) REFERENCES members(campaign_id,user_id)
    );
    CREATE TABLE IF NOT EXISTS campaign_casts (
      id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL REFERENCES campaigns,
      caster_id TEXT NOT NULL REFERENCES characters, status_id TEXT NOT NULL,
      ended INTEGER NOT NULL DEFAULT 0 CHECK(ended IN (0,1))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS campaign_active_caster ON campaign_casts(caster_id) WHERE ended=0;
    CREATE TABLE IF NOT EXISTS campaign_cast_targets (
      cast_id TEXT NOT NULL REFERENCES campaign_casts, target_id TEXT NOT NULL REFERENCES characters,
      PRIMARY KEY(cast_id,target_id)
    );
    CREATE INDEX IF NOT EXISTS campaign_effect_target ON campaign_cast_targets(target_id);
    CREATE TABLE IF NOT EXISTS campaign_character_timers (
      character_id TEXT NOT NULL REFERENCES characters, kind TEXT NOT NULL,
      effect_id TEXT NOT NULL, expires_round INTEGER NOT NULL,
      PRIMARY KEY(character_id,kind,effect_id)
    );
    CREATE TABLE IF NOT EXISTS campaign_cast_timers (
      cast_id TEXT PRIMARY KEY REFERENCES campaign_casts, expires_round INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS campaign_commands (
      campaign_id TEXT NOT NULL REFERENCES campaigns, actor_id TEXT NOT NULL REFERENCES users,
      request_id TEXT NOT NULL, payload TEXT NOT NULL, result TEXT NOT NULL,
      PRIMARY KEY(campaign_id,actor_id,request_id)
    );
    CREATE TABLE IF NOT EXISTS dice_preferences (
      user_id TEXT PRIMARY KEY REFERENCES users, color TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dice_faces (
      user_id TEXT PRIMARY KEY REFERENCES users, low TEXT NOT NULL, high TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS campaign_rolls (
      sequence INTEGER PRIMARY KEY AUTOINCREMENT, campaign_id TEXT NOT NULL REFERENCES campaigns,
      user_id TEXT NOT NULL REFERENCES users, request_id TEXT NOT NULL,
      actor_name TEXT NOT NULL, character_name TEXT, color TEXT NOT NULL,
      low_face TEXT NOT NULL DEFAULT '1', high_face TEXT NOT NULL DEFAULT '20',
      secret INTEGER NOT NULL DEFAULT 0, dice TEXT,
      label TEXT NOT NULL, expression TEXT NOT NULL, detail TEXT NOT NULL,
      total INTEGER NOT NULL, created_at TEXT NOT NULL,
      UNIQUE(campaign_id,user_id,request_id)
    );
    CREATE TABLE IF NOT EXISTS gm_roll_visibility (
      campaign_id TEXT NOT NULL REFERENCES campaigns, user_id TEXT NOT NULL REFERENCES users,
      public INTEGER NOT NULL, PRIMARY KEY(campaign_id,user_id)
    );
    CREATE INDEX IF NOT EXISTS campaign_command_history ON campaign_commands(campaign_id);
    CREATE TRIGGER IF NOT EXISTS retain_roll_history AFTER INSERT ON campaign_rolls BEGIN
      DELETE FROM campaign_rolls WHERE campaign_id=NEW.campaign_id AND sequence<=(
        SELECT sequence FROM campaign_rolls WHERE campaign_id=NEW.campaign_id
        ORDER BY sequence DESC LIMIT 1 OFFSET 10000
      );
    END;
    CREATE TRIGGER IF NOT EXISTS retain_command_history AFTER INSERT ON campaign_commands BEGIN
      DELETE FROM campaign_commands WHERE campaign_id=NEW.campaign_id AND rowid<=(
        SELECT rowid FROM campaign_commands WHERE campaign_id=NEW.campaign_id
        ORDER BY rowid DESC LIMIT 1 OFFSET 10000
      );
    END;
    CREATE INDEX IF NOT EXISTS campaign_roll_sequence ON campaign_rolls(campaign_id,sequence);
  `);
  // Rolls kept before secret GM rolls and replays have the defaults of these columns.
  const rollColumns = new Set(
    db
      .prepare("PRAGMA table_info(campaign_rolls)")
      .all()
      .map(({ name }) => name),
  );
  for (const [column, definition] of [
    ["low_face", "TEXT NOT NULL DEFAULT '1'"],
    ["high_face", "TEXT NOT NULL DEFAULT '20'"],
    ["secret", "INTEGER NOT NULL DEFAULT 0"],
    ["dice", "TEXT"],
  ])
    if (!rollColumns.has(column))
      db.exec(`ALTER TABLE campaign_rolls ADD COLUMN ${column} ${definition}`);
  initAccounts(db);
  initPasskeys(db);
  initPersonalCharacters(db);
  return db;
}

function nameValue(value) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 80)
    throw new RequestError(400, "Enter a name of 1 to 80 characters.");
  return value.trim();
}

export function createUser(db, name) {
  const key = token();
  db.prepare("INSERT INTO users VALUES (?, ?, ?)").run(randomUUID(), nameValue(name), digest(key));
  return key;
}

export function rotateUserKey(db, name) {
  const key = token();
  return transaction(db, () => {
    const user = db
      .prepare(
        `UPDATE users SET key_hash=? WHERE name=? AND id NOT IN
        (SELECT user_id FROM account_auth WHERE deleted=1 OR password_hash IS NOT NULL) RETURNING id`,
      )
      .get(digest(key), nameValue(name));
    if (!user) throw new RequestError(404, "Active legacy key account not found.");
    db.prepare("DELETE FROM sessions WHERE user_id=?").run(user.id);
    db.prepare("DELETE FROM passkeys WHERE user_id=?").run(user.id);
    return key;
  });
}

export function revokeUserSessions(db, name) {
  const user = db.prepare("SELECT id FROM users WHERE name=?").get(nameValue(name));
  if (!user) throw new RequestError(404, "Account not found.");
  return db.prepare("DELETE FROM sessions WHERE user_id=?").run(user.id).changes;
}

export function transaction(db, operation) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = operation();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

async function jsonBody(request, limit) {
  if (request.headers["content-type"]?.split(";")[0] !== "application/json")
    throw new RequestError(415, "Expected JSON.");
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new RequestError(413, "Character document is too large.");
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    checkStructure(value);
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
  } catch (error) {
    if (error instanceof RequestError) throw error;
    /* Invalid JSON. */
  }
  throw new RequestError(400, "Expected a JSON object.");
}

export function campaignServer(
  db,
  { origin: configuredOrigin, root, proxy = undefined, loopback = "127.0.0.1" },
) {
  const limits = trafficLimits();
  const systems = loadCampaignSystems();
  const commands = new Map(
    Object.values(systems).map((rules) => [rules.bundleDigest, campaignCommandDefinitions(rules)]),
  );
  const events = campaignSheetEvents();
  let pendingFiles = 0;
  const publicOrigin = () => configuredOrigin ?? "http://" + loopback + ":" + server.address().port;
  const passkeys = campaignPasskeys(db, publicOrigin);
  const cookie = (value, seconds) =>
    `campaign_session=${value}; HttpOnly; SameSite=Strict; Path=/api/; Max-Age=${seconds}${publicOrigin().startsWith("https:") ? "; Secure" : ""}`;
  const missing = () => new RequestError(404, "Campaign resource not found.");
  const atomic = (operation) => transaction(db, operation);

  function signIn(response, userId) {
    const session = token();
    db.prepare("DELETE FROM account_tokens WHERE expires<=?").run(Date.now());
    db.prepare("DELETE FROM authenticators WHERE enabled=0 AND expires<=?").run(Date.now());
    db.prepare("DELETE FROM sessions WHERE expires<=?").run(Date.now());
    db.prepare("INSERT INTO sessions VALUES (?,?,?)").run(
      digest(session),
      userId,
      Date.now() + 7 * day,
    );
    db.prepare(
      "DELETE FROM sessions WHERE user_id=? AND hash NOT IN (SELECT hash FROM sessions WHERE user_id=? ORDER BY expires DESC,rowid DESC LIMIT 12)",
    ).run(userId, userId);
    response.viewer = userId;
    response.appendHeader("Set-Cookie", cookie(session, 7 * 86400));
    return {};
  }

  async function api(request, response, path, ip) {
    const method = request.method;
    if (method !== "GET" && method !== "POST") throw new RequestError(405, "Unsupported method.");
    if (
      method === "POST" &&
      (proxy || request.headers.origin) &&
      request.headers.origin !== publicOrigin()
    )
      throw new RequestError(403, "Origin is not permitted.");
    const auth = [
      "/api/passkeys/options",
      "/api/passkeys/login",
      "/api/login",
      "/api/register",
      "/api/reset-password",
    ].includes(path);
    if (method === "POST" && auth) {
      limits.count("auth:" + ip, 30);
      limits.count("auth-global", 120);
    }
    const usingPasskey = path === "/api/passkeys/login";
    const sizeLimit =
      usingPasskey || path === "/api/security/passkeys/register"
        ? 32768
        : auth || path.startsWith("/api/security/passkeys/")
          ? 4096
          : 512 * 1024;
    const body = method === "POST" ? await jsonBody(request, sizeLimit) : {};
    if (path === "/api/passkeys/options" && method === "POST") return passkeys.options(response);
    if ((path === "/api/login" || usingPasskey) && method === "POST") {
      const success = usingPasskey ? undefined : limits.login(body.username);
      const id = usingPasskey
        ? await passkeys.login(request, response, body.passkey)
        : await authenticateAccount(db, body);
      if (!id)
        throw new RequestError(
          401,
          typeof body.key === "string" ? "Invalid access key." : "Invalid username or password.",
        );
      const verified = limits.login("factor:" + id);
      checkFactor(db, id, body.otp);
      verified?.();
      success?.();
      return signIn(response, id);
    }
    if (method === "POST" && (path === "/api/register" || path === "/api/reset-password")) {
      if (typeof body.code === "string") limits.count("token:" + digest(body.code), 10, 300000);
      const id = await redeemAccountToken(
        db,
        atomic,
        body,
        path === "/api/register" ? "invite" : "reset",
      );
      return signIn(response, id);
    }
    const session = /(?:^|;\s*)campaign_session=([\w-]+)/.exec(request.headers.cookie ?? "")?.[1];
    const user =
      session &&
      db
        .prepare(
          `SELECT u.id,u.name,coalesce(a.admin,0) AS admin FROM users u JOIN sessions s ON s.user_id=u.id
           LEFT JOIN account_auth a ON a.user_id=u.id WHERE s.hash=? AND s.expires>? AND coalesce(a.deleted,0)=0`,
        )
        .get(digest(session), Date.now());
    if (method === "GET" && (path === "/api/session" || path === "/api/session.json"))
      return {
        signedIn: Boolean(user),
        available: true,
        ...(user ? { userId: user.id, user } : {}),
      };
    if (!user) throw new RequestError(401, "Sign in to use this feature.");
    response.viewer = user.id;
    limits.count("user:" + user.id, 600);
    if (method === "POST") limits.count("write:" + user.id, 150);
    if (method === "GET" && (path.endsWith("/events") || path === "/api/live-events"))
      limits.stream(response, user.id);
    if (body.expectedViewer !== undefined && body.expectedViewer !== user.id)
      throw new RequestError(
        401,
        "Your signed-in account changed. Sign in again to sync this character.",
      );
    if (path === "/api/live-events" && method === "GET") {
      const sessionHash = digest(session);
      const isSignedIn = db.prepare(
        `SELECT 1 FROM sessions s LEFT JOIN account_auth a ON a.user_id=s.user_id
         WHERE s.hash=? AND s.expires>? AND coalesce(a.deleted,0)=0`,
      );
      const member = db.prepare(
        "SELECT 1 FROM active_campaign_members WHERE campaign_id=? AND user_id=?",
      );
      events.subscribeChanges(
        response,
        () => isSignedIn.get(sessionHash, Date.now()) !== undefined,
        (scope) => scope === user.id || member.get(scope, user.id) !== undefined,
      );
      return;
    }
    const passkeyAction = /^\/api\/security\/passkeys\/(options|register|remove)$/.exec(path)?.[1];
    if (method === "POST" && passkeyAction) {
      limits.count("security:" + user.id, 10, 300000);
      return passkeys.manage(passkeyAction, user, digest(session), body, atomic);
    }
    if (path === "/api/security") {
      if (method === "POST") limits.count("security:" + user.id, 10, 300000);
      return accountSecurity(db, user, digest(session), method, body, atomic);
    }
    if (path.startsWith("/api/admin/")) {
      if (method === "POST") limits.count("admin:" + user.id, 30);
      const result = accountAdmin(db, path, method, body, user, atomic, publicOrigin());
      for (const campaign of result.campaigns ?? []) {
        touchEncounter(db, campaign.id);
        events.notify(campaign.id);
      }
      return result;
    }
    if (path === "/api/characters" || path.startsWith("/api/characters/")) {
      return personalCharacters(db, {
        path,
        method,
        body,
        user,
        systems,
        transaction: atomic,
        events,
        response,
        sessionHash: digest(session),
      });
    }
    if (path === "/api/dice-preferences") {
      return method === "GET"
        ? diceStyle(db, user.id)
        : atomic(() => saveDiceStyle(db, user.id, body));
    }
    if (path === "/api/logout" && method === "POST") {
      db.prepare("DELETE FROM sessions WHERE hash=?").run(digest(session));
      response.setHeader("Set-Cookie", cookie("", 0));
      return {};
    }
    if (path === "/api/campaigns" && method === "GET") {
      const campaigns = db
        .prepare(
          `SELECT c.id,c.name,m.role,${pinColumns} FROM campaigns c
           JOIN active_campaign_members m ON m.campaign_id=c.id
           JOIN campaign_rules r ON r.campaign_id=c.id WHERE m.user_id=? ORDER BY c.name,c.id`,
        )
        .all(user.id)
        .map((campaign) => ({
          ...campaign,
          rulesAvailable: !!resolveCampaignPin(systems, campaign),
        }));
      return {
        user,
        campaigns,
        systems: Object.values(systems).map(({ systemId, edition, label, packageVersion }) => ({
          systemId,
          edition,
          label,
          packageVersion,
        })),
      };
    }
    if (path === "/api/campaigns" && method === "POST") {
      if (
        db
          .prepare(
            "SELECT count(*) AS n FROM active_campaign_members WHERE user_id=? AND role='gm'",
          )
          .get(user.id).n >= 50
      )
        throw new RequestError(409, "You can manage up to 50 campaigns.");
      const { systemId } = body;
      if (typeof systemId !== "string" || !Object.hasOwn(systems, systemId))
        throw new RequestError(400, "Choose an installed game system.");
      const rules = systems[systemId];
      const id = randomUUID();
      return transaction(db, () => {
        db.prepare("INSERT INTO campaigns VALUES (?,?)").run(id, nameValue(body.name));
        writeCampaignPin(db, id, rules);
        db.prepare("INSERT INTO members VALUES (?,?,'gm')").run(id, user.id);
        return { id };
      });
    }
    if (path === "/api/join" && method === "POST") {
      return transaction(db, () => {
        const hash = digest(typeof body.code === "string" ? body.code : "");
        const invite = db
          .prepare("SELECT campaign_id AS id FROM invitations WHERE hash=? AND expires>?")
          .get(hash, Date.now());
        if (!invite) throw new RequestError(404, "Invitation is invalid or expired.");
        if (
          db
            .prepare("SELECT count(*) AS n FROM active_campaign_members WHERE campaign_id=?")
            .get(invite.id).n >= 100
        )
          throw new RequestError(409, "The campaign is full.");
        const added = db
          .prepare("INSERT OR IGNORE INTO members VALUES (?,?,'player')")
          .run(invite.id, user.id);
        const restored = db
          .prepare("DELETE FROM removed_campaign_members WHERE campaign_id=? AND user_id=?")
          .run(invite.id, user.id);
        if (!added.changes && !restored.changes)
          throw new RequestError(409, "You already belong to this campaign.");
        db.prepare("DELETE FROM invitations WHERE hash=?").run(hash);
        return { id: invite.id };
      });
    }
    const match =
      /^\/api\/campaigns\/([\w-]+)(?:\/(invite|characters|commands|rolls|encounter|members|delete|board)(?:\/([\w-]+)(?:\/(edit\/events|edit|action-options|delete|rename|unassign))?)?)?$/.exec(
        path,
      );
    if (!match) throw missing();
    const [, id, action, characterId, characterAction] = match;
    const membership = db
      .prepare(
        `SELECT role,${pinColumns}
                FROM active_campaign_members m JOIN campaign_rules r ON r.campaign_id=m.campaign_id
                WHERE m.campaign_id=? AND m.user_id=?`,
      )
      .get(id, user.id);
    if (!membership) throw missing();
    const installedRules = resolveCampaignPin(systems, membership);
    function requireRules() {
      if (!installedRules)
        throw new RequestError(
          503,
          "This campaign's pinned rules build is unavailable. Members can still download their sheets.",
        );
      return installedRules;
    }
    function requireDescendingInitiative() {
      if (!descendingInitiative(installedRules))
        throw new RequestError(
          409,
          "Automated encounters and casting are unavailable for this system.",
        );
    }
    function executeCommand(command) {
      const rules = requireRules();
      const result = atomic(() =>
        runCampaignCommand(
          {
            db,
            rules,
            definitions: commands.get(rules.bundleDigest),
            campaignId: id,
            user,
            role: membership.role,
          },
          command,
        ),
      );
      events.notify(id);
      return result;
    }
    if (action === "delete" && !characterId && method === "POST") {
      if (membership.role !== "gm")
        throw new RequestError(403, "Only the GM can delete this campaign.");
      if (body.confirm !== db.prepare("SELECT name FROM campaigns WHERE id=?").get(id).name)
        throw new RequestError(400, "Confirm the campaign name.");
      atomic(() => deleteCampaign(db, id, systems));
      events.notify(id);
      return {};
    }
    if (action === "members" && characterId && !characterAction && method === "POST") {
      if (membership.role !== "gm")
        throw new RequestError(403, "Only the GM can manage membership.");
      if (characterId === user.id || !["remove", "transfer-gm"].includes(body.action))
        throw new RequestError(400, "Choose another campaign member and a membership action.");
      transaction(db, () => {
        const member = db
          .prepare("SELECT user_id FROM active_campaign_members WHERE campaign_id=? AND user_id=?")
          .get(id, characterId);
        if (!member) throw missing();
        if (body.action === "remove")
          db.prepare("INSERT INTO removed_campaign_members VALUES (?,?)").run(id, characterId);
        else {
          db.prepare("UPDATE members SET role='player' WHERE campaign_id=? AND user_id=?").run(
            id,
            user.id,
          );
          db.prepare("UPDATE members SET role='gm' WHERE campaign_id=? AND user_id=?").run(
            id,
            characterId,
          );
        }
        touchEncounter(db, id);
      });
      events.notify(id);
      return {};
    }
    if (action === "board" && !characterAction) {
      if (!requireRules().panels?.board) throw missing();
      if (characterId && characterId !== membership.role)
        throw new RequestError(403, "Your role changed. Refresh the roster.");
      if (method === "GET") return readBoard(db, id, membership.role);
      if (method === "POST") {
        const result = atomic(() => updateBoard(db, id, membership.role, body));
        events.notify(result.publishedChange ? id : user.id);
        return result.snapshot;
      }
      throw missing();
    }
    if (action === "rolls" && !characterAction) {
      if (!characterId && method === "GET")
        return listCampaignRolls(db, id, user.id, membership.role);
      if (characterId === "visibility" && method === "POST") {
        if (membership.role !== "gm")
          throw new RequestError(403, "Only the GM chooses whether players see the GM's rolls.");
        const result = saveGmRollVisibility(db, id, user.id, body);
        events.notify(id);
        return result;
      }
      if (!characterId && method === "POST") {
        const result = transaction(db, () =>
          recordCampaignRoll(db, id, user, membership.role, body),
        );
        events.notify(id);
        return result;
      }
      if (characterId === "events" && method === "GET") {
        const readCursor = db.prepare(
          `SELECT (SELECT coalesce(max(r.sequence),0) FROM campaign_rolls r WHERE r.campaign_id=m.campaign_id
             AND (r.secret=0 OR r.user_id=m.user_id OR m.role='gm')) AS cursor
           FROM active_campaign_members m JOIN sessions s ON s.user_id=m.user_id
           WHERE m.campaign_id=? AND s.hash=? AND s.expires>?`,
        );
        const sessionHash = digest(session);
        events.subscribe(id, response, () => readCursor.get(id, sessionHash, Date.now())?.cursor);
        return;
      }
      throw missing();
    }
    const rulesAvailable = !!installedRules;
    if (action === "encounter" && !characterAction) {
      const team = installedRules?.encounter;
      if (!team) requireDescendingInitiative();
      const includePermissions = (state) => ({
        ...state,
        canManage: membership.role === "gm",
        rulesAvailable,
        ...(team
          ? {
              definition: team,
              effectTimers: !!installedRules.campaign.effectTimers,
              teamEncounter: state.teamEncounter ?? emptyTeamEncounter(),
              delayedInitiative: installedRules.delayedInitiative,
              initiativeBenefits:
                state.teamEncounter?.id &&
                state.initiativeBenefitUses?.encounterId !== state.teamEncounter.id
                  ? undefined
                  : installedRules.initiativeBenefits,
            }
          : {}),
        characters:
          membership.role === "gm"
            ? db
                .prepare(
                  team
                    ? `SELECT c.id,c.name FROM characters c JOIN active_campaign_members m
                  ON m.campaign_id=c.campaign_id AND m.user_id=c.owner_id
                  WHERE c.campaign_id=? ORDER BY c.name,c.id`
                    : "SELECT id,name FROM characters WHERE campaign_id=? ORDER BY name,id",
                )
                .all(id)
            : [],
      });
      if (!characterId && method === "GET") return includePermissions(loadEncounter(db, id));
      if (characterId === "events" && method === "GET") {
        const sessionHash = digest(session);
        const readCursor = db.prepare(
          `SELECT COALESCE(e.revision,0) AS cursor FROM active_campaign_members m
           JOIN sessions s ON s.user_id=m.user_id LEFT JOIN campaign_encounters e ON e.campaign_id=m.campaign_id
           WHERE m.campaign_id=? AND s.hash=? AND s.expires>?`,
        );
        events.subscribe(id, response, () => readCursor.get(id, sessionHash, Date.now())?.cursor);
        return;
      }
      throw missing();
    }
    if (!action && method === "GET") {
      return {
        viewerRole: membership.role,
        panels: installedRules?.panels?.render(db, id),
        rules: {
          systemId: membership.systemId,
          edition: membership.edition,
          packageVersion: membership.packageVersion,
          descendingInitiative: descendingInitiative(installedRules),
          teamEncounter: !!installedRules?.encounter,
          engineVersion: membership.engineVersion,
          bundleDigest: membership.bundleDigest,
          available: rulesAvailable,
        },
        members: db
          .prepare(
            "SELECT u.id,u.name,m.role FROM active_campaign_members m JOIN users u ON m.user_id=u.id WHERE m.campaign_id=? ORDER BY u.name",
          )
          .all(id),
        characters: db
          .prepare(
            "SELECT c.id,c.name,c.owner_id AS ownerId,u.name AS owner,c.revision FROM characters c JOIN users u ON c.owner_id=u.id WHERE c.campaign_id=? ORDER BY c.name,c.id",
          )
          .all(id),
      };
    }
    if (action === "invite" && !characterId && method === "POST") {
      if (membership.role !== "gm") throw new RequestError(403, "Only the GM can invite players.");
      limits.count("invite:" + user.id, 30);
      db.prepare("DELETE FROM invitations WHERE expires<=?").run(Date.now());
      const code = token();
      db.prepare("INSERT INTO invitations VALUES (?,?,?)").run(digest(code), id, Date.now() + day);
      return { code };
    }
    if (action === "commands" && !characterId && method === "POST") return executeCommand(body);
    if (action === "characters" && !characterId && method === "POST") {
      const rules = requireRules();
      checkCharacterQuota(db, user.id, id);
      const { character } = parseRulesCharacter(rules, body.character);
      const copy = { ...character, id: randomUUID() };
      const result = transaction(db, () => {
        const inserted = db
          .prepare(
            "INSERT INTO characters (id,campaign_id,owner_id,source_id,name,document) VALUES (?,?,?,?,?,?) ON CONFLICT(campaign_id,owner_id,source_id) DO NOTHING",
          )
          .run(copy.id, id, user.id, character.id, copy.name, JSON.stringify(copy));
        if (!inserted.changes)
          throw new RequestError(409, "This character has already been imported.");
        if (rules.campaign?.effectTimers) syncCharacterTimers(db, rules, id, copy);
        touchEncounter(db, id);
        return { id: copy.id };
      });
      events.notify(id);
      return result;
    }
    if (action === "characters" && characterId) {
      const row = db
        .prepare(
          "SELECT name,document,revision,owner_id,created_at FROM characters WHERE campaign_id=? AND id=?",
        )
        .get(id, characterId);
      if (!row) throw missing();
      if (!characterAction && method === "GET") return JSON.parse(row.document);
      if (!characterAction) throw missing();
      if (membership.role !== "gm" && row.owner_id !== user.id)
        throw new RequestError(403, "Only the character owner or campaign GM can edit this sheet.");
      if (characterAction === "delete" && method === "POST") {
        if (body.expectedRevision !== row.revision)
          throw new RequestError(409, "The sheet changed. Refresh the roster and try again.");
        if (body.confirm !== row.name) throw new RequestError(400, "Confirm the character name.");
        atomic(() => deleteCampaignCharacter(db, id, characterId));
        events.notify(id);
        return {};
      }
      if (characterAction === "unassign" && method === "POST") {
        if (row.owner_id !== user.id)
          throw new RequestError(403, "Only the owner can move this character.");
        if (body.expectedRevision !== row.revision)
          throw new RequestError(
            409,
            "The sheet changed. Refresh the character list and try again.",
          );
        atomic(() => {
          savePersonalCopy(db, { ...row, id: characterId }, systems);
          deleteCampaignCharacter(db, id, characterId);
        });
        events.notify(id);
        events.notify(user.id);
        return {};
      }
      if (["delete", "rename", "unassign"].includes(characterAction) && method !== "POST")
        throw missing();
      const rules = requireRules();
      if (characterAction === "action-options") {
        if (method !== "GET") throw missing();
        const actionId = new URL(request.url, publicOrigin()).searchParams.get("action");
        const definition = commands.get(rules.bundleDigest)?.get(actionId);
        if (!definition?.presentation || !definition.options) throw missing();
        const character = parseRulesCharacter(rules, JSON.parse(row.document)).character;
        const choices = definition.options(character);
        const characters = db
          .prepare(
            "SELECT id,name,revision,document FROM characters WHERE campaign_id=? ORDER BY name,id",
          )
          .all(id)
          .flatMap(({ id, name, revision, document }) => {
            if (definition.eligibleTarget) {
              const { character: target } = parseRulesCharacter(rules, JSON.parse(document));
              if (!definition.eligibleTarget(target)) return [];
            }
            return [{ id, name, revision }];
          });
        return { choices, revision: row.revision, characters };
      }
      if (characterAction === "edit/events") {
        if (method !== "GET") throw missing();
        const readRevision = db.prepare(
          `SELECT c.revision FROM characters c
           JOIN campaign_rules r ON r.campaign_id=c.campaign_id
           JOIN active_campaign_members m ON m.campaign_id=c.campaign_id
           JOIN sessions s ON s.user_id=m.user_id
           WHERE c.campaign_id=? AND c.id=? AND s.hash=? AND s.expires>?
             AND (m.role='gm' OR c.owner_id=m.user_id)
             AND r.system_id=? AND r.edition=? AND r.engine_version=? AND r.bundle_digest=?
             AND (r.package_version IS NULL OR r.package_version=?)`,
        );
        const sessionHash = digest(session);
        events.subscribe(
          id,
          response,
          () =>
            readRevision.get(
              id,
              characterId,
              sessionHash,
              Date.now(),
              rules.systemId,
              rules.edition,
              rules.engineVersion,
              rules.bundleDigest,
              rules.packageVersion,
            )?.revision,
        );
        return;
      }
      if (method === "GET") {
        const { character } = parseRulesCharacter(rules, JSON.parse(row.document));
        const targetedActions = [...commands.get(rules.bundleDigest).values()]
          .filter(({ presentation, visible }) => presentation && (!visible || visible(character)))
          .map(({ presentation }) => presentation);
        return {
          character,
          revision: row.revision,
          bundleDigest: rules.bundleDigest,
          packageVersion: rules.packageVersion,
          teamEncounter: !!rules.encounter,
          descendingInitiative: descendingInitiative(rules),
          effects: campaignEffects(db, id, characterId),
          viewerId: user.id,
          targetedActions,
        };
      }
      if (!Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 1)
        throw new RequestError(400, "A positive expected revision is required.");
      const input =
        characterAction === "rename"
          ? { ...JSON.parse(row.document), name: nameValue(body.name) }
          : body.character;
      const { character, evaluation } = parseRulesCharacter(rules, input);
      if (character.id !== characterId)
        throw new RequestError(400, "Expected a valid document for this campaign character.");
      const result = transaction(db, () => {
        const updated = db
          .prepare(
            "UPDATE characters SET name=?, document=?, revision=revision+1 WHERE campaign_id=? AND id=? AND revision=? RETURNING revision",
          )
          .get(character.name, JSON.stringify(character), id, characterId, body.expectedRevision);
        if (!updated) {
          const current = db
            .prepare("SELECT revision FROM characters WHERE campaign_id=? AND id=?")
            .get(id, characterId);
          throw new RequestError(
            409,
            `The server has revision ${current.revision}. Your edits are still open. Export your draft or reload the saved sheet before editing again.`,
          );
        }
        if (rules.campaign?.sharedCasts) endLapsedCast(db, rules, id, character, evaluation);
        if (rules.campaign?.effectTimers) syncCharacterTimers(db, rules, id, character);
        if (row.name !== character.name) touchEncounter(db, id);
        return { revision: updated.revision, effects: campaignEffects(db, id, characterId) };
      });
      events.notify(id);
      return result;
    }
    throw missing();
  }
  const server = createServer(async (request, response) => {
    try {
      securityHeaders(response, publicOrigin().startsWith("https:"));
      const ip = clientAddress(request, proxy);
      const path = new URL(request.url, publicOrigin()).pathname;
      auditRequest(request, response, path, ip);
      limits.count("ip:" + ip, 1200);
      limits.count("all", 6000);
      if (!path.startsWith("/api/")) {
        if (!["GET", "HEAD"].includes(request.method))
          throw new RequestError(405, "Unsupported method.");
        if (pendingFiles >= 32) throw new RequestError(429, "Server busy. Try again shortly.");
        pendingFiles++;
        response.once("close", () => {
          pendingFiles--;
        });
        await serveExport(root, path, response);
        return;
      }
      response.setHeader("Cache-Control", "no-store");
      response.setHeader("Content-Type", "application/json; charset=utf-8");
      const result = await api(request, response, path, ip);
      if (result !== undefined) response.end(JSON.stringify(result));
    } catch (error) {
      response.statusCode = error instanceof RequestError ? error.status : 500;
      if (response.statusCode === 429)
        response.setHeader("Retry-After", String(error.retryAfter ?? 60));
      if (response.statusCode === 500) console.error("Request failed", error.code ?? error.name);
      response.end(
        JSON.stringify({
          error: response.statusCode === 500 ? "Server error." : error.message,
          issues: error instanceof RequestError ? error.issues : undefined,
        }),
      );
    }
  });
  server.maxConnections = 512;
  server.headersTimeout = 15000;
  server.requestTimeout = 30000;
  server.setTimeout(45000);
  return server;
}
