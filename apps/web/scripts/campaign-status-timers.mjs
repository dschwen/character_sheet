import { isDeepStrictEqual } from "node:util";
import { parseRulesCharacter } from "./campaign-rules.mjs";
import { commitDocument } from "@dnd/rules-core";
import { rulesEngineOf } from "../src/lib/system-packages.mjs";

/** Reads a rule that the package's `campaign.effectTimers` names. `rules` is the campaign's system. */
const timerRule = (rules, name, args, character) =>
  rulesEngineOf(rules.rulesPackage).read(rules.campaign.effectTimers[name], args, {
    character,
    packages: [rules.rulesPackage],
  });
const durationOf = (rules, id) => timerRule(rules, "duration", [id]) ?? undefined;
import { endLapsedCast } from "./campaign-casting.mjs";
import { loadEncounter } from "./campaign-encounters.mjs";

export function syncCharacterTimers(
  db,
  rules,
  campaignId,
  character,
  round = loadEncounter(db, campaignId).timedRounds,
) {
  // A spell cast on campaign characters has a timer of its own.
  const cast = db
    .prepare("SELECT status_id AS statusId FROM campaign_casts WHERE caster_id=? AND ended=0")
    .get(character.id);
  const sustainedByCast =
    !!cast &&
    rulesEngineOf(rules.rulesPackage).read(rules.campaign.sharedCasts.sustained, [cast.statusId], {
      character,
      packages: [rules.rulesPackage],
    });
  const effects = timerRule(rules, "effects", [sustainedByCast], character);
  const timers = db
    .prepare("SELECT kind,effect_id AS id FROM campaign_character_timers WHERE character_id=?")
    .all(character.id);
  const remove = db.prepare(
    "DELETE FROM campaign_character_timers WHERE character_id=? AND kind=? AND effect_id=?",
  );
  for (const timer of timers)
    if (!effects.some(({ kind, id }) => kind === timer.kind && id === timer.id))
      remove.run(character.id, timer.kind, timer.id);
  const add = db.prepare("INSERT OR IGNORE INTO campaign_character_timers VALUES (?,?,?,?)");
  for (const { kind, id } of effects) {
    const duration = durationOf(rules, id);
    if (duration !== undefined) add.run(character.id, kind, id, round + duration);
  }
}

export function syncCastTimer(
  db,
  rules,
  campaignId,
  castId,
  round = loadEncounter(db, campaignId).timedRounds,
) {
  const row = db
    .prepare("SELECT status_id FROM campaign_casts WHERE id=? AND campaign_id=? AND ended=0")
    .get(castId, campaignId);
  if (!row) return;
  const duration = durationOf(rules, row.status_id);
  if (duration !== undefined)
    db.prepare("INSERT OR IGNORE INTO campaign_cast_timers VALUES (?,?)").run(
      castId,
      round + duration,
    );
}

export function updateStatusTimers(db, rules, campaignId, round, initial) {
  if (initial) {
    for (const { id } of db
      .prepare("SELECT id FROM campaign_casts WHERE campaign_id=? AND ended=0")
      .all(campaignId))
      syncCastTimer(db, rules, campaignId, id, round);
    for (const { document } of db
      .prepare("SELECT document FROM characters WHERE campaign_id=?")
      .all(campaignId))
      syncCharacterTimers(
        db,
        rules,
        campaignId,
        parseRulesCharacter(rules, JSON.parse(document)).character,
        round,
      );
    return;
  }
  const expiredCasts = db
    .prepare(
      `SELECT c.caster_id AS caster FROM campaign_cast_timers t
    JOIN campaign_casts c ON c.id=t.cast_id WHERE c.campaign_id=? AND c.ended=0 AND t.expires_round<=?`,
    )
    .all(campaignId, round);
  const due = db
    .prepare(
      `SELECT t.character_id AS characterId,t.kind,t.effect_id AS effectId
    FROM campaign_character_timers t JOIN characters c ON c.id=t.character_id
    WHERE c.campaign_id=? AND t.expires_round<=?`,
    )
    .all(campaignId, round);
  const timedOut = Map.groupBy(due, ({ characterId }) => characterId);
  const endingCasts = new Set(expiredCasts.map(({ caster }) => caster));
  const changed = new Set([...endingCasts, ...timedOut.keys()]);
  const load = db.prepare("SELECT document FROM characters WHERE campaign_id=? AND id=?");
  const save = db.prepare(
    "UPDATE characters SET document=?,revision=revision+1 WHERE campaign_id=? AND id=?",
  );
  for (const id of changed) {
    const row = load.get(campaignId, id);
    const character = parseRulesCharacter(rules, JSON.parse(row.document)).character;
    const timers = (timedOut.get(id) ?? []).map(({ kind, effectId }) => ({ kind, effectId }));
    const state = timerRule(rules, "expire", [timers, endingCasts.has(id)], character);
    const ended = parseRulesCharacter(rules, commitDocument(character, { state })).character;
    if (endingCasts.has(id) || !isDeepStrictEqual(ended, character))
      save.run(JSON.stringify(ended), campaignId, id);
    if (rules.campaign.sharedCasts) endLapsedCast(db, rules, campaignId, ended);
    // A recurring effect schedules its next tick from this round, not its original start.
    db.prepare(
      "DELETE FROM campaign_character_timers WHERE character_id=? AND expires_round<=?",
    ).run(id, round);
    syncCharacterTimers(db, rules, campaignId, ended, round);
  }
}
