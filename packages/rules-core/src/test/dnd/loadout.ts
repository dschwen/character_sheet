import { characterDocumentSchema, type CharacterDocument } from "./character.js";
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
    LoadoutProposal & { loadout?: CharacterDocument["state"]["loadout"] }
  >(rule, [character.state.loadout, ...args], { character, packages });
  if (loadout === undefined) return result;
  const nextCharacter = characterDocumentSchema.parse({
    ...character,
    state: { ...character.state, loadout },
  });
  return { ...result, nextCharacter };
}
