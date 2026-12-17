/**
 * Typed access to the rolls and messages of the D&D sheet for tests. The rules live in the package
 * data. A function throws when the sheet would not offer the button that makes the roll.
 */
import type {
  ActionSummary,
  AttackDamageRiderSummary,
  AttackSummary,
  CharacterEvaluation,
  D20TestSummary,
  LoadedRulesPackage,
  SpellDamageSummary,
  SpellProtectionApplication,
  SpellSummary,
  WeaponDamageModeSummary,
} from "../../../../packages/rules-core/src/test/dnd/api.js";
import type {
  AttackRollOptionResolution,
  GrappledTargetAttackRequest,
  PunchAndGrabRequest,
  resolvePunchAndGrab,
} from "../../../../packages/rules-core/src/test/dnd/index.js";
import { loadPackageSheet } from "../lib/declared-sheet";
import type {
  D20RollRequest,
  D20RollResult,
  DicePoolRollRequest,
  DiceRollResult,
} from "../lib/dice-roll";
import { rulesFunctions } from "../lib/rules-functions";
import { loadDndData } from "./dnd-test-data";

type Controls = Record<string, unknown>;
type Evaluation = Partial<CharacterEvaluation>;
interface Situation {
  controls?: Controls;
  previousRoll?: DiceRollResult | undefined;
}

const nothing: Evaluation = {
  actions: [],
  attacks: [],
  d20Tests: {},
  facts: {},
  inventory: [],
  spells: [],
  traces: {},
  validations: [],
  values: {},
};

let evaluated: Evaluation = nothing;
let loaded: ReturnType<typeof loadPackageSheet> | undefined;

function program(rulesPackage?: LoadedRulesPackage) {
  if (!rulesPackage && loaded) return loaded;
  const rules = rulesPackage ?? loadDndData().rulesPackage;
  const sheet = loadPackageSheet(rules, { ...rulesFunctions(rules), evaluate: () => evaluated });
  if (!rulesPackage) loaded = sheet;
  return sheet;
}

/** Opens the sheet with an evaluation a test prepared, without evaluating a character. */
function open(
  evaluation: Evaluation,
  { controls = {}, previousRoll }: Situation = {},
  rulesPackage?: LoadedRulesPackage,
) {
  evaluated = { ...nothing, ...evaluation };
  return program(rulesPackage).open({
    character: { state: { activeEffectIds: [], loadout: { inventory: [] } } },
    controls,
    externalEffects: [],
    previousRoll,
    targetedActions: [],
  });
}

function read(evaluation: Evaluation, name: string, args: unknown[], situation?: Situation) {
  return open(evaluation, situation).read(name, args);
}

interface Card {
  fields?: { id: string; options?: { id: string }[] }[];
  commands?: { id: string; disabled?: boolean }[];
}

/** Reads a roll after checking that the card offers it with these choices. */
function offered(
  evaluation: Evaluation,
  [cardName, ...cardArgs]: [string, ...unknown[]],
  [rollName, ...rollArgs]: [string, ...unknown[]],
  controls: Controls,
) {
  const sheet = open(evaluation, { controls });
  const card = sheet.read(cardName, cardArgs) as Card;
  for (const { id, options } of card.fields ?? [])
    if (options && id in controls && !options.some((option) => option.id === controls[id]))
      throw new Error(`The sheet does not offer ${String(controls[id])}.`);
  for (const id of Object.keys(controls))
    if (!card.fields?.some((field) => field.id === id))
      throw new Error(`The sheet has no control ${id}.`);
  if (card.commands?.find(({ id }) => id === "roll")?.disabled)
    throw new Error("The sheet does not allow this roll.");
  return sheet.read(rollName, rollArgs);
}

export const actionDiceRequest = (action: ActionSummary, evaluation: CharacterEvaluation) =>
  read(evaluation, "actionDice", [action]) as DicePoolRollRequest | undefined;
export const canApplyPostRollBonus = (
  action: ActionSummary,
  previousRoll: DiceRollResult | undefined,
) => read({}, "canApplyBonus", [action], { previousRoll }) === true;
export const applyPostRollBonus = (
  action: ActionSummary,
  previousRoll: DiceRollResult,
  dice: readonly number[],
) => read({}, "rollWithBonus", [action, dice], { previousRoll }) as D20RollResult;
export const actionMovementMessage = (action: ActionSummary) =>
  read({}, "movementMessage", [action]) as string;
/** The lines that the action's card shows. */
export const actionInstructions = (action: ActionSummary) =>
  (read({}, "genericAction", [action]) as { lines: string[] }).lines;

export const actionTargeting = (action: ActionSummary) =>
  (read({}, "actionSettings", [action]) as { targeting?: { maximum: number; traceId: string } })
    .targeting;
