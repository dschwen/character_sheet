import { parseRulesCharacter } from "./campaign-rules.mjs";
import { randomUUID } from "node:crypto";
import { commitDocument } from "@dnd/rules-core";
import { rulesEngineOf } from "../src/lib/system-packages.mjs";
import { RequestError } from "./campaign-errors.mjs";

export function endCampaignCast(db, campaignId, casterId) {
  const cast = db
    .prepare(
      "UPDATE campaign_casts SET ended=1 WHERE campaign_id=? AND caster_id=? AND ended=0 RETURNING id",
    )
    .get(campaignId, casterId);
  if (cast) {
    db.prepare(
      `UPDATE characters SET revision=revision+1 WHERE id!=? AND id IN
      (SELECT target_id FROM campaign_cast_targets WHERE cast_id=?)`,
    ).run(casterId, cast.id);
    db.prepare("DELETE FROM campaign_cast_timers WHERE cast_id=?").run(cast.id);
  }
}

export function campaignEffects(db, campaignId, targetId) {
  return db
    .prepare(
      `SELECT c.id AS castId, c.status_id AS statusId, caster.name AS casterName
     FROM campaign_cast_targets t JOIN campaign_casts c ON t.cast_id=c.id
     JOIN characters caster ON c.caster_id=caster.id
     WHERE c.campaign_id=? AND t.target_id=? AND c.ended=0 ORDER BY c.id`,
    )
    .all(campaignId, targetId);
}

/** Ends the casting of a character who no longer concentrates on its spell. */
export function endLapsedCast(db, rules, campaignId, character, sheet) {
  const { rulesPackage } = rules;
  const cast = db
    .prepare("SELECT status_id AS statusId FROM campaign_casts WHERE caster_id=? AND ended=0")
    .get(character.id);
  const input = { character, packages: [rulesPackage], sheet };
  const sustained = rules.campaign.sharedCasts.sustained;
  if (cast && !rulesEngineOf(rulesPackage).read(sustained, [cast.statusId], input))
    endCampaignCast(db, campaignId, character.id);
}

/** Casts a spell on characters of a campaign. */
export function applySharedCast(db, rules, campaignId, caster, targets, spell) {
  const { rulesPackage } = rules;
  const { character } = parseRulesCharacter(rules, JSON.parse(caster.document));
  const result = rulesEngineOf(rulesPackage).read(
    rules.campaign.sharedCasts.cast,
    [spell.spellId, spell.slotLevel, targets.length],
    { character, packages: [rulesPackage] },
  );
  if (result.error !== undefined) throw new RequestError(422, result.error);
  const proposal = {
    caster: parseRulesCharacter(rules, commitDocument(character, { state: result.state }))
      .character,
    statusId: result.statusId,
  };
  endCampaignCast(db, campaignId, caster.id);
  db.prepare("UPDATE characters SET document=?,revision=revision+1 WHERE id=?").run(
    JSON.stringify(proposal.caster),
    caster.id,
  );
  const castId = randomUUID();
  db.prepare(
    "INSERT INTO campaign_casts (id,campaign_id,caster_id,status_id) VALUES (?,?,?,?)",
  ).run(castId, campaignId, caster.id, proposal.statusId);
  const attach = db.prepare("INSERT INTO campaign_cast_targets (cast_id,target_id) VALUES (?,?)");
  const bump = db.prepare("UPDATE characters SET revision=revision+1 WHERE id=?");
  for (const target of targets) {
    attach.run(castId, target.id);
    if (target.id !== caster.id) bump.run(target.id);
  }
  return { castId, caster: proposal.caster };
}
