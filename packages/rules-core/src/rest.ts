import type { CharacterDocument } from "@dnd/character-model";
import type {
  EvaluateCharacterInput,
  LoadedRulesPackage,
  RestRequest,
  StateTransitionProposal,
} from "@dnd/rules-api";

import { proposeTransition, readRule } from "./package-rules.js";

export function proposeRest(
  input: EvaluateCharacterInput,
  request: RestRequest,
): StateTransitionProposal {
  return proposeTransition("rest", input, request);
}

export interface RestSelection {
  id: string;
  label: string;
  /** How many picks each kind of rest can replace. */
  limits: { event: RestRequest["event"]; maximum: number }[];
  selected: { id: string; label: string }[];
  options: { id: string; label: string }[];
}

/** The picks that a rest can replace, such as cantrips and Weapon Masteries. */
export function restSelections(
  character: CharacterDocument,
  rulesPackage: LoadedRulesPackage,
): RestSelection[] {
  return readRule("restSelections", undefined, { character, packages: [rulesPackage] });
}
