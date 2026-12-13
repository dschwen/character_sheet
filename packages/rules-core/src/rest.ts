import type { EvaluateCharacterInput, RestRequest, StateTransitionProposal } from "@dnd/rules-api";

import { proposeTransition } from "./package-rules.js";

/** The rules are in `packages/content-srd-5.2.1/rules/rest.json`. */
export function proposeRest(
  input: EvaluateCharacterInput,
  request: RestRequest,
): StateTransitionProposal {
  return proposeTransition("rest", input, request) as unknown as StateTransitionProposal;
}