export const actionTargetingRequest = (
  { ...action }: ActionSummary,
  count: string,
  confirmed: boolean,
) =>
  read({}, "actionTargets", [action], {
    controls: {
      [`action-${action.id}-count`]: Number(count),
      [`action-${action.id}-targets`]: confirmed,
    },
  }) as { count: number; eligibilityConfirmed: boolean } | undefined;

/** The bonus dice, minimum and rerolls of a d20 test. */
export const d20TestFeatures = (test: D20TestSummary) =>
  read({}, "d20Features", [test, test.bonusDice]) as Partial<D20RollRequest>;
export const deathSaveRollRequest = (evaluation: CharacterEvaluation) =>
  read(evaluation, "deathSaveRoll", []) as D20RollRequest;
export const failedSaveRerollRequest = (
  action: ActionSummary,
  evaluation: CharacterEvaluation,
  previousRoll: DiceRollResult | undefined,
) => read(evaluation, "failedSaveRoll", [action], { previousRoll }) as D20RollRequest;
export const savingThrowRerollRequest = (
  action: ActionSummary,
  evaluation: CharacterEvaluation,
  previousRoll: DiceRollResult | undefined,
  disadvantage = false,
) =>
  read(evaluation, "saveRerollRoll", [action], {
    previousRoll,
    controls: { [`response:${action.id}:disadvantage`]: disadvantage },
  }) as D20RollRequest;

interface AttackState {
  damageMode?: WeaponDamageModeSummary;
  property?: string;
}
const attackState = (attack: AttackSummary, controls: Controls) =>
  read({ attacks: [attack] }, "attackState", [attack.id], { controls }) as AttackState;
const modeControl = (attack: AttackSummary, modeId: string | undefined) =>
  modeId === undefined ? {} : { [`damage-${attack.id}`]: modeId };

export const selectedAttackMastery = (attack: AttackSummary, replacement?: string) =>
  attackState(attack, { [`mastery-${attack.id}`]: replacement }).property;
export const selectedWeaponDamageMode = (attack: AttackSummary, modeId?: string) =>
  attackState(attack, modeControl(attack, modeId)).damageMode;
export const weaponDamageRollRequest = (attack: AttackSummary, modeId?: string, critical = false) =>
  read({ attacks: [attack] }, "weaponDamage", [attack.id, critical], {
    controls: modeControl(attack, modeId),
  }) as DicePoolRollRequest;

export function weaponDamageChoiceRequest(
  attack: AttackSummary,
  sourceId: string,
  declared: { hitTarget: boolean; unusedThisTurn: boolean; critical: boolean },
  modeId?: string,
): DicePoolRollRequest {
  const choice = attack.damageRollChoices?.find((entry) => entry.sourceId === sourceId);
  if (!choice) throw new Error("This attack does not offer the choice.");
  const key = (name: string) => `0:${attack.id}:${sourceId}:${name}`;
  const controls = {
    [key("hit")]: declared.hitTarget,
    [key("unused")]: declared.unusedThisTurn,
    [key("critical")]: declared.critical,
    ...modeControl(attack, modeId),
  };
  const sheet = open({ attacks: [attack] }, { controls });
  const card = sheet.read("damageChoiceCard", [attack.id, choice]) as Card;
  if (card.commands?.find(({ id }) => id === "roll")?.disabled)
    throw new Error("The sheet does not allow this roll.");
  return sheet.read("weaponDamage", [attack.id, declared.critical]) as DicePoolRollRequest;
}

export const declaredAttackRollRequest = (
  evaluation: CharacterEvaluation,
  attack: AttackSummary,
  resolution: AttackRollOptionResolution,
) => read(evaluation, "declaredAttack", [attack.id, resolution]) as D20RollRequest;
export const attackTradeoffDamageRequest = (
  attack: AttackSummary,
  { tradeoff }: AttackRollOptionResolution,
  critical = false,
) =>
  read({ attacks: [attack] }, "tradeoffDamage", [
    attack.id,
    tradeoff,
    critical,
  ]) as DicePoolRollRequest;

const hitKey = (id: string, name: string) => `extra-damage:${id}:${name}`;

export interface DamageRiderContext {
  attackKind: string;
  damageType: string;
  hitCreature: boolean;
  ownTurn: boolean;
  unusedThisTurn: boolean;
  critical: boolean;
}
export const damageRiderRollRequest = (
  rider: AttackDamageRiderSummary,
  context: DamageRiderContext,
) =>
  offered({ attackDamageRiders: [rider] }, ["riderCard", rider], ["riderRoll", rider], {
    [hitKey(rider.sourceId, "kind")]: context.attackKind,
    [hitKey(rider.sourceId, "type")]: context.damageType,
    [hitKey(rider.sourceId, "hit")]: context.hitCreature,
    [hitKey(rider.sourceId, "turn")]: context.ownTurn,
    [hitKey(rider.sourceId, "unused")]: context.unusedThisTurn,
    [hitKey(rider.sourceId, "critical")]: context.critical,
  }) as DicePoolRollRequest;

