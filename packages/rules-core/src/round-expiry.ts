import type { CharacterDocument } from "@dnd/character-model";
import type { ContentEntity } from "@dnd/content-schema";
import type { LoadedRulesPackage } from "@dnd/rules-api";
import { evaluateCharacter } from "./character-evaluator.js";
import {
  adjustStatusHitPoints,
  clearConcentrationAndEffects,
  commitCharacterState,
  endActiveEffects,
} from "./play-state.js";

function body(entity: ContentEntity | undefined): Record<string, unknown> {
  const value = entity?.body;
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function effectDurationInRounds(entity: ContentEntity | undefined): number | undefined {
  const duration = body(entity).duration;
  if (typeof duration !== "string") return undefined;
  const match = /^(?:Concentration,? up to )?(\d+) (rounds?|minutes?|hours?)$/i.exec(duration);
  if (!match) return undefined;
  const quantity = Number(match[1]);
  const unit = match[2]?.toLowerCase();
  const rounds = quantity * (unit?.startsWith("hour") ? 600 : unit?.startsWith("minute") ? 10 : 1);
  return Number.isSafeInteger(rounds) && rounds > 0 ? rounds : undefined;
}

export function expireCharacterRoundEffects(
  character: CharacterDocument,
  rulesPackage: LoadedRulesPackage,
  statusIds: readonly string[],
  concentration: boolean,
  now: Date,
): CharacterDocument {
  const statuses = rulesPackage.entities.filter(({ kind }) => kind === "status");
  const ending = new Set(statusIds);
  function markConcentrationStatuses() {
    const spell = character.state.concentrationSpellId;
    if (spell)
      statuses
        .filter(
          (status) => body(status).sourceSpellId === spell && body(status).concentration === true,
        )
        .forEach(({ id }) => {
          if (character.state.activeEffectIds.includes(id)) ending.add(id);
        });
  }
  if (concentration) markConcentrationStatuses();
  const followUps = statuses
    .filter(({ id }) => ending.has(id))
    .flatMap((status) => {
      const id = body(status).onEndStatusId;
      return typeof id === "string" ? [id] : [];
    });
  if (
    statuses.some(
      (status) => followUps.includes(status.id) && body(status).breaksConcentration === true,
    )
  ) {
    concentration = true;
    markConcentrationStatuses();
  }
  const ended = concentration
    ? clearConcentrationAndEffects(character, [...ending], now)
    : endActiveEffects(character, [...ending], now);
  let state = {
    ...ended.state,
    activeEffectIds: [...new Set([...ended.state.activeEffectIds, ...followUps])],
  };
  if (
    statuses.some((status) => ending.has(status.id) && body(status).hitPointBonus !== undefined)
  ) {
    const maximum = (document: CharacterDocument) =>
      evaluateCharacter({ character: document, packages: [rulesPackage] }).values[
        "hitPoints.maximum"
      ]?.value;
    const before = maximum(character);
    const after = maximum({ ...character, state });
    if (typeof before === "number" && typeof after === "number" && after < before) {
      const ward = statuses.find(
        (status) =>
          body(status).preventsDropToZero === true && state.activeEffectIds.includes(status.id),
      );
      state = adjustStatusHitPoints(state, after - before, ward?.id);
    }
  }
  return commitCharacterState(character, state, now);
}
