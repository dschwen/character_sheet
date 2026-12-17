import type { ActionTransitionProposal, ActionUseRequest, EvaluateCharacterInput } from "./api.js";

import { proposeTransition } from "./package-rules.js";

export function proposeAction(
  input: EvaluateCharacterInput,
  request: ActionUseRequest,
): ActionTransitionProposal {
  return proposeTransition("action", input, request);
}
