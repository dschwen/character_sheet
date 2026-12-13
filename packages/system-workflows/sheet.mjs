import { z } from "zod";
import {
  conditionsSchema,
  createEvaluator,
  expressionSchema as expression,
  key as id,
  path,
  valueAt,
} from "./expression.mjs";

/** @typedef {import("./expression.mjs").Expression} Expression */
/** @typedef {import("./expression.mjs").Condition} Condition */

const label = z.string().min(1);
const conditions = conditionsSchema.optional();
const action = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("update"),
      label,
      when: conditions,
      changes: z.record(id, expression),
    })
    .strict(),
  z
    .object({
      type: z.literal("roll"),
      label,
      rollLabel: label.optional(),
      when: conditions,
      diceSize: z.number().int().min(2).max(1000),
      modifier: expression,
      showModifier: z.enum(["numeric", "signed"]).optional(),
      critical: z
        .object({ success: z.number().int().positive(), failure: z.number().int().positive() })
        .strict()
        .optional(),
    })
    .strict(),
]);
const items = z.array(id).min(1);
const block = z.discriminatedUnion("type", [
  z.object({ type: z.literal("resources"), ids: items }).strict(),
  z.object({ type: z.literal("actions"), ids: items }).strict(),
  z.object({ type: z.literal("roll-controls") }).strict(),
  z.object({ type: z.literal("text"), text: label, when: conditions }).strict(),
  z
    .object({
      type: z.literal("list"),
      path,
      label: label.optional(),
      separator: label.optional(),
      prefix: z.array(label).optional(),
      ranks: z.record(z.string(), label).optional(),
    })
    .strict(),
]);
const sheetSchema = z
  .object({
    schemaVersion: z.literal(1),
    facts: z.record(id, expression),
    resources: z.record(
      id,
      z
        .object({
          label,
          min: expression,
          max: expression,
          // Keeps the points already spent when an edit changes the maximum. `keep` is the
          // smallest value a lower maximum can leave from a higher one.
          carry: z
            .object({ when: conditions, keep: z.number().int().optional() })
            .strict()
            .optional(),
        })
        .strict(),
    ),
    actions: z.record(id, action),
    advantage: z
      .object({
        label,
        min: z.number().int().min(-10).max(0),
        max: z.number().int().min(0).max(10),
      })
      .strict()
      .optional(),
    summary: z
      .object({
        subtitle: label,
        description: z.object({ path, separator: label }).strict().optional(),
        readouts: z.array(label),
      })
      .strict(),
    panels: z.array(z.object({ id, title: label, blocks: z.array(block).min(1) }).strict()).min(1),
  })
  .strict();

/** @typedef {z.infer<typeof sheetSchema>} SheetDefinition */
/** @typedef {z.infer<typeof block>} SheetBlock */
/** @typedef {Record<string, unknown>} SheetInputs */
/** @typedef {ReturnType<typeof evaluateSheet>} SheetEvaluation */

/** @param {unknown} data */
export function loadSheetDefinition(data) {
  const sheet = sheetSchema.parse(data);
  if (new Set(sheet.panels.map(({ id }) => id)).size !== sheet.panels.length)
    throw new Error("Duplicate sheet panel ID.");
  for (const panel of sheet.panels) {
    for (const block of panel.blocks) {
      if (
        (block.type === "resources" || block.type === "actions") &&
        (new Set(block.ids).size !== block.ids.length ||
          block.ids.some((id) => !Object.hasOwn(sheet[block.type], id)))
      ) {
        throw new Error(`Invalid ${block.type} in panel ${panel.id}.`);
      }
    }
  }
  for (const [id, action] of Object.entries(sheet.actions)) {
    if (
      action.type === "update" &&
      (!Object.keys(action.changes).length ||
        Object.keys(action.changes).some((key) => !Object.hasOwn(sheet.resources, key)))
    ) {
      throw new Error(`Invalid resource change in action ${id}.`);
    }
    if (
      action.type === "roll" &&
      action.critical &&
      (action.critical.success > action.diceSize ||
        action.critical.failure > action.diceSize ||
        action.critical.success === action.critical.failure)
    ) {
      throw new Error(`Invalid critical faces in action ${id}.`);
    }
  }
  return sheet;
}

