import { effectDurationInRounds, expireCharacterRoundEffects, sustainsCast } from "@dnd/rules-core";
import { characterDocumentSchema } from "@dnd/character-model";
import { endLapsedCast } from "./campaign-casting.mjs";
import { loadEncounter } from "./campaign-encounters.mjs";

export function syncCharacterTimers(
  db,
  rules,
  campaignId,
  character,
  round = loadEncounter(db, campaignId).timedRounds,
) {
  const effects = character.state.activeEffectIds.map((id) => ({ kind: "status", id }));
  const spell = character.state.concentrationSpellId;
  // A spell cast on campaign characters has a timer of its own.
  const cast = db
    .prepare("SELECT status_id AS statusId FROM campaign_casts WHERE caster_id=? AND ended=0")
    .get(character.id);
  if (spell && !(cast && sustainsCast(character, { packages: [rules] }, cast.statusId)))
    effects.push({ kind: "concentration", id: spell });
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
    const duration = effectDurationInRounds(rules.entities.find((entity) => entity.id === id));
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
  const duration = effectDurationInRounds(rules.entities.find(({ id }) => id === row.status_id));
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
        characterDocumentSchema.parse(JSON.parse(document)),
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
  const now = new Date();
  for (const id of changed) {
    const row = load.get(campaignId, id);
    const character = characterDocumentSchema.parse(JSON.parse(row.document));
    const timers = timedOut.get(id) ?? [];
    const ended = expireCharacterRoundEffects(
      character,
      rules,
      timers.filter(({ kind }) => kind === "status").map(({ effectId }) => effectId),
      endingCasts.has(id) ||
        timers.some(
          ({ kind, effectId }) =>
            kind === "concentration" && effectId === character.state.concentrationSpellId,
        ),
      now,
    );
    save.run(JSON.stringify(ended), campaignId, id);
    endLapsedCast(db, rules, campaignId, ended);
    syncCharacterTimers(db, rules, campaignId, ended, round);
  }
}
