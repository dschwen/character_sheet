import type { AttackRollOptionSummary, CharacterEvaluation, RollMode } from "@dnd/rules-api";

import { resolveRequest } from "./package-rules.js";

export interface AttackRollDeclaration {
  benefitSourceIds?: string[];
  tradeoffSourceId?: string;
  effectId?: string;
  firstAttackDeclarationConfirmed?: boolean;
  ownTurnConfirmed?: boolean;
  unusedThisTurnConfirmed?: boolean;
  additionalAdvantage?: boolean;
  additionalDisadvantage?: boolean;
}

export interface AttackRollOptionResolution {
  attackId: string;
  mode: RollMode;
  advantageSources: string[];
  disadvantageSources: string[];
  benefits: AttackRollOptionSummary[];
  tradeoff?: AttackRollOptionSummary;
  effect?: AttackRollOptionSummary["effects"][number];
}

/** Pure resolution of declared timing; does not spend actions, track turns, or adjudicate a hit. */
export function resolveAttackRollOptions(
  evaluation: CharacterEvaluation,
  attackId: string,
  declaration: AttackRollDeclaration = {},
): AttackRollOptionResolution {
  return resolveRequest("attackRoll", evaluation, { ...declaration, attackId });
}
