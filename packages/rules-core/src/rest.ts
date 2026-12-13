import type { EvaluateCharacterInput, RestRequest, StateTransitionProposal } from "@dnd/rules-api";

import { proposeTransition } from "./package-rules.js";

export function proposeRest(
  input: EvaluateCharacterInput,
  request: RestRequest,
): StateTransitionProposal {
  return proposeTransition("rest", input, request);
}
