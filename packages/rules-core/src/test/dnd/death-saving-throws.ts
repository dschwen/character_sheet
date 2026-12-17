import type { CharacterState } from "./character.js";
import type {
  DeathSavingThrowProposal,
  DeathSavingThrowRequest,
  EvaluateCharacterInput,
} from "./api.js";

import { proposeTransition, readRule } from "./package-rules.js";

export function deathSaveStatus(state: CharacterState): "alive" | "dying" | "stable" | "dead" {
  return readRule("lifeStatus", [state]);
}

/** Resolves a declared physical result after any reroll decision. */
export function proposeDeathSavingThrow(
  input: EvaluateCharacterInput,
  request: DeathSavingThrowRequest,
): DeathSavingThrowProposal {
  return proposeTransition("deathSave", input, request);
}
