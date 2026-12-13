import type { AttackSummary, CharacterEvaluation, RollMode } from "@dnd/rules-api";

import { resolveRequest } from "./package-rules.js";

export type CreatureSize = "tiny" | "small" | "medium" | "large" | "huge" | "gargantuan";

interface GrappleTarget {
  sourceId: string;
  targetName: string;
}

interface SizedGrappleTarget extends GrappleTarget {
  currentSize: CreatureSize;
  targetSize: CreatureSize;
  sizesConfirmed: true;
}

interface GrappleResolution {
  sourceName: string;
  traceId: string;
  targetName: string;
}

export interface GrappledTargetAttackRequest extends GrappleTarget {
  targetGrappledByYouConfirmed: true;
  attack: { kind: "weapon"; attackId: string } | { kind: "spell"; castingSourceId: string };
  additionalAdvantage?: boolean;
  additionalDisadvantage?: boolean;
}

export interface GrappledTargetAttackResolution extends GrappleResolution {
  attackName: string;
  modifier: number;
  mode: RollMode;
  advantageSources: string[];
  disadvantageSources: string[];
  criticalThreshold: number;
}

export function resolveGrappledTargetAttack(
  evaluation: CharacterEvaluation,
  request: GrappledTargetAttackRequest,
): GrappledTargetAttackResolution {
  return resolveRequest("grappledTargetAttack", evaluation, request);
}

export interface PunchAndGrabRequest extends SizedGrappleTarget {
  attackId: string;
  hitCreatureConfirmed: true;
  attackActionConfirmed: true;
  ownTurnConfirmed: true;
  unusedThisTurnConfirmed: true;
  freeHandConfirmed: true;
  withinReachConfirmed: true;
  targetEligibleConfirmed: true;
  critical?: boolean;
  damageType?: string;
}

export interface PunchAndGrabResolution extends GrappleResolution {
  damage: AttackSummary["damage"];
  critical: boolean;
  difficultyClass: number;
  saveTraceId: string;
  instructions: string;
}

export function resolvePunchAndGrab(
  evaluation: CharacterEvaluation,
  request: PunchAndGrabRequest,
): PunchAndGrabResolution {
  return resolveRequest("punchAndGrab", evaluation, request);
}

export interface GrappleMovementRequest extends SizedGrappleTarget {
  targetGrappledByYouConfirmed: true;
  distanceFeet: number;
}

export interface GrappleMovementResolution extends GrappleResolution {
  benefitApplies: boolean;
  movementCostFeet: number;
  instructions: string;
}

export function resolveGrappleMovement(
  evaluation: CharacterEvaluation,
  request: GrappleMovementRequest,
): GrappleMovementResolution {
  return resolveRequest("grappleMovement", evaluation, request);
}
