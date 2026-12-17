// D&D's rules, opened for the tests that exercise them through their former helper functions.
import { characterDocumentSchema } from "./character.js";
import type { CharacterEvaluation, EvaluateCharacterInput } from "./api.js";

import dndRules from "../../../../content-srd-5.2.1/rules/index.mjs";
import { openRules } from "../../engine.js";

export const dndEngine = openRules(dndRules);

export function evaluateCharacter(input: EvaluateCharacterInput): CharacterEvaluation {
  return dndEngine.evaluate({
    ...input,
    character: characterDocumentSchema.parse(input.character),
  }) as CharacterEvaluation;
}

// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- callers name the type that the data produces
export function proposeTransition<Proposal>(
  id: string,
  input: EvaluateCharacterInput,
  request: unknown,
): Proposal {
  const character = characterDocumentSchema.parse(input.character);
  return dndEngine.propose(id, { ...input, character }, request);
}

// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- callers name the type that the data produces
export function resolveRequest<Resolution>(
  id: string,
  sheet: CharacterEvaluation,
  request: unknown,
): Resolution {
  return dndEngine.resolve(id, sheet, request);
}

// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- callers name the type that the data produces
export function readRule<Result>(
  definition: string,
  args?: readonly unknown[],
  input?: Partial<EvaluateCharacterInput> & { sheet?: CharacterEvaluation },
): Result {
  return dndEngine.read(definition, args, input);
}
