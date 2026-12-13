import type {
  EvaluateCharacterInput,
  SpellCastRequest,
  SpellCastTransitionProposal,
} from "@dnd/rules-api";

import { proposeTransition } from "./package-rules.js";

export function proposeSpellCast(
  input: EvaluateCharacterInput,
  request: SpellCastRequest,
): SpellCastTransitionProposal {
  return proposeTransition("cast", input, request);
}
