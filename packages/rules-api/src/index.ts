import type { CalculationTrace, JsonValue, SourceReference } from "@dnd/calculation-trace";
import type {
  CharacterDocument,
  CharacterState,
  FamiliarConfiguration,
} from "@dnd/character-model";
import type { AuthoringIr, ContentEntity, PackageManifest } from "@dnd/content-schema";

export type StatId = string;

export interface LoadedRulesPackage {
  manifest: PackageManifest;
  entities: ContentEntity[];
  authoringIr?: AuthoringIr[];
}

export interface EvaluateCharacterInput<Document = CharacterDocument> {
  character: Document;
  packages: LoadedRulesPackage[];
  context?: EvaluationContext;
}

export interface EvaluationContext {
  encounterRound?: number;
  situationalTags?: string[];
  d20RollEffects?: D20RollEffect[];
}

export type ProficiencyLevel = "none" | "half" | "proficient" | "expertise";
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

export interface ProficiencyEntry {
  level: ProficiencyLevel;
  bonus: number;
  sources: string[];
}

export interface ProficiencySummary {
  savingThrows: Readonly<Record<string, ProficiencyEntry>>;
  skills: Readonly<Record<string, ProficiencyEntry>>;
}

export interface D20TestSummary {
  dieMinimum?: { value: number; sourceName: string; traceId: string };
  name?: string;
  id: string;
  ability: string;
  modifier: number;
  proficiency: ProficiencyEntry;
  rollMode: RollMode;
  advantageSources: string[];
  disadvantageSources: string[];
  rerollValues: number[];
  rerollSources: string[];
  bonusDice: D20BonusDice[];
  traceId: string;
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

export interface CoverageWarning {
  entityId: string;
  status: string;
  message: string;
}

export interface ResourceInstance {
  id: string;
  maximum: number;
  expended: number;
  current: number;
  recharge: RechargeRule[];
  traceId: string;
}

export interface RechargeRule {
  event: "short-rest" | "long-rest" | "initiative" | "dawn" | "manual";
  amount: number | "all";
}

export interface ActionSummary {
  id: string;
  available: boolean;
  reasons: string[];
  actionEconomy?: string;
  parameters?: Readonly<Record<string, JsonValue>>;
  traceId: string;
}

export interface InventoryItemSummary {
  id: string;
  entityId: string;
  name: string;
  quantity: number;
  equipped: boolean;
  kind: string;
  requiresAttunement?: boolean;
  attuned?: boolean;
  magicActive?: boolean;
  power?: MagicItemPowerSummary;
  healingPotion?: {
    diceCount: number;
    diceSize: number;
    bonus: number;
  };
  statusPotionId?: string;
  timedPower?: {
    maximumRounds: number;
    remainingRounds: number;
    active: boolean;
    available: boolean;
    actionEconomy: "bonus-action";
    activeDescription: string;
  };
}

export type MagicItemPowerSummary = {
  available: boolean;
  charges?: {
    current: number;
    maximum: number;
    maximumSpend: number;
    dawnDieSize: number;
    dawnBonus: number;
    lastChargeDieSize?: number;
    destroyedOn?: number;
  };
} & (
  | { kind: "spell"; spellId: string; spellName: string; selfStatusId?: string; baseDarts?: number }
  | { kind: "saving-throw-reaction"; ability: "dexterity" }
);

export interface DamageSummary {
  dieMinimum?: { value: number; sourceName: string; traceId: string };
  alternativeTypes?: string[];
  diceCount?: number;
  diceSize?: number;
  flat?: number;
  bonus: number;
  type: string;
  traceId: string;
}

export interface AttackHitDamageSummary {
  sourceId: string;
  sourceName: string;
  diceCount: number;
  diceSize: number;
  type: string;
  traceId: string;
}

export interface AttackSummary {
  grapple?: {
    difficultyClass: number;
    ability: string;
    traceId: string;
    maximumTargetSizeSteps: number;
    requiresFreeHand: true;
  };
  damageRollChoices?: WeaponDamageRollChoiceSummary[];
  /** Damage that every hit with this attack adds. */
  hitDamage?: AttackHitDamageSummary[];
  rollOptions?: AttackRollOptionSummary[];
  advantageSources?: string[];
  disadvantageSources?: string[];
  damageModes?: WeaponDamageModeSummary[];
  id: string;
  itemId: string;
  weaponId: string;
  name: string;
  ability: string;
  attackBonus: number;
  proficient: boolean;
  damage: DamageSummary;
  attackType: "melee" | "ranged";
  properties: string[];
  /** The full text of an attack whose effects stay manual. */
  instructions?: string[];
  range?: {
    normal: number;
    long: number;
  };
  mastery?: {
    property: string;
    enabled: boolean;
    replacements?: string[];
    replacementTraceId?: string;
  };
  criticalHitThreshold: number;
  criticalHitTraceId: string;
  traceId: string;
}

export interface WeaponDamageRollChoiceSummary {
  sourceId: string;
  sourceName: string;
  traceId: string;
  rollCount: number;
  selection: "either";
  requiresWeaponHit: true;
  oncePerTurn: true;
}

export interface AttackRollOptionSummary {
  sourceId: string;
  sourceName: string;
  traceId: string;
  kind: "advantage" | "forgo-advantage";
  ability: string;
  requiredOptionSourceId?: string | undefined;
  requiresFirstAttackDeclaration: boolean;
  onceOnYourTurn: boolean;
  instructions: string;
  damage?: { diceCount: number; diceSize: number } | undefined;
  effects: {
    id: string;
    name: string;
    instructions: string;
    movement?:
      | { speedFraction: number; provokesOpportunityAttacks: boolean; maximumFeet: number }
      | undefined;
  }[];
}

export interface WeaponDamageModeSummary {
  id: string;
  name: string;
  damage: DamageSummary;
  available: boolean;
  reasons: string[];
  instructions: string;
  requiresTwoHands: boolean;
}

export interface SpellSlotSummary {
  /** The spell level, or `pact` for the slots of Pact Magic. Keys `expendedSpellSlots`. */
  id: string;
  level: number;
  maximum: number;
  expended: number;
  current: number;
  recharge: "long-rest" | "short-rest";
  traceId: string;
}

export interface SpellcastingSummary {
  classes: ClassSpellcastingSummary[];
  /** Shared by every class. */
  slots: SpellSlotSummary[];
}

export interface ClassSpellcastingSummary {
  advantageSources?: string[];
  disadvantageSources?: string[];
  attackRollMode?: "normal" | "advantage" | "disadvantage";
  classId: string;
  model: "standard" | "pact-magic";
  slotRecharge: "long-rest" | "short-rest";
  ability: string;
  abilityModifier: number;
  attackBonus: number;
  saveDifficultyClass: number;
  cantripsKnown: number;
  preparedSpellLimit: number;
  alwaysPreparedSpells: number;
  spellbookMinimum?: number;
  attackTraceId: string;
  saveTraceId: string;
}

export interface SpellDamageSummary {
  diceCount: number;
  diceSize: number;
  type: string;
  /** Bonuses that each apply to one damage roll of a casting. */
  bonuses?: SpellDamageBonus[];
  /** The types that the caster chooses from. */
  types?: string[];
  flatBonus?: number;
  addSpellcastingModifier?: boolean;
  dicePerSlotLevel?: number;
  /** What makes the casting deal this damage; `later` when the casting itself rolls nothing. */
  trigger?: "hit" | "save" | "automatic" | "weapon-hit" | "later";
  savingThrow?: { ability: string; onSuccess: "half" | "none" };
  onMiss?: "half";
  timing?: string;
}

export interface SpellDamageBonus {
  amount: number;
  /** Applies only to this type when the caster chooses the type. */
  type?: string;
  /** Applies only to spells cast as this class's spells. */
  castingClassId?: string;
  sourceName: string;
  traceId: string;
}

export interface SpellHealingSummary {
  diceCount: number;
  diceSize: number;
  addSpellcastingModifier: boolean;
  dicePerSlotLevel: number;
}

export interface SpellHealingEffectSummary {
  sourceId: string;
  sourceName: string;
  target: "healed-creature" | "caster-after-healing-other";
  base: number;
  perSlotLevel: number;
  sources: SourceReference[];
}

export interface SpellCastingOptionSummary {
  advantageSources?: string[];
  disadvantageSources?: string[];
  cantripDamageBonuses?: SpellDamageBonusSummary[];
  attackRollMode?: "normal" | "advantage" | "disadvantage";
  sourceId: string;
  /** The class whose spell this is, when a feature of the class casts it. */
  castingClassId?: string;
  ability: string;
  attackBonus: number;
  saveDifficultyClass: number;
  attackTraceId: string;
  saveTraceId: string;
  /** False when the spell is prepared, but not through this source. */
  prepared?: boolean;
  freeCastResourceId?: string;
  freeCastAtWill?: boolean;
  freeCastGuidance?: string[];
  freeCastAvailable?: boolean;
  /** Names the cost of a casting that spends a use of another feature. */
  freeCastLabel?: string;
  /** The source can pay with a spell slot although the spell is not prepared. */
  usesSpellSlots?: boolean;
  /** False when the source cannot cast the spell as a Ritual. */
  ritual?: boolean;
  withoutMaterials?: boolean;
  familiar?: { creatureType: string; endsOnLongRest: boolean };
}

export interface SpellSummary {
  effectsRequireReview?: boolean;
  id: string;
  name: string;
  level: number;
  school: string;
  prepared: boolean;
  ritual: boolean;
  concentration: boolean;
  castingTime: string;
  range: string;
  duration: string;
  /** Separate attack rolls per casting, each with its own damage roll. */
  attackCount?: number;
  /** Separate rolls per casting whose number grows with the slot, such as rays. */
  rollsPerCast?: { label: string; count: number; perSlotLevel: number };
  /** The rules of a special result of the damage dice. */
  damageNote?: string;
  /** What selected class options add to this spell. */
  notes?: string[];
  attackType?: "melee" | "ranged";
  savingThrows: string[];
  damage: SpellDamageSummary[];
  healing?: SpellHealingSummary[];
  hasHigherLevelEffect: boolean;
  appliedStatuses: SpellAppliedStatusSummary[];
  sources: SourceReference[];
  castingOptions?: SpellCastingOptionSummary[];
}

export interface SpellDamageBonusSummary {
  sourceId: string;
  sourceName: string;
  amount: number;
  traceId: string;
}

export interface AttackDamageRiderSummary {
  sourceId: string;
  sourceName: string;
  diceCount: number;
  diceSize: number;
  damageTypes: string[];
  attackKinds: ("weapon" | "wild-shape-beast")[];
  frequency: "once-on-each-of-your-turns";
  traceId: string;
}

export interface SpellAppliedStatusSummary {
  statusId: string;
  statusName: string;
  target: "target";
}

export type RestEvent = "short-rest" | "long-rest";

export interface HitDieSpend {
  classId: string;
  rolls: number[];
}

export interface RestRequest {
  event: RestEvent;
  featureChoiceReplacements?: { choiceId: string; optionIds: string[] }[];
  hitDice?: HitDieSpend[];
  /** Picks to change, such as a cantrip or the weapon of a Weapon Mastery. */
  selectionReplacements?: { selectionId: string; from: string; to: string }[];
  spellSlotRecoveries?: { sourceId: string; slots: { level: number; count: number }[] }[];
}

export interface StateChange {
  path: string;
  before: JsonValue;
  after: JsonValue;
  reason: string;
  traceId: string;
}

export interface StateTransitionProposal {
  kind: "rest";
  event: RestEvent;
  applicable: boolean;
  changes: StateChange[];
  nextState: CharacterState;
  nextBuild?: CharacterDocument["build"];
  nextLoadout?: CharacterDocument["loadout"];
  validations: ValidationMessage[];
  traces: Readonly<Record<string, CalculationTrace>>;
}

export interface ActionUseRequest {
  actionId: string;
  turnStart?: { inCombat: boolean; startingTurn: boolean };
  targeting?: { count: number; eligibilityConfirmed: boolean };
  rolls?: number[];
  amount?: number;
  failedSave?: boolean;
  /** The total of the saving throw that the action asks of the character. */
  savingThrowTotal?: number;
  /** The slot that the action spends or creates: a spell level, or `pact`. */
  slotId?: string;
  /** The option of the started effect, such as the form to assume. */
  effectSelection?: string;
  /** Returns the use of an action that costs nothing when its bonus does not turn the check around. */
  checkStillFailed?: boolean;
  completedD20Test?: { testId: string; appliedActionIds: string[] };
  failedSavingThrow?: {
    target: "self" | "other";
    ability: "strength" | "dexterity" | "constitution" | "intelligence" | "wisdom" | "charisma";
    conditionId: string;
    failed: boolean;
    reactionAvailable: boolean;
    distanceFeet?: number;
  };
}

export type DeathSavingThrowRequest =
  | { kind: "roll"; naturalRoll: number; total: number; startOfTurnConfirmed: boolean }
  | { kind: "stabilize"; successfulFirstAidConfirmed: boolean };

export interface DeathSavingThrowProposal {
  kind: "death-saving-throw";
  applicable: boolean;
  outcome?: "success" | "failure" | "two-failures" | "stable" | "dead" | "regain-one-hit-point";
  changes: StateChange[];
  nextState: CharacterState;
  validations: ValidationMessage[];
  traces: Readonly<Record<string, CalculationTrace>>;
}

export interface ActionTransitionProposal {
  kind: "action";
  actionId: string;
  applicable: boolean;
  changes: StateChange[];
  nextState: CharacterState;
  targeting?: {
    count: number;
    maximum: number;
    rangeFeet: number;
    requiresSight: boolean;
    traceId: string;
  };
  guidance?: string[];
  failedSaveReroll?: { testId: string; bonus: number; traceId: string };
  savingThrowReroll?: {
    target: "self" | "other";
    ability: string;
    mode: "advantage";
    traceId: string;
  };
  validations: ValidationMessage[];
  traces: Readonly<Record<string, CalculationTrace>>;
}

export interface SpellCastRequest {
  protectedCreatureCount?: number;
  spellId: string;
  slotLevel?: number;
  asRitual?: boolean;
  castingSourceId?: string;
  useFreeCast?: boolean;
  useTrackedComponent?: boolean;
  restoresHitPointsToOther?: boolean;
  familiar?: FamiliarConfiguration;
}

export interface SpellCastTransitionProposal {
  freeCastAtWill?: boolean;
  guidance?: string[];
  protection?: SpellProtectionApplication;
  kind: "spell-cast";
  spellId: string;
  applicable: boolean;
  changes: StateChange[];
  nextState: CharacterState;
  nextLoadout?: CharacterDocument["loadout"];
  validations: ValidationMessage[];
  traces: Readonly<Record<string, CalculationTrace>>;
}

export interface SavingThrowAuraSummary {
  sourceId: string;
  name: string;
  bonus: number;
  radiusFeet: number;
  active: boolean;
  recipientStatusId: string;
  traceId: string;
  conditionImmunities?: {
    sourceId: string;
    name: string;
    conditionIds: string[];
    recipientStatusId: string;
    traceId: string;
  }[];
}

export interface SpellSlotRecoverySummary {
  sourceId: string;
  name: string;
  resourceId: string;
  maximumCombinedLevel: number;
  maximumSlotLevel: number;
  available: boolean;
  traceId: string;
  sources: SourceReference[];
}

export interface KnownLanguage {
  id: string;
  name: string;
  /** The rule or features that grant it. */
  sourceIds: string[];
}

export interface CharacterEvaluation {
  languages: KnownLanguage[];
  grappleBenefits?: GrappleBenefitSummary[];
  movementCapabilities?: MovementCapabilitySummary[];
  attackDamageRiders?: AttackDamageRiderSummary[];
  savingThrowDamageEffects?: SavingThrowDamageEffectSummary[];
  spellProtections?: SpellProtectionSummary[];
  spellSlotRecoveries?: SpellSlotRecoverySummary[];
  savingThrowAuras?: SavingThrowAuraSummary[];
  facts: Readonly<Record<string, JsonValue>>;
  values: Readonly<Record<StatId, DerivedValue>>;
  proficiencies: ProficiencySummary;
  d20Tests: Readonly<Record<string, D20TestSummary>>;
  attackRollBonusDice: D20BonusDice[];
  inventory: InventoryItemSummary[];
  attacks: AttackSummary[];
  spellcasting?: SpellcastingSummary;
  spells: SpellSummary[];
  spellHealingEffects?: SpellHealingEffectSummary[];
  actions: ActionSummary[];
  resources: ResourceInstance[];
  /** Uses without a maximum that still reset on a rest. */
  useCounters?: Pick<ResourceInstance, "id" | "expended" | "recharge" | "traceId">[];
  resistances: string[];
  validations: ValidationMessage[];
  traces: Readonly<Record<string, CalculationTrace>>;
  coverageWarnings: CoverageWarning[];
}

export interface GrappleBenefitSummary {
  sourceId: string;
  sourceName: string;
  traceId: string;
  damageAndGrapple?: {
    name: string;
    instructions: string;
    attackProperty: "unarmed-strike";
    requiresAttackAction: true;
    onceOnYourTurn: true;
  };
  targetAdvantage?: { name: string; instructions: string; target: "grappled-by-you" };
  movement?: { name: string; instructions: string; ignoreExtraCostWhenTargetNotLarger: true };
}

export interface SavingThrowDamageEffectSummary {
  sourceId: string;
  sourceName: string;
  ability: "strength" | "dexterity" | "constitution" | "intelligence" | "wisdom" | "charisma";
  requiresHalfDamageOnSuccess: true;
  successFraction: number;
  failureFraction: number;
  active: boolean;
  reasons: string[];
  traceId: string;
}

export interface MovementCapabilitySummary {
  id: string;
  sourceId: string;
  sourceName: string;
  surfaces: ("vertical-surfaces" | "liquids")[];
  ownTurnOnly: boolean;
  preventsFallingDuringMovement: boolean;
  instructions: string[];
  available: boolean;
  reasons: string[];
  walkingSpeed: number;
  speedTraceId: string;
  traceId: string;
}

export interface SavingThrowDamageRequest {
  damage: number;
  ability: SavingThrowDamageEffectSummary["ability"];
  outcome: "success" | "failure";
  damageOnSuccess: "half" | "none" | "full";
}

export interface SavingThrowDamageResolution {
  damage: number;
  fraction: number;
  appliedEffectIds: string[];
  explanation: string;
  trace: CalculationTrace;
}

export interface SpellProtectionSummary {
  sourceId: string;
  sourceName: string;
  school: string;
  additionalTargets: number;
  requiresSight: true;
  othersOnly: true;
  automaticSaveSuccess: true;
  noDamageOnSuccessfulHalfSave: true;
  sources: SourceReference[];
}

export interface SpellProtectionApplication extends SpellProtectionSummary {
  creatureCount: number;
  maximumCreatures: number;
  traceId: string;
}
