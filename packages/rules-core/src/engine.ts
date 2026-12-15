import { characterDocumentSchema } from "@dnd/character-model";
import type { Expr, Predicate } from "@dnd/content-schema";
import type { CharacterEvaluation, EvaluateCharacterInput } from "@dnd/rules-api";

import { loadTransitions } from "../../system-workflows/transition-program.mjs";
import { type EvaluationContext, ExpressionEvaluator } from "./evaluator.js";

/** What an expression of a rule record can refer to. */
type KnownValues = Omit<EvaluationContext, "entities"> & { readonly entityIds: readonly string[] };

const evaluatorFor = ({ entityIds, ...context }: KnownValues) =>
  new ExpressionEvaluator({ ...context, entities: new Set(entityIds) });

/* eslint-disable @typescript-eslint/no-unnecessary-type-parameters -- callers name the type that the package's data produces */
/** Reads, evaluations and changes that a package's rules describe. Nothing here knows a system. */
export interface RulesEngine {
  /** Works out the sheet of a character. */
  evaluate: (input: EvaluateCharacterInput) => CharacterEvaluation;
  /** Works out a transition, such as a rest, from a request. */
  propose: <Proposal>(id: string, input: EvaluateCharacterInput, request: unknown) => Proposal;
  /** Answers a request from an evaluated character, or throws the reason to refuse it. */
  resolve: <Resolution>(id: string, sheet: CharacterEvaluation, request: unknown) => Resolution;
  /** Reads a definition of the rules, calling it with `args` when it is a function. */
  read: <Result>(
    definition: string,
    args?: readonly unknown[],
    input?: Partial<EvaluateCharacterInput> & { sheet?: CharacterEvaluation },
  ) => Result;
}
/* eslint-enable @typescript-eslint/no-unnecessary-type-parameters */

const opened = new WeakMap<object, RulesEngine>();

/** Opens the rules of a package: the `rules` part of its manifest. */
export function openRules(program: object): RulesEngine {
  const known = opened.get(program);
  if (known) return known;
  const evaluate = (input: EvaluateCharacterInput) => {
    const character = characterDocumentSchema.parse(input.character);
    return transitions.evaluate({ ...input, character }) as CharacterEvaluation;
  };
  const propose = (
    id: string,
    { character, packages, context }: EvaluateCharacterInput,
    request: unknown,
  ): unknown => {
    const values = { character: characterDocumentSchema.parse(character), packages, context };
    return transitions.propose(id, values, request);
  };
  const transitions = loadTransitions(program, {
    // `sheet` is an evaluation that the caller already has.
    inputs: ["character", "packages", "context", "sheet"],
    lasting: ["packages"],
    document: "character",
    functions: {
      rules: {
        evaluate,
        propose,
        calculate: (expression: Expr, traceId: string, known: KnownValues) =>
          evaluatorFor(known).evaluate(expression, traceId).trace,
        check: (predicate: Predicate, traceId: string, known: KnownValues) =>
          evaluatorFor(known).evaluatePredicate(predicate, traceId).trace,
      },
    },
  });
  const engine = {
    evaluate,
    propose,
    resolve: (id: string, sheet: CharacterEvaluation, request: unknown) =>
      transitions.resolve(id, { sheet }, request),
    read: (
      definition: string,
      args?: readonly unknown[],
      input?: Partial<EvaluateCharacterInput> & { sheet?: CharacterEvaluation },
    ) => transitions.read(definition, args, { ...input }),
  } as RulesEngine;
  opened.set(program, engine);
  return engine;
}

/**
 * Saves new values for parts of a character document, such as its `state`, and counts the change
 * in its metadata.
 */
export function commitDocument<Document extends { metadata: { revision: number } }>(
  character: Document,
  parts: Partial<Document>,
  updatedAt = new Date(),
): Document {
  return {
    ...character,
    ...parts,
    metadata: {
      ...character.metadata,
      updatedAt: updatedAt.toISOString(),
      revision: character.metadata.revision + 1,
    },
  };
}
