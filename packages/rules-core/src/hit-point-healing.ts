import type { CharacterState } from "@dnd/character-model";

import { readRule } from "./package-rules.js";

export function healCharacterState(
  state: CharacterState,
  amount: number,
  maximumHitPoints: number,
): CharacterState {
  return readRule("healedState", [state, amount, maximumHitPoints]);
}
