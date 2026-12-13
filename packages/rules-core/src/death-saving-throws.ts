import type { CharacterState } from "@dnd/character-model";
import type { SourceReference } from "@dnd/calculation-trace";
import type {
  DeathSavingThrowProposal,
  DeathSavingThrowRequest,
  EvaluateCharacterInput,
} from "@dnd/rules-api";

import { proposeTransition, readRule } from "./package-rules.js";

export const deathSavingThrowSources = () => readRule<SourceReference[]>("deathSaveSources");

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
