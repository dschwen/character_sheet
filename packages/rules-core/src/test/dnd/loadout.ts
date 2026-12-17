import { characterDocumentSchema, type CharacterDocument } from "@dnd/character-model";
import type { LoadedRulesPackage } from "@dnd/rules-api";

import { readRule } from "./package-rules.js";

export interface LoadoutProposal {
  applicable: boolean;
  issues: string[];
  nextCharacter?: CharacterDocument;
}

/** Runs a rule that returns the issues or the new loadout, and commits the loadout. */
export function changeLoadout(
  rule: string,
  character: CharacterDocument,
  args: readonly unknown[],
  packages: LoadedRulesPackage[] = [],
): LoadoutProposal {
  const { loadout, ...result } = readRule<
    LoadoutProposal & { loadout?: CharacterDocument["loadout"] }
  >(rule, [character.loadout, ...args], { character, packages });
  if (loadout === undefined) return result;
  const nextCharacter = characterDocumentSchema.parse({
    ...character,
    loadout,
  });
  return { ...result, nextCharacter };
}
