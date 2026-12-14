// Offline import into an empty Compose volume. Never replace a live database.
import { createWriteStream, existsSync, linkSync, unlinkSync } from "node:fs";
import { pipeline } from "node:stream/promises";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  campaignPin,
  documentSystem,
  loadCampaignSystems,
  parseRulesCharacter,
  resolveCampaignPin,
} from "./campaign-rules.mjs";
import { checkStructure } from "./campaign-security.mjs";

process.umask(0o077);
const file = resolve(process.env.CAMPAIGN_DATA_DIR, "campaign.sqlite");
if (["", "-wal", "-shm", "-journal"].some((suffix) => existsSync(file + suffix)))
  throw new Error("Restore requires an empty database directory.");
const temp = file + ".import";
await pipeline(process.stdin, createWriteStream(temp, { flags: "wx", mode: 0o600 }));
try {
  const db = new DatabaseSync(temp, { readOnly: true });
  try {
    if (
      db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok" ||
      db.prepare("PRAGMA foreign_key_check").get()
    )
      throw new Error("Database integrity check failed.");
    const systems = loadCampaignSystems();
    const pins = new Map();
    for (const { id } of db.prepare("SELECT id FROM campaigns").iterate()) {
      const rules = resolveCampaignPin(systems, campaignPin(db, id));
      if (!rules) throw new Error("An installed rules release does not match a campaign pin.");
      pins.set(id, rules);
    }
    let checked = 0;
    for (const row of db
      .prepare(
        "SELECT document,campaign_id FROM characters UNION ALL SELECT document,NULL FROM personal_characters",
      )
      .iterate()) {
      const data = JSON.parse(row.document);
      checkStructure(data);
      const rules = row.campaign_id ? pins.get(row.campaign_id) : systems[documentSystem(data)];
      try {
        parseRulesCharacter(rules, data);
      } catch {
        throw new Error("Saved character failed validation. No database was installed.");
      }
      checked++;
    }
    console.info(
      "Verified database integrity,",
      pins.size,
      "campaigns and",
      checked,
      "characters.",
    );
  } finally {
    db.close();
  }
  linkSync(temp, file);
} finally {
  unlinkSync(temp);
}
