import type { CharacterDocument } from "@dnd/character-model";
import type { EvaluateCharacterInput } from "@dnd/rules-api";

import { proposeTransition } from "./package-rules.js";

type MagicItemUse =
  | { mode: "cast"; itemId: string; charges?: number; lastChargeRoll?: number }
  | { mode: "dawn"; itemId: string; roll: number }
  | { mode: "toggle"; itemId: string }
  | { mode: "elapse"; itemId: string; rounds: number }
  | { mode: "consume"; itemId: string; target: "self" | "other"; rolls: readonly number[] }
  | {
      mode: "saving-throw-reaction";
      itemId: string;
      ability: string;
      outcome: "success" | "failure";
    };

type MagicItemProposal =
  | { applicable: false; reason: string }
  | { applicable: true; nextCharacter: CharacterDocument; destroyed: boolean; restored: number };

export function proposeMagicItemUse(
  input: EvaluateCharacterInput,
  request: MagicItemUse,
): MagicItemProposal {
  return proposeTransition("useItem", input, request);
}
