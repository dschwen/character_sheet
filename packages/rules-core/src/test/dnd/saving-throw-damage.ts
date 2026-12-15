import type {
  CharacterEvaluation,
  SavingThrowDamageRequest,
  SavingThrowDamageResolution,
} from "@dnd/rules-api";

import { readRule } from "./package-rules.js";

/** Resolves only the declared saving throw. Resistances and other reductions are separate. */
export function resolveSavingThrowDamage(
  evaluation: CharacterEvaluation,
  request: SavingThrowDamageRequest,
): SavingThrowDamageResolution {
  return readRule("savingThrowDamage", [evaluation, request]);
}
