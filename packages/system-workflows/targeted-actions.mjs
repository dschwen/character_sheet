import { z } from "zod";
import { conditionsSchema } from "./expression.mjs";
import { evaluateSheet, proposeSheetAction, resolveSheetRoll } from "./sheet.mjs";

const label = z.string().min(1);
const resourceId = z.string().regex(/^[a-z][\w-]*$/);
const positive = z.number().int().positive().safe();

/** When an action happens. `activeTurn` requires the actor's turn. `prepaid` costs were already spent. */
export const actionTimingSchema = z
  .object({
    input: resourceId,
    label,
    options: z
      .object({
        id: label,
        label,
        activeTurn: z.boolean().optional(),
        prepaid: resourceId.array().optional(),
      })
      .strict()
      .array()
      .min(1),
  })
  .strict();

/** @typedef {z.infer<typeof actionTimingSchema>} ActionTiming */

export const targetedActionPresentation = z
  .object({
    entity: label,
    action: label,
    title: label,
    submit: label,
    retry: label,
    close: label,
    placement: z.enum(["entity", "panel"]),
    resource: z.object({ input: resourceId, label, option: label }).strict(),
    confirmation: z.object({ input: resourceId, label }).strict(),
    timing: actionTimingSchema.optional(),
    info: label,
    unavailable: label,
    waitForSync: label,
    success: label,
  })
  .strict()
  .refine(
    ({ resource, confirmation, timing }) =>
      resource.input !== confirmation.input &&
      timing?.input !== resource.input &&
      timing?.input !== confirmation.input,
  );

const healing = z
  .object({
    kind: z.literal("healing"),
    resource: resourceId,
    duration: z.literal("instantaneous"),
    check: label,
    difficulty: positive,
    failure: positive,
    success: positive,
    step: positive,
    perStep: positive,
    criticalBonus: z.number().int().nonnegative().safe(),
  })
  .strict();

const actionSchema = z
  .object({
    presentation: targetedActionPresentation,
    sourcePage: positive,
    eligibility: z.union([
      z.object({ path: label, minimum: positive }).strict(),
      z.object({ path: label, includes: label }).strict(),
    ]),
    target: z
      .object({
        maximum: positive.max(60),
        range: positive,
        sphereDiameter: positive.optional(),
        when: conditionsSchema.optional(),
      })
      .strict(),
    cost: z.record(resourceId, positive),
    effect: healing,
  })
  .strict();

/** @typedef {z.infer<typeof actionSchema>} SheetTargetedAction */
/** @typedef {Parameters<typeof evaluateSheet>[0]} Sheet */
/** @typedef {Parameters<typeof evaluateSheet>[1]} SheetInput */

/** @param {unknown} source Actions keyed by command ID. @param {Sheet} sheet */
export function loadSheetTargetedActions(source, sheet) {
  const actions = z.record(actionSchema).parse(source);
  for (const [id, { presentation, effect, cost }] of Object.entries(actions)) {
    if (
      id !== presentation.action ||
      sheet.actions[effect.check]?.type !== "roll" ||
      ![effect.resource, ...Object.keys(cost)].every((id) => Object.hasOwn(sheet.resources, id))
    ) {
      throw new Error(`Invalid targeted sheet action ${presentation.action}.`);
    }
  }
  return Object.values(actions).map((action) => ({
    ...action,
    presentation: {
      ...action.presentation,
      confirmation: {
        ...action.presentation.confirmation,
        label: action.presentation.confirmation.label
          .replace("{range}", String(action.target.range))
          .replace("{sphereDiameter}", String(action.target.sphereDiameter ?? "")),
      },
    },
  }));
}

/** @param {SheetTargetedAction} action @param {readonly string[]} prepaid */
function unpaidCost(action, prepaid) {
  return Object.entries(action.cost).filter(([id]) => !prepaid.includes(id));
}

/** @param {SheetTargetedAction} action @param {Sheet} sheet @param {SheetInput} input
 * @param {readonly string[]} [prepaid] */
export function sheetTargetedActor(action, sheet, input, prepaid = []) {
  const view = evaluateSheet(sheet, input);
  const eligibility = view.read(action.eligibility.path);
  return {
    view,
    eligible:
      "includes" in action.eligibility
        ? Array.isArray(eligibility) && eligibility.includes(action.eligibility.includes)
        : typeof eligibility === "number" && eligibility >= action.eligibility.minimum,
    canPay: unpaidCost(action, prepaid).every(([id, amount]) =>
      view.accepts(id, (view.resources[id]?.value ?? 0) - amount),
    ),
  };
}

/** @param {SheetTargetedAction} action @param {Sheet} sheet @param {SheetInput} input */
export function sheetTargetEligible(action, sheet, input) {
  const view = evaluateSheet(sheet, input);
  const resource = view.resources[action.effect.resource];
  return (
    resource?.value !== undefined &&
    resource.value < resource.max &&
    view.available(action.target.when)
  );
}

/**
 * @param {SheetTargetedAction} action @param {Sheet} sheet @param {SheetInput} input
 * @param {readonly SheetInput[]} targets @param {(sides: number) => number} rollDie
 * @param {readonly string[]} [prepaid]
 */
export function proposeSheetTargetedAction(action, sheet, input, targets, rollDie, prepaid = []) {
  const { view, eligible, canPay } = sheetTargetedActor(action, sheet, input, prepaid);
  if (!eligible || !canPay || targets.length < 1 || targets.length > action.target.maximum)
    return undefined;
  const resources = targets.map(
    (target) => evaluateSheet(sheet, target).resources[action.effect.resource],
  );
  if (!targets.every((target) => sheetTargetEligible(action, sheet, target))) return undefined;

  const { effect } = action;
  const definition = sheet.actions[effect.check];
  const check = definition && proposeSheetAction(view, definition);
  if (check?.type !== "roll") return undefined;
  const dice = Array.from({ length: check.request.diceCount }, () =>
    rollDie(check.request.diceSize),
  );
  const result = resolveSheetRoll(check, dice);
  const margin = result.total - effect.difficulty;
  const success = result.critical === "success" || (result.critical !== "failure" && margin >= 0);
  const healing = success
    ? effect.success +
      Math.max(0, Math.floor(margin / effect.step)) * effect.perStep +
      (result.critical === "success" ? effect.criticalBonus : 0)
    : effect.failure;
  return {
    cost: Object.fromEntries(
      unpaidCost(action, prepaid).map(([id, amount]) => [
        id,
        (view.resources[id]?.value ?? 0) - amount,
      ]),
    ),
    healing: resources.map((resource) =>
      Math.min(healing, (resource?.max ?? 0) - (resource?.value ?? 0)),
    ),
    result,
    check,
  };
}