/** @param {SheetDefinition} sheet @param {SheetInputs} input */
export function evaluateSheet(sheet, input) {
  /** @type {Map<string, number>} */
  const facts = new Map();
  const pending = new Set();

  /** @param {string} path @returns {unknown} */
  function read(path) {
    if (!path.startsWith("facts.")) return valueAt(input, path);
    const id = path.slice("facts.".length);
    if (facts.has(id)) return facts.get(id);
    const expression = Object.hasOwn(sheet.facts, id) ? sheet.facts[id] : undefined;
    if (expression === undefined) throw new Error(`Unknown sheet fact ${id}.`);
    if (pending.has(id)) throw new Error(`Circular reference to sheet fact ${id}.`);
    pending.add(id);
    const value = number(expression);
    pending.delete(id);
    facts.set(id, value);
    return value;
  }

  const { number, text, available } = createEvaluator(read);

  const resources = Object.fromEntries(
    Object.entries(sheet.resources).map(([id, resource]) => {
      const min = number(resource.min);
      const max = number(resource.max);
      if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min > max)
        throw new Error(`Invalid limits for resource ${id}.`);
      const value = read("state." + id);
      return [
        id,
        { label: resource.label, min, max, value: typeof value === "number" ? value : undefined },
      ];
    }),
  );

  /** @param {string} id @param {unknown} value */
  function accepts(id, value) {
    const resource = Object.hasOwn(resources, id) ? resources[id] : undefined;
    return (
      !!resource &&
      typeof value === "number" &&
      Number.isSafeInteger(value) &&
      value >= resource.min &&
      value <= resource.max
    );
  }

  return { read, number, text, available, accepts, resources, advantage: sheet.advantage };
}

/** Fits resource values to a build. A new character starts at each maximum.
 * @param {SheetDefinition} sheet @param {SheetEvaluation} view @param {SheetEvaluation} [previous]
 */
export function fitSheetResources(sheet, view, previous) {
  return Object.fromEntries(
    Object.entries(view.resources).map(([id, { min, max }]) => {
      const before = previous?.resources[id];
      let value = before?.value ?? max;
      const carry = sheet.resources[id]?.carry;
      if (before?.value !== undefined && carry && view.available(carry.when)) {
        value += max - before.max;
        if (carry.keep !== undefined) value = Math.max(value, Math.min(before.value, carry.keep));
      }
      return [id, Math.max(min, Math.min(value, max))];
    }),
  );
}

/** @param {SheetEvaluation} view @param {z.infer<typeof action>} definition @param {number} [advantage] */
export function proposeSheetAction(view, definition, advantage = 0) {
  if (!view.available(definition.when)) return undefined;
  if (definition.type === "roll") {
    if (
      !Number.isInteger(advantage) ||
      advantage < (view.advantage?.min ?? 0) ||
      advantage > (view.advantage?.max ?? 0)
    )
      return undefined;
    return {
      type: /** @type {const} */ ("roll"),
      request: {
        label: definition.rollLabel ?? definition.label,
        diceCount: 1 + Math.abs(advantage),
        diceSize: definition.diceSize,
      },
      modifier: view.number(definition.modifier),
      keep: advantage < 0 ? "lowest" : "highest",
      critical: definition.critical,
    };
  }
  const entries = Object.entries(definition.changes).map(
    ([id, expression]) => /** @type {const} */ ([id, view.number(expression)]),
  );
  if (!entries.every(([id, value]) => view.accepts(id, value))) return undefined;
  return { type: /** @type {const} */ ("update"), changes: Object.fromEntries(entries) };
}

/** @param {Extract<NonNullable<ReturnType<typeof proposeSheetAction>>, {type: "roll"}>} action
 * @param {readonly number[]} dice */
export function resolveSheetRoll(action, dice) {
  const { request, modifier, keep, critical } = action;
  if (
    dice.length !== request.diceCount ||
    dice.some((value) => !Number.isInteger(value) || value < 1 || value > request.diceSize)
  )
    throw new Error("Dice do not match the requested roll.");
  const kept = keep === "lowest" ? Math.min(...dice) : Math.max(...dice);
  return {
    kept,
    total: kept + modifier,
    critical:
      kept === critical?.success ? "success" : kept === critical?.failure ? "failure" : undefined,
  };
}
