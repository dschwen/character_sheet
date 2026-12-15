import type { CharacterEvaluation, SpellSummary } from "@dnd/rules-api";

import { readRule } from "./package-rules.js";

export interface SpellHealingRoll {
  diceCount: number;
  diceSize: number;
  modifier: number;
  spellHealingBonus: number;
}

export function spellHealingRolls(
  spell: SpellSummary,
  evaluation: CharacterEvaluation,
  slotLevel?: number,
  castingSourceId?: string,
): SpellHealingRoll[] {
  return readRule("healingRolls", [spell, slotLevel, castingSourceId], { sheet: evaluation });
}