export interface OnHitDamageContext {
  attackId: string;
  optionIds: string[];
  hitCreature: boolean;
  unusedThisTurn: boolean;
  critical: boolean;
  confirmedRequirements: string[];
}
export const onHitRequirements = (action: ActionSummary) =>
  (action.parameters?.requirements as string[] | undefined) ?? [];
export const extraDamageRule = (action: ActionSummary) =>
  action.parameters?.extraDamage as { diceCount: number } | undefined;
export const eligibleDamageWeapon = (action: ActionSummary, attack: AttackSummary) =>
  read({}, "canHitWith", [action, attack]) === true;
export const onHitDamageOptions = (action: ActionSummary, actions: ActionSummary[]) =>
  (read({ actions }, "extraDamage", [action]) as { effects: ActionSummary[] }).effects;
export const onHitDamageRollRequest = (
  action: ActionSummary,
  { actions, attacks }: CharacterEvaluation,
  context: OnHitDamageContext,
) =>
  offered(
    { actions, attacks },
    ["extraDamageCard", action],
    ["extraDamageRoll", action],
    Object.fromEntries([
      [hitKey(action.id, "weapon"), context.attackId],
      [hitKey(action.id, "hit"), context.hitCreature],
      [hitKey(action.id, "unused"), context.unusedThisTurn],
      [hitKey(action.id, "critical"), context.critical],
      ...[...context.optionIds, ...context.confirmedRequirements].map((name) => [
        hitKey(action.id, name),
        true,
      ]),
    ]) as Controls,
  ) as DicePoolRollRequest;

export const grappledTargetRollRequest = (
  evaluation: CharacterEvaluation,
  { sourceId, targetName, attack }: GrappledTargetAttackRequest,
) =>
  read(evaluation, "grappledRoll", [sourceId], {
    controls: {
      [`${sourceId}:target`]: targetName,
      [`${sourceId}:attack`]:
        attack.kind === "weapon" ? attack.attackId : `spell:${attack.castingSourceId}`,
    },
  }) as D20RollRequest;
export const punchAndGrabDamageRequest = (
  evaluation: CharacterEvaluation,
  { sourceId, targetName, currentSize, targetSize, critical, damageType }: PunchAndGrabRequest,
) =>
  read(evaluation, "punchResult", [sourceId], {
    controls: {
      [`${sourceId}:target`]: targetName,
      [`${sourceId}:size`]: currentSize,
      [`${sourceId}:target-size`]: targetSize,
      [`${sourceId}:critical`]: critical,
      ...(damageType && { [`${sourceId}:type`]: damageType }),
    },
  }) as {
    result: ReturnType<typeof resolvePunchAndGrab>;
    pool?: DicePoolRollRequest;
    fixedDamage: number;
  };

const sourceControl = (spell: SpellSummary, sourceId: string | undefined) => {
  if (sourceId === undefined) return {};
  if (!spell.castingOptions?.some((option) => option.sourceId === sourceId))
    throw new Error("The spell does not offer that casting source.");
  return { [`casting-${spell.id}`]: sourceId };
};
export const spellDamageRollRequest = (
  spell: SpellSummary,
  damage: SpellDamageSummary,
  sourceId?: string,
) =>
  open({ spells: [spell] }, { controls: sourceControl(spell, sourceId) }).read("spellCardDamage", [
    spell.id,
    damage,
  ]) as DicePoolRollRequest;
export const spellHealingRequests = (
  spell: SpellSummary,
  evaluation: CharacterEvaluation,
  slotLevel?: number,
  sourceId?: string,
) => read(evaluation, "spellHealing", [spell.id, slotLevel, sourceId]) as DicePoolRollRequest[];
export const materialComponentMessage = (
  spellId: string,
  inventory: CharacterEvaluation["inventory"],
  sourceId: string,
) =>
  read({ inventory, spells: [{ id: spellId } as SpellSummary] }, "materialText", [spellId], {
    controls: { [`casting-${spellId}`]: sourceId },
  }) as string | undefined;
export const spellProtectionInstructions = (protection: SpellProtectionApplication) =>
  read({}, "protectionText", [protection]) as string;
export const spellStatusMessage = (spell: SpellSummary) =>
  read({}, "spellStatusText", [spell]) as string;
