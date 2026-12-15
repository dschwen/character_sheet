export { EvaluationError, type EvaluationErrorCode } from "../../errors.js";
export { attunementLimit, resolveAttunement } from "./attunement.js";
export { proposeMagicItemUse } from "./magic-item-transition.js";
export { familiarStatBlock, ordinaryFamiliarForms, pactFamiliarForms } from "./familiar.js";
export { proposeAction } from "./action-transition.js";
export { deathSaveStatus, proposeDeathSavingThrow } from "./death-saving-throws.js";
export { resolveAttackRollOptions } from "./attack-roll-options.js";
export type { AttackRollDeclaration, AttackRollOptionResolution } from "./attack-roll-options.js";
export { evaluateCharacter } from "./package-rules.js";
export * from "./grappling.js";
export {
  ExpressionEvaluator,
  type EvaluationContext,
  type EvaluationLimits,
} from "../../evaluator.js";
export { proposeRest, restSelections, type RestSelection } from "./rest.js";
export { proposeSpellCast } from "./spell-transition.js";
export { resolveSavingThrowDamage } from "./saving-throw-damage.js";
export * from "./reaction-attacks.js";

export { resolveMaterialComponent } from "./spell-focus.js";
export * from "./play-state.js";
export * from "./inventory-management.js";
export type { LoadoutProposal } from "./loadout.js";
export * from "./spell-preparation.js";
export * from "./spell-healing.js";
export * from "./shared-casting.js";
export { effectDurationInRounds, expireCharacterRoundEffects } from "./round-expiry.js";
export { dndEngine } from "./package-rules.js";
