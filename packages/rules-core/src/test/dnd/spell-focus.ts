import type { CharacterEvaluation, LoadedRulesPackage, SpellSummary } from "./api.js";

import { readRule } from "./package-rules.js";

interface SpellMaterial {
  material: string;
  requiresSpecifiedComponent: boolean;
  equippedSubstitutes: string[];
}

export function resolveMaterialComponent(
  spell: Pick<SpellSummary, "id" | "castingOptions">,
  inventory: CharacterEvaluation["inventory"],
  rulesPackage: LoadedRulesPackage,
  castingSourceId?: string,
): SpellMaterial | undefined {
  return readRule("spellMaterial", [spell, inventory, castingSourceId], {
    packages: [rulesPackage],
  });
}
