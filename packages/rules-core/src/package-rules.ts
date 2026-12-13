import { characterDocumentSchema } from "@dnd/character-model";
import type { Expr, Predicate } from "@dnd/content-schema";
import type { CharacterEvaluation, EvaluateCharacterInput } from "@dnd/rules-api";

import dndRules from "../../content-srd-5.2.1/rules/index.mjs";
import { loadTransitions } from "../../system-workflows/transition-program.mjs";
import { type EvaluationContext, ExpressionEvaluator } from "./evaluator.js";

/** What an expression of a rule record can refer to. */
type KnownValues = Omit<EvaluationContext, "entities"> & { readonly entityIds: readonly string[] };

const evaluatorFor = ({ entityIds, ...context }: KnownValues) =>
  new ExpressionEvaluator({ ...context, entities: new Set(entityIds) });

let loaded: ReturnType<typeof loadTransitions> | undefined;

function packageRules() {
  return (loaded ??= loadTransitions(dndRules, {
    // `sheet` is an evaluation that the caller already has.
    inputs: ["character", "packages", "context", "sheet"],
    lasting: ["packages"],
    document: "character",
    functions: {
      rules: {
        evaluate: evaluateCharacter,
        propose: proposeTransition,
        calculate: (expression: Expr, traceId: string, known: KnownValues) =>
          evaluatorFor(known).evaluate(expression, traceId).trace,
        check: (predicate: Predicate, traceId: string, known: KnownValues) =>
          evaluatorFor(known).evaluatePredicate(predicate, traceId).trace,
      },
    },
  }));
}

/** Works out the sheet of a character. */
export function evaluateCharacter(input: EvaluateCharacterInput): CharacterEvaluation {
  const character = characterDocumentSchema.parse(input.character);
  return packageRules().evaluate({ ...input, character }) as CharacterEvaluation;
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

/** Answers a request from an evaluated character, or throws the reason to refuse it. */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- callers name the type that the data produces
export function resolveRequest<Resolution>(
  id: string,
  sheet: CharacterEvaluation,
  request: unknown,
): Resolution {
  return packageRules().resolve(id, { sheet }, request) as Resolution;
}

/** Reads a definition of the package's rules. */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- callers name the type that the data produces
export function readRule<Result>(
  definition: string,
  args?: readonly unknown[],
  input?: Partial<EvaluateCharacterInput> & { sheet?: CharacterEvaluation },
): Result {
  return packageRules().read(definition, args, { ...input }) as Result;
}
