import type { CharacterDocument, CharacterState, CurrencyDenomination } from "@dnd/character-model";
import { readRule } from "./package-rules.js";

export function commitCharacterState(
  character: CharacterDocument,
  state: CharacterState,
  updatedAt = new Date(),
): CharacterDocument {
  return {
    ...character,
    state,
    metadata: {
      ...character.metadata,
      updatedAt: updatedAt.toISOString(),
      revision: character.metadata.revision + 1,
    },
  };
}

/** Commits the state that a rule works out from the current one. */
function changeState(
  rule: string,
  character: CharacterDocument,
  args: readonly unknown[],
  updatedAt?: Date,
): CharacterDocument {
  return commitCharacterState(character, readRule(rule, [character.state, ...args]), updatedAt);
}

export function applyDamage(
  character: CharacterDocument,
  amount: number,
  updatedAt?: Date,
  options: {
    maximumHitPoints?: number;
    critical?: boolean;
    concentrationEffectIds?: readonly string[];
    dropToOneEffectId?: string;
  } = {},
): CharacterDocument {
  return changeState("damagedState", character, [amount, options], updatedAt);
}

export function applyHealing(
  character: CharacterDocument,
  amount: number,
  maximumHitPoints: number,
  updatedAt?: Date,
): CharacterDocument {
  return changeState("healedState", character, [amount, maximumHitPoints], updatedAt);
}

export function setTemporaryHitPoints(
  character: CharacterDocument,
  amount: number,
  updatedAt?: Date,
): CharacterDocument {
  return changeState("temporaryState", character, [amount], updatedAt);
}

export function setHeroicInspiration(
  character: CharacterDocument,
  heroicInspiration: boolean,
  updatedAt?: Date,
): CharacterDocument {
  return changeState("inspiredState", character, [heroicInspiration], updatedAt);
}

export function setExhaustion(
  character: CharacterDocument,
  exhaustion: number,
  updatedAt?: Date,
): CharacterDocument {
  return changeState("exhaustedState", character, [exhaustion], updatedAt);
}

export function clearConcentration(
  character: CharacterDocument,
  updatedAt?: Date,
): CharacterDocument {
  return changeState("unfocusedState", character, [], updatedAt);
}

export function endActiveEffects(
  character: CharacterDocument,
  effectIds: readonly string[],
  updatedAt?: Date,
): CharacterDocument {
  return changeState("withoutEffects", character, [effectIds], updatedAt);
}

export function clearConcentrationAndEffects(
  character: CharacterDocument,
  effectIds: readonly string[],
  updatedAt?: Date,
): CharacterDocument {
  const state = readRule("withoutEffects", [character.state, effectIds]);
  return commitCharacterState(character, readRule("unfocusedState", [state]), updatedAt);
}

/** Ends a lasting spell's card. Concentration, if any, ends separately. */
export function endOngoingEffect(
  character: CharacterDocument,
  spellId: string,
  updatedAt?: Date,
): CharacterDocument {
  return changeState("ongoingEndedState", character, [spellId], updatedAt);
}

/**
 * Applies one roll of a lasting spell, such as the d6s of Mirror Image, to what it counts.
 * `tracked` is the spell's `ongoingEffect` from its package.
 */
export function rollOngoingEffect(
  character: CharacterDocument,
  spellId: string,
  tracked: unknown,
  rollId: string,
  dice: readonly number[],
  updatedAt?: Date,
): CharacterDocument {
  return changeState("ongoingRolledState", character, [spellId, tracked, rollId, dice], updatedAt);
}

export function setConditionActive(
  character: CharacterDocument,
  conditionId: string,
  active: boolean,
  updatedAt?: Date,
  breaksConcentration = false,
): CharacterDocument {
  const args = [conditionId, active, breaksConcentration];
  return changeState("conditionState", character, args, updatedAt);
}

export function setActiveEffectActive(
  character: CharacterDocument,
  effectId: string,
  active: boolean,
  updatedAt?: Date,
): CharacterDocument {
  return changeState("markedState", character, [effectId, active], updatedAt);
}

export function setActiveEffectSelection(
  character: CharacterDocument,
  effectId: string,
  selection: string,
  updatedAt?: Date,
): CharacterDocument {
  return changeState("effectSelectionState", character, [effectId, selection, 0], updatedAt);
}

export function setActiveEffectParameter(
  character: CharacterDocument,
  effectId: string,
  parameter: string,
  value: string,
  updatedAt?: Date,
): CharacterDocument {
  return changeState("parameterState", character, [effectId, parameter, value], updatedAt);
}

export function setActiveEffectWithHitPointBonus(
  character: CharacterDocument,
  effectId: string,
  active: boolean,
  hitPointBonus: number,
  selection: string,
  updatedAt?: Date,
  dropToOneEffectId?: string,
): CharacterDocument {
  const args = [effectId, active, hitPointBonus, selection, dropToOneEffectId];
  const state = readRule<CharacterState>("effectState", [character.state, ...args]);
  return state === character.state ? character : commitCharacterState(character, state, updatedAt);
}

export function setActiveEffectSelectionWithHitPointAdjustment(
  character: CharacterDocument,
  effectId: string,
  selection: string,
  hitPointAdjustment: number,
  updatedAt?: Date,
  dropToOneEffectId?: string,
): CharacterDocument {
  const args = [effectId, selection, hitPointAdjustment, dropToOneEffectId];
  return changeState("effectSelectionState", character, args, updatedAt);
}

export function setCurrency(
  character: CharacterDocument,
  denomination: CurrencyDenomination,
  amount: number,
  updatedAt?: Date,
): CharacterDocument {
  const loadout = readRule<CharacterDocument["loadout"]>("withCoins", [
    character.loadout,
    denomination,
    amount,
  ]);
  return { ...commitCharacterState(character, character.state, updatedAt), loadout };
}
