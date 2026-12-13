import type { CharacterDocument } from "@dnd/character-model";
import type { EvaluateCharacterInput, LoadedRulesPackage } from "@dnd/rules-api";
import {
  applyDamage,
  applyHealing,
  clearConcentrationAndEffects,
  commitCharacterState,
  deathSaveStatus,
  endActiveEffects,
  evaluateCharacter,
  proposeAction,
  proposeDeathSavingThrow,
  proposeMagicItemUse,
  proposeRest,
  resolveSavingThrowDamage,
  setActiveEffectActive,
  setActiveEffectSelection,
  setActiveEffectSelectionWithHitPointAdjustment,
  setActiveEffectWithHitPointBonus,
  setConditionActive,
  setExhaustion,
  setHeroicInspiration,
  setTemporaryHitPoints,
} from "@dnd/rules-core";

/** The rules engine's functions that package formulas can call. They change nothing themselves. */
export function rulesFunctions(rulesPackage: LoadedRulesPackage) {
  const packages = [rulesPackage];
  /** Lets a formula pass the character where the engine needs the rules as well. */
  const withRules =
    <Args extends unknown[], Result>(
      run: (input: EvaluateCharacterInput, ...args: Args) => Result,
    ) =>
    (character: CharacterDocument, ...args: Args) =>
      run({ character, packages }, ...args);
  return {
    applyDamage,
    applyHealing,
    clearConcentrationAndEffects,
    commitCharacterState,
    deathSaveStatus,
    endActiveEffects,
    evaluate: withRules(evaluateCharacter),
    proposeAction: withRules(proposeAction),
    proposeDeathSavingThrow: withRules(proposeDeathSavingThrow),
    proposeMagicItemUse: withRules(proposeMagicItemUse),
    proposeRest: withRules(proposeRest),
    resolveSavingThrowDamage,
    setActiveEffectActive,
    setActiveEffectSelection,
    setActiveEffectSelectionWithHitPointAdjustment,
    setActiveEffectWithHitPointBonus,
    setConditionActive,
    setExhaustion,
    setHeroicInspiration,
    setTemporaryHitPoints,
  };
}
