import { characterDocumentSchema } from "@dnd/character-model";
import type { EvaluateCharacterInput } from "@dnd/rules-api";

import dndRules from "../../content-srd-5.2.1/rules/index.mjs";
import { loadTransitions } from "../../system-workflows/transition-program.mjs";
import { evaluateCharacter } from "./character-evaluator.js";
import { featureOptionChoices, validateFeatureOptionChoices } from "./feature-option-choices.js";

let loaded: ReturnType<typeof loadTransitions> | undefined;

function packageRules() {
  // Formulas call the parts of the engine that are still code as `rules.name(…)`.
  return (loaded ??= loadTransitions(dndRules, {
    inputs: ["character", "packages", "context"],
    document: "character",
    functions: {
      rules: {
        evaluate: evaluateCharacter,
        featureOptionChoices,
        validateFeatureOptionChoices,
      },
    },
  }));
}

/** Works out a transition that the package's rules describe. */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- callers name the type that the data produces
export function proposeTransition<Proposal>(
  id: string,
  { character, packages, context }: EvaluateCharacterInput,
  request: unknown,
): Proposal {
  const values = { character: characterDocumentSchema.parse(character), packages, context };
  return packageRules().propose(id, values, request) as Proposal;
}

/** Reads a definition of the package's rules. */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- callers name the type that the data produces
export function readRule<Result>(
  definition: string,
  args?: readonly unknown[],
  input?: Partial<EvaluateCharacterInput>,
): Result {
  return packageRules().read(definition, args, { ...input }) as Result;
}
