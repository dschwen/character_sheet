import type { CharacterDocument } from "@dnd/character-model";
import type { CharacterEvaluation, EvaluateCharacterInput } from "@dnd/rules-api";

import { readRule } from "./package-rules.js";
import { commitCharacterState } from "./play-state.js";

/** The slots a character can cast a spell on other characters with, and the targets of each. */
export function sharedCastChoices(
  input: EvaluateCharacterInput,
  spellId: string,
): { value: number; maximumTargets: number }[] {
  return readRule("sharedCastChoices", [spellId], input);
}

/** Casts a spell on other characters. The caster's state changes; the targets get `statusId`. */
export function proposeSharedCast(
  input: EvaluateCharacterInput,
  { spellId, slotLevel, targetCount }: { spellId: string; slotLevel: number; targetCount: number },
  now: Date,
): { error: string } | { caster: CharacterDocument; statusId: string } {
  const result = readRule<
    { error: string } | { error?: undefined; state: CharacterDocument["state"]; statusId: string }
  >("sharedCast", [spellId, slotLevel, targetCount], input);
  if (result.error !== undefined) return { error: result.error };
  return {
    caster: commitCharacterState(input.character, result.state, now),
    statusId: result.statusId,
  };
}

/** Whether a caster still concentrates on the spell that gave others this status. */
export function sustainsCast(
  character: CharacterDocument,
  input: Pick<EvaluateCharacterInput, "packages"> & { sheet?: CharacterEvaluation },
  statusId: string,
): boolean {
  return readRule("sustainsCast", [statusId], { ...input, character });
}
