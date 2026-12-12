import type { CharacterDocument } from "@dnd/character-model";
import type { EvaluateCharacterInput } from "@dnd/rules-api";
import { evaluateCharacter } from "./character-evaluator.js";
import { endActiveEffects } from "./play-state.js";
import { proposeSpellCast } from "./spell-transition.js";

export const blessSpellId = "srd521.spell.bless";

export function blessTargetLimit(slotLevel: number): number {
  return 3 + slotLevel - 1;
}

export function campaignBlessSlots(input: EvaluateCharacterInput) {
  const evaluation = evaluateCharacter(input);
  if (!evaluation.spells.some(({ id, prepared }) => id === blessSpellId && prepared)) return [];
  return (evaluation.spellcasting?.slots ?? []).flatMap(({ level, current }) =>
    current > 0 && proposeSpellCast(input, { spellId: blessSpellId, slotLevel: level }).applicable
      ? [level]
      : [],
  );
}

export function proposeCampaignBless(
  input: EvaluateCharacterInput,
  slotLevel: number,
  targetCount: number,
  now: Date,
): { error: string } | { caster: CharacterDocument; statusId: string } {
  if (targetCount < 1 || targetCount > blessTargetLimit(slotLevel))
    return { error: `Choose up to ${String(blessTargetLimit(slotLevel))} targets for Bless.` };
  const spell = evaluateCharacter(input).spells.find(({ id }) => id === blessSpellId);
  const statusId = spell?.appliedStatuses[0]?.statusId;
  if (!statusId) return { error: "Bless is unavailable for this character." };
  const proposal = proposeSpellCast(input, { spellId: blessSpellId, slotLevel });
  if (!proposal.applicable)
    return { error: proposal.validations.map(({ message }) => message.en).join(" ") };

  const priorSpell = input.character.state.concentrationSpellId;
  const linked =
    priorSpell === undefined
      ? []
      : input.packages.flatMap(({ entities }) =>
          entities
            .filter(
              (entity) =>
                entity.kind === "status" &&
                entity.body !== null &&
                typeof entity.body === "object" &&
                "sourceSpellId" in entity.body &&
                entity.body.sourceSpellId === priorSpell &&
                "concentration" in entity.body &&
                entity.body.concentration === true,
            )
            .map(({ id }) => id),
        );
  return {
    caster: endActiveEffects({ ...input.character, state: proposal.nextState }, linked, now),
    statusId,
  };
}
