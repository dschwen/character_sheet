import type { CharacterDocument, CharacterState, CurrencyDenomination } from "./character.js";
import { readRule } from "./package-rules.js";

export function commitCharacterState(
  character: CharacterDocument,
  state: CharacterState,
): CharacterDocument {
  return {
    ...character,
    state,
  };
}

/** Commits the state that a rule works out from the current one. */
function changeState(
  rule: string,
  character: CharacterDocument,
  args: readonly unknown[],
): CharacterDocument {
  return commitCharacterState(character, readRule(rule, [character.state, ...args]));
}

export function applyDamage(
  character: CharacterDocument,
  amount: number,
  options: {
    maximumHitPoints?: number;
    critical?: boolean;
    concentrationEffectIds?: readonly string[];
    dropToOneEffectId?: string;
  } = {},
): CharacterDocument {
  return changeState("damagedState", character, [amount, options]);
}

export function applyHealing(
  character: CharacterDocument,
  amount: number,
  maximumHitPoints: number,
): CharacterDocument {
  return changeState("healedState", character, [amount, maximumHitPoints]);
}

export function setTemporaryHitPoints(
  character: CharacterDocument,
  amount: number,
): CharacterDocument {
  return changeState("temporaryState", character, [amount]);
}

export function setHeroicInspiration(
  character: CharacterDocument,
  heroicInspiration: boolean,
): CharacterDocument {
  return changeState("inspiredState", character, [heroicInspiration]);
}

export function setExhaustion(character: CharacterDocument, exhaustion: number): CharacterDocument {
  return changeState("exhaustedState", character, [exhaustion]);
}

export function clearConcentration(character: CharacterDocument): CharacterDocument {
  return changeState("unfocusedState", character, []);
}

export function endActiveEffects(
  character: CharacterDocument,
  effectIds: readonly string[],
): CharacterDocument {
  return changeState("withoutEffects", character, [effectIds]);
}

export function clearConcentrationAndEffects(
  character: CharacterDocument,
  effectIds: readonly string[],
): CharacterDocument {
  const state = readRule("withoutEffects", [character.state, effectIds]);
  return commitCharacterState(character, readRule("unfocusedState", [state]));
}

/** Ends a lasting spell's card. Concentration, if any, ends separately. */
export function endOngoingEffect(character: CharacterDocument, spellId: string): CharacterDocument {
  return changeState("ongoingEndedState", character, [spellId]);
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
): CharacterDocument {
  return changeState("ongoingRolledState", character, [spellId, tracked, rollId, dice]);
}

export function setConditionActive(
  character: CharacterDocument,
  conditionId: string,
  active: boolean,
  breaksConcentration = false,
): CharacterDocument {
  const args = [conditionId, active, breaksConcentration];
  return changeState("conditionState", character, args);
}

export function setActiveEffectActive(
  character: CharacterDocument,
  effectId: string,
  active: boolean,
): CharacterDocument {
  return changeState("markedState", character, [effectId, active]);
}

export function setActiveEffectSelection(
  character: CharacterDocument,
  effectId: string,
  selection: string,
): CharacterDocument {
  return changeState("effectSelectionState", character, [effectId, selection, 0]);
}

export function setActiveEffectParameter(
  character: CharacterDocument,
  effectId: string,
  parameter: string,
  value: string,
): CharacterDocument {
  return changeState("parameterState", character, [effectId, parameter, value]);
}

export function setActiveEffectWithHitPointBonus(
  character: CharacterDocument,
  effectId: string,
  active: boolean,
  hitPointBonus: number,
  selection: string,
  dropToOneEffectId?: string,
): CharacterDocument {
  const args = [effectId, active, hitPointBonus, selection, dropToOneEffectId];
  const state = readRule<CharacterState>("effectState", [character.state, ...args]);
  return state === character.state ? character : commitCharacterState(character, state);
}

export function setActiveEffectSelectionWithHitPointAdjustment(
  character: CharacterDocument,
  effectId: string,
  selection: string,
  hitPointAdjustment: number,
  dropToOneEffectId?: string,
): CharacterDocument {
  const args = [effectId, selection, hitPointAdjustment, dropToOneEffectId];
  return changeState("effectSelectionState", character, args);
}

export function setCurrency(
  character: CharacterDocument,
  denomination: CurrencyDenomination,
  amount: number,
): CharacterDocument {
  const loadout = readRule<CharacterDocument["state"]["loadout"]>("withCoins", [
    character.state.loadout,
    denomination,
    amount,
  ]);
  return { ...character, state: { ...character.state, loadout } };
}
