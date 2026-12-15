import type { CalculationTrace } from "@dnd/calculation-trace";
import type { ActionSummary, AttackSummary, CharacterEvaluation } from "@dnd/rules-api";

import { readRule, resolveRequest } from "./package-rules.js";

export interface ReactionAttackDeclaration {
  attackId: string;
  damageTaken: number;
  sourceIsCreature: boolean;
  distanceFeet: number;
  reactionAvailable: boolean;
}

export interface ReactionAttackResolution {
  actionId: string;
  attackId: string;
  attackCount: 1;
  trace: CalculationTrace;
  guidance: string[];
}

export function eligibleReactionAttack(action: ActionSummary, attack: AttackSummary): boolean {
  return readRule("canReactWith", [action, attack]);
}

/** Authorizes one declared attack; the caller tracks Reaction use and target identity manually. */
export function resolveReactionAttack(
  evaluation: CharacterEvaluation,
  actionId: string,
  declaration: ReactionAttackDeclaration,
): ReactionAttackResolution {
  return resolveRequest("reactionAttack", evaluation, { ...declaration, actionId });
}
