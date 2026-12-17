import type { CalculationTrace, JsonValue } from "@dnd/calculation-trace";
import type { AuthoringIr, ContentEntity, PackageManifest } from "@dnd/content-schema";

export type StatId = string;

export interface LoadedRulesPackage {
  manifest: PackageManifest;
  entities: ContentEntity[];
  authoringIr?: AuthoringIr[];
}

export interface EvaluateCharacterInput<Document = object> {
  character: Document;
  packages: LoadedRulesPackage[];
  context?: EvaluationContext;
}

export interface EvaluationContext {
  encounterRound?: number;
  situationalTags?: string[];
  d20RollEffects?: D20RollEffect[];
}

export type RollMode = "normal" | "advantage" | "disadvantage";

export interface D20RollEffect {
  testId: string;
  kind: "advantage" | "disadvantage";
  source: string;
}

export interface D20BonusDice {
  diceCount: number;
  diceSize: number;
  source: string;
}

export interface CandidateResult<T> {
  id: string;
  applicable: boolean;
  value?: T;
  rejectionReasons: string[];
}

export interface DerivedValue<T = number> {
  value: T;
  selectedCandidate?: string;
  candidates?: CandidateResult<T>[];
  traceId: string;
}

export interface ValidationMessage {
  id: string;
  severity: "error" | "warning" | "info";
  code: string;
  message: Record<string, string>;
  paths: string[];
}

/** The part of a package evaluation understood by the shared host. */
export interface CharacterEvaluation {
  facts: Readonly<Record<string, JsonValue>>;
  values: Readonly<Record<StatId, DerivedValue>>;
  validations: ValidationMessage[];
  traces: Readonly<Record<string, CalculationTrace>>;
}
