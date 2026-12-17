import { createHash, randomUUID } from "node:crypto";
import { characterDocumentSchema } from "@dnd/character-model";
import { commitDocument, openRules } from "@dnd/rules-core";
import { packageManifest } from "../src/lib/system-packages.mjs";
import { endCampaignCast } from "./campaign-casting.mjs";
import { RequestError } from "./campaign-errors.mjs";
import { removeCharacterFromEncounter, touchEncounter } from "./campaign-encounters.mjs";
import { syncCharacterTimers } from "./campaign-status-timers.mjs";
import {
  documentSystem,
  parseRulesCharacter,
  pinColumns,
  resolveCampaignPin,
} from "./campaign-rules.mjs";

function parsePersonalCharacter(systems, input) {
  const system = documentSystem(input);
  if (typeof system !== "string" || !Object.hasOwn(systems, system))
    throw new RequestError(400, "Invalid character system.");
  return parseRulesCharacter(systems[system], input).character;
}

export function initPersonalCharacters(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS personal_characters (
    id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users, name TEXT NOT NULL,
    document TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS browser_character_imports (
    owner_id TEXT NOT NULL REFERENCES users, source_key TEXT NOT NULL, character_id TEXT NOT NULL,
    document_hash TEXT NOT NULL, revision INTEGER NOT NULL, PRIMARY KEY(owner_id, source_key)
  )`);
  for (const table of ["characters", "personal_characters"]) {
    // Keep the authoritative server revision. Older documents also carried a client revision.
    if (
      !db
        .prepare(`PRAGMA table_info(${table})`)
        .all()
        .some(({ name }) => name === "created_at")
    ) {
      db.exec(`
        SAVEPOINT character_dates;
        ALTER TABLE ${table} ADD COLUMN created_at TEXT;
        ALTER TABLE ${table} ADD COLUMN updated_at TEXT;
        UPDATE ${table} SET
          created_at=coalesce(json_extract(document,'$.metadata.createdAt'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          updated_at=coalesce(json_extract(document,'$.metadata.updatedAt'),strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          document=CASE WHEN json_type(document,'$.metadata') IS NULL THEN document
                        ELSE json_remove(document,'$.metadata') END;
        RELEASE character_dates;
      `);
    }
    // This covers all write paths, including commands that update several sheets atomically.
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS ${table}_insert_dates AFTER INSERT ON ${table} BEGIN
        UPDATE ${table} SET created_at=coalesce(NEW.created_at,strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=NEW.id;
      END;
      CREATE TRIGGER IF NOT EXISTS ${table}_edit_date AFTER UPDATE OF revision ON ${table} BEGIN
        UPDATE ${table} SET updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=NEW.id;
      END;
    `);
  }
}

export function checkCharacterQuota(db, owner, campaign, moving = false) {
  if (
    !moving &&
    db
      .prepare(
        "SELECT (SELECT count(*) FROM personal_characters WHERE owner_id=?) + (SELECT count(*) FROM characters WHERE owner_id=?) AS n",
      )
      .get(owner, owner).n >= 200
  )
    throw new RequestError(409, "You can store up to 200 characters.");
  if (
    campaign &&
    db.prepare("SELECT count(*) AS n FROM characters WHERE campaign_id=?").get(campaign).n >= 200
  )
    throw new RequestError(409, "This campaign already has 200 characters.");
}

export function listCharacters(db, owner) {
  return {
    viewerId: owner,
    characters: db
      .prepare(
        `
      SELECT id,name,revision,created_at AS createdAt,updated_at AS updatedAt,NULL AS campaignId,NULL AS campaignName,
        coalesce(json_extract(document, '$.system'), json_extract(document, '$.ruleset.system')) AS system,
        coalesce(json_extract(document, '$.edition'), json_extract(document, '$.ruleset.edition')) AS edition
      FROM personal_characters WHERE owner_id=?
      UNION ALL
      SELECT ch.id,ch.name,ch.revision,ch.created_at,ch.updated_at,c.id,c.name,r.system_id,r.edition FROM characters ch
      JOIN campaigns c ON c.id=ch.campaign_id JOIN campaign_rules r ON r.campaign_id=c.id
      JOIN active_campaign_members m ON m.campaign_id=c.id AND m.user_id=ch.owner_id
      WHERE ch.owner_id=? ORDER BY name,id
    `,
      )
      .all(owner, owner),
  };
}

export function personalCharacters(
  db,
  { path, method, body, user, systems, transaction, events, response, sessionHash },
) {
  const match = /^\/api\/characters(?:\/([\w-]+)\/(edit\/events|edit|assign|delete|rename))?$/.exec(
    path,
  );
  const missing = () => new RequestError(404, "Character not found.");
  if (!match) throw missing();
  const [, id, action] = match;
  if (!id) {
    if (method === "GET") return listCharacters(db, user.id);
    const parsed = parsePersonalCharacter(systems, body.character);
    if (body.browserSource !== undefined) {
      if (
        typeof body.browserSource !== "string" ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(body.browserSource)
      )
        throw new RequestError(400, "Invalid browser character identifier.");
      const source = body.browserSource;
      const hash = createHash("sha256").update(JSON.stringify(parsed)).digest("hex");
      const result = transaction(() => {
        const prior = db
          .prepare("SELECT * FROM browser_character_imports WHERE owner_id=? AND source_key=?")
          .get(user.id, source);
        if (prior?.document_hash === hash) return { id: prior.character_id };
        const character = { ...parsed, id: prior?.character_id ?? randomUUID() };
        const document = JSON.stringify(character);
        if (prior) {
          const updated = db
            .prepare(
              `UPDATE personal_characters SET name=?,document=?,revision=revision+1
              WHERE owner_id=? AND id=? AND revision=?
              AND coalesce(json_extract(document, '$.system'), json_extract(document, '$.ruleset.system'))=?`,
            )
            .run(
              character.name,
              document,
              user.id,
              character.id,
              prior.revision,
              documentSystem(character),
            );
          if (!updated.changes)
            throw new RequestError(
              409,
              "The server copy changed or moved. Your browser copy is still available.",
            );
          db.prepare(
            "UPDATE browser_character_imports SET document_hash=?,revision=revision+1 WHERE owner_id=? AND source_key=?",
          ).run(hash, user.id, source);
        } else {
          checkCharacterQuota(db, user.id);
          db.prepare(
            "INSERT INTO personal_characters (id,owner_id,name,document) VALUES (?,?,?,?)",
          ).run(character.id, user.id, character.name, document);
          db.prepare("INSERT INTO browser_character_imports VALUES (?,?,?,?,1)").run(
            user.id,
            source,
            character.id,
            hash,
          );
        }
        return { id: character.id };
      });
      events.notify(user.id);
      return result;
    }
    checkCharacterQuota(db, user.id);
    const character = { ...parsed, id: randomUUID() };
    db.prepare("INSERT INTO personal_characters (id,owner_id,name,document) VALUES (?,?,?,?)").run(
      character.id,
      user.id,
      character.name,
      JSON.stringify(character),
    );
    return { id: character.id };
  }
  const row = db
    .prepare(
      "SELECT name,document,revision,created_at FROM personal_characters WHERE id=? AND owner_id=?",
    )
    .get(id, user.id);
  if (!row) throw missing();
  if (action === "edit/events" && method === "GET") {
    const read =
      db.prepare(`SELECT c.revision FROM personal_characters c JOIN sessions s ON s.user_id=c.owner_id
      WHERE c.id=? AND c.owner_id=? AND s.hash=? AND s.expires>?`);
    events.subscribe(
      user.id,
      response,
      () => read.get(id, user.id, sessionHash, Date.now())?.revision,
    );
    return;
  }
  if (action === "edit" && method === "GET") {
    const character = JSON.parse(row.document);
    const rules = systems[documentSystem(character)];
    return {
      character,
      revision: row.revision,
      bundleDigest: rules.bundleDigest,
      packageVersion: rules.packageVersion,
      effects: [],
      viewerId: user.id,
    };
  }
  if (method !== "POST") throw missing();
  if (body.expectedRevision !== row.revision)
    throw new RequestError(
      409,
      `The server has revision ${row.revision}. Reload the saved sheet before making this change.`,
    );
  if (action === "delete") {
    if (body.confirm !== row.name) throw new RequestError(400, "Confirm this character's name.");
    db.prepare("DELETE FROM personal_characters WHERE id=? AND owner_id=?").run(id, user.id);
    events.notify(user.id);
    return {};
  }
  if (action === "assign") {
    const document = JSON.parse(row.document);
    const campaign =
      typeof body.campaignId === "string" &&
      db
        .prepare(
          `SELECT c.id,${pinColumns} FROM campaigns c
      JOIN active_campaign_members m ON c.id=m.campaign_id JOIN campaign_rules r ON r.campaign_id=c.id
      WHERE c.id=? AND m.user_id=?`,
        )
        .get(body.campaignId, user.id);
    if (!campaign) throw new RequestError(404, "Choose a campaign you belong to.");
    if (documentSystem(document) !== campaign.systemId)
      throw new RequestError(409, "The character and campaign use different game systems.");
    checkCharacterQuota(db, user.id, campaign.id, true);
    const rules = resolveCampaignPin(systems, campaign);
    if (!rules) throw new RequestError(409, "The campaign uses a different rules build.");
    const { character } = parseRulesCharacter(rules, document);
    transaction(() => {
      db.prepare(
        "INSERT INTO characters (id,campaign_id,owner_id,source_id,name,document,revision,created_at) VALUES (?,?,?,?,?,?,?,?)",
      ).run(id, campaign.id, user.id, id, row.name, row.document, row.revision + 1, row.created_at);
      db.prepare("DELETE FROM personal_characters WHERE id=?").run(id);
      if (rules.campaign?.effectTimers) syncCharacterTimers(db, rules, campaign.id, character);
      touchEncounter(db, campaign.id);
    });
    events.notify(user.id);
    events.notify(campaign.id);
    return { id, campaignId: campaign.id };
  }
  if (action !== "edit" && action !== "rename") throw missing();
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (action === "rename" && (!name || name.length > 80))
    throw new RequestError(400, "Enter a name of 1 to 80 characters.");
  const existing = JSON.parse(row.document);
  const input = action === "rename" ? { ...existing, name } : body.character;
  const parsed = parsePersonalCharacter(systems, input);
  if (parsed.id !== id || parsed.system !== existing.system)
    throw new RequestError(400, "Expected a valid document for this character.");
  db.prepare("UPDATE personal_characters SET name=?,document=?,revision=revision+1 WHERE id=?").run(
    parsed.name,
    JSON.stringify(parsed),
    id,
  );
  events.notify(user.id);
  return { revision: row.revision + 1, effects: [] };
}

export function deleteCampaignCharacter(db, campaign, id) {
  endCampaignCast(db, campaign, id);
  db.prepare(
    "DELETE FROM campaign_cast_timers WHERE cast_id IN (SELECT id FROM campaign_casts WHERE caster_id=?)",
  ).run(id);
  db.prepare(
    "DELETE FROM campaign_cast_targets WHERE target_id=? OR cast_id IN (SELECT id FROM campaign_casts WHERE caster_id=?)",
  ).run(id, id);
  db.prepare("DELETE FROM campaign_casts WHERE caster_id=?").run(id);
  db.prepare("DELETE FROM campaign_character_timers WHERE character_id=?").run(id);
  db.prepare("DELETE FROM characters WHERE campaign_id=? AND id=?").run(campaign, id);
  removeCharacterFromEncounter(db, campaign, id);
}

/** Ends the Concentration of a character whose campaign cast stays behind. */
function withoutConcentration(json) {
  const character = characterDocumentSchema.parse(JSON.parse(json));
  const manifest = packageManifest(character.ruleset.system);
  if (!manifest) throw new Error(`No package is installed for ${character.ruleset.system}.`);
  const state = openRules(manifest.rules).read(manifest.campaign.sharedCasts.abandoned, [
    character.state,
  ]);
  return commitDocument(character, { state });
}

export function savePersonalCopy(db, row) {
  const casting = db
    .prepare("SELECT 1 FROM campaign_casts WHERE caster_id=? AND ended=0")
    .get(row.id);
  const document = casting ? JSON.stringify(withoutConcentration(row.document)) : row.document;
  db.prepare(
    "INSERT INTO personal_characters (id,owner_id,name,document,revision,created_at) VALUES (?,?,?,?,?,?)",
  ).run(row.id, row.owner_id, row.name, document, row.revision + 1, row.created_at);
}

export function deleteCampaign(db, campaign) {
  const rows = db
    .prepare(
      `SELECT c.id,c.name,c.owner_id,c.document,c.revision,c.created_at
    FROM characters c LEFT JOIN account_auth a ON a.user_id=c.owner_id
    WHERE c.campaign_id=? AND coalesce(a.deleted,0)=0`,
    )
    .all(campaign);
  for (const row of rows) savePersonalCopy(db, row);
  db.prepare(
    "DELETE FROM campaign_cast_targets WHERE cast_id IN (SELECT id FROM campaign_casts WHERE campaign_id=?)",
  ).run(campaign);
  db.prepare(
    "DELETE FROM campaign_cast_timers WHERE cast_id IN (SELECT id FROM campaign_casts WHERE campaign_id=?)",
  ).run(campaign);
  db.prepare(
    "DELETE FROM campaign_character_timers WHERE character_id IN (SELECT id FROM characters WHERE campaign_id=?)",
  ).run(campaign);
  for (const table of [
    "campaign_casts",
    "campaign_commands",
    "campaign_rolls",
    "characters",
    "invitations",
    "removed_campaign_members",
    "members",
    "campaign_encounters",
    "campaign_rules",
  ]) {
    db.prepare(`DELETE FROM ${table} WHERE campaign_id=?`).run(campaign);
  }
  db.prepare("DELETE FROM campaigns WHERE id=?").run(campaign);
}
