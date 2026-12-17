import type { CharacterEvaluation, EvaluationContext, LoadedRulesPackage } from "@dnd/rules-api";
import { commitDocument } from "@dnd/rules-core";
import { rulesEngineOf } from "./system-packages.mjs";

/**
 * What package formulas can ask of the rules engine, by rule name. They change nothing
 * themselves: `commit` returns a new document for the sheet to save.
 */
export function rulesFunctions(rulesPackage: LoadedRulesPackage) {
  const packages = [rulesPackage];
  const engine = rulesEngineOf(rulesPackage);
  return {
    evaluate: (character: object, context?: EvaluationContext) =>
      engine.evaluate({ character, packages, ...(context && { context }) }),
    read: (
      definition: string,
      args: readonly unknown[] = [],
      input: { character?: object; sheet?: CharacterEvaluation } = {},
    ) => engine.read(definition, args, { packages, ...input }),
    propose: (id: string, character: object, request: unknown) =>
      engine.propose(id, { character, packages }, request),
    resolve: (id: string, sheet: CharacterEvaluation, request: unknown) =>
      engine.resolve(id, sheet, request),
    commit: commitDocument,
  };
}
