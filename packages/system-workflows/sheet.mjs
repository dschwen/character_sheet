import { z } from "zod";
import { creationValue } from "./creation.mjs";

const id = z
  .string()
  .regex(/^[A-Za-z][\w-]*$/)
  .refine((value) => !["constructor", "prototype"].includes(value));
const label = z.string().min(1);
const path = z
  .string()
  .refine((value) => value.split(".").every((part) => id.safeParse(part).success));
const arithmetic = z.enum(["add", "multiply", "min", "max"]);
const rounding = z.literal("ceil");
const operator = z.enum(["lt", "lte", "gt", "gte"]);

/** @typedef {number | { kind: "ref", path: string } |
 *   { kind: z.infer<typeof arithmetic>, args: Expression[] } |
 *   { kind: "ceil", value: Expression } |
 *   { kind: "if", when: Condition, then: Expression, else: Expression }
 * } Expression */
/** @typedef {{ kind: "includes", path: string, value: string } |
 *   { kind: "compare", op: z.infer<typeof operator>, left: Expression, right: Expression }
 * } Condition */

/** @type {z.ZodType<Expression>} */
const expression = z.lazy(() =>
  z.union([
    z.number().finite(),
    z.object({ kind: z.literal("ref"), path }).strict(),
    z.object({ kind: arithmetic, args: z.array(expression).min(1).max(24) }).strict(),
    z.object({ kind: rounding, value: expression }).strict(),
    z
      .object({ kind: z.literal("if"), when: condition, then: expression, else: expression })
      .strict(),
  ]),
);
/** @type {z.ZodType<Condition>} */
const condition = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("includes"), path, value: z.string() }).strict(),
    z
      .object({ kind: z.literal("compare"), op: operator, left: expression, right: expression })
      .strict(),
  ]),
);
const conditions = z.array(condition).optional();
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
    resources: z.record(id, z.object({ label, min: expression, max: expression }).strict()),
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
    if (!path.startsWith("facts.")) return creationValue(input, path);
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

  /** @param {Expression} expression @returns {number} */
  function number(expression) {
    if (typeof expression === "number") return expression;
    switch (expression.kind) {
      case "ref": {
        const value = read(expression.path);
        if (typeof value !== "number" || !Number.isFinite(value))
          throw new Error(`Expected a number at ${expression.path}.`);
        return value;
      }
      case "add":
        return expression.args.reduce(
          (/** @type {number} */ total, item) => total + number(item),
          0,
        );
      case "multiply":
        return expression.args.reduce(
          (/** @type {number} */ total, item) => total * number(item),
          1,
        );
      case "min":
        return Math.min(...expression.args.map(number));
      case "max":
        return Math.max(...expression.args.map(number));
      case "ceil":
        return Math.ceil(number(expression.value));
      case "if":
        return number(matches(expression.when) ? expression.then : expression.else);
    }
  }

  /** @param {Condition} predicate */
  function matches(predicate) {
    if (predicate.kind === "includes") {
      const values = read(predicate.path);
      return Array.isArray(values) && values.includes(predicate.value);
    }
    const left = number(predicate.left);
    const right = number(predicate.right);
    switch (predicate.op) {
      case "lt":
        return left < right;
      case "lte":
        return left <= right;
      case "gt":
        return left > right;
      case "gte":
        return left >= right;
    }
  }

  /** @param {string} template */
  function text(template) {
    return template.replace(/\{([\w.-]+)\}/g, (_, /** @type {string} */ path) => {
      const value = read(path);
      return typeof value === "number" || typeof value === "string" ? String(value) : "";
    });
  }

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

  /** @param {z.infer<typeof conditions>} predicates */
  const available = (predicates) => predicates?.every(matches) ?? true;
  return { read, number, text, available, accepts, resources, advantage: sheet.advantage };
}

/** @param {SheetEvaluation} view @param {Record<string, number>} [previous] */
export function fitSheetResources(view, previous) {
  return Object.fromEntries(
    Object.entries(view.resources).map(([id, { min, max }]) => [
      id,
      Math.max(min, Math.min(previous?.[id] ?? max, max)),
    ]),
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
