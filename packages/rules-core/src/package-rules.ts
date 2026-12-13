import { characterDocumentSchema } from "@dnd/character-model";
import type { EvaluateCharacterInput } from "@dnd/rules-api";

import dndRules from "../../content-srd-5.2.1/rules/index.mjs";
import { loadTransitions } from "../../system-workflows/transition-program.mjs";
import { evaluateCharacter } from "./character-evaluator.js";
import { deathSaveStatus } from "./death-saving-throws.js";
import { featureOptionChoices, validateFeatureOptionChoices } from "./feature-option-choices.js";

let transitions: ReturnType<typeof loadTransitions> | undefined;

/** Works out a transition that the package's rules describe. */
export function proposeTransition(
  id: string,
  { character, packages, context }: EvaluateCharacterInput,
  request: unknown,
) {
  // Formulas call the parts of the engine that are still code as `rules.name(…)`.
  transitions ??= loadTransitions(dndRules, {
    inputs: ["character", "packages", "context"],
    document: "character",
    functions: {
      rules: {
        evaluate: evaluateCharacter,
        deathSaveStatus,
        featureOptionChoices,
        validateFeatureOptionChoices,
      },
    },
  });
  return transitions.propose(
    id,
    { character: characterDocumentSchema.parse(character), packages, context },
    request,
  );
}
