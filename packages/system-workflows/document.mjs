import { z } from "zod";
import { evaluateCreation } from "./creation.mjs";
import { isRecord } from "./expression.mjs";

/** @typedef {import("./creation.mjs").CreationWorkflow} CreationWorkflow */
/** @typedef {import("./creation.mjs").CreationField} CreationField */
/** @typedef {{ leaf?: z.ZodType, optional?: boolean, children: Map<string, Node> }} Node */
/**
 * A character of any system that is defined by package data.
 * @typedef {{ system: string, edition: string, schemaVersion: string, id: string, name: string,
 *   build: Record<string, unknown>, state: Record<string, number> }} SystemCharacter
 */

const integer = z.number().int();

/** The shape of a saved value. The workflow checks its limits and options.
 * @param {CreationField} field @returns {z.ZodType} */
function fieldShape({ type, optional, fallback }) {
  /** @type {z.ZodType} */
  const shape = {
    text: z.string(),
    choice: z.string(),
    integer,
    multiple: optional ? z.string().array().min(1) : z.string().array(),
    ranked: z.object({ name: z.string(), rank: integer }).strict().array(),
  }[type];
  return fallback === undefined ? shape : shape.default(fallback);
}

/** @param {Node} node @param {unknown} defaults Their key order is the saved order.
 * @returns {z.ZodType} */
function nodeShape({ leaf, optional, children }, defaults) {
  const order = isRecord(defaults) ? Object.keys(defaults) : [];
  const rank = (/** @type {string} */ key) =>
    order.includes(key) ? order.indexOf(key) : order.length;
  const shape =
    leaf ??
    z
      .object(
        Object.fromEntries(
          [...children]
            .sort(([a], [b]) => rank(a) - rank(b))
            .map(([key, child]) => [
              key,
              nodeShape(child, isRecord(defaults) ? defaults[key] : undefined),
            ]),
        ),
      )
      .strict();
  return optional ? shape.optional() : shape;
}

/** @param {CreationWorkflow} workflow @param {readonly string[]} [order] Saved order of keys without defaults.
 * @returns {z.ZodType<Record<string, unknown>, unknown>} */
export function buildSchema(workflow, order = []) {
  /** @returns {Node} */
  const node = () => ({ children: new Map() });
  const root = node();
  /** @param {string} path */
  const at = (path) =>
    path.split(".").reduce((parent, key) => {
      const child = parent.children.get(key) ?? node();
      parent.children.set(key, child);
      return child;
    }, root);
  for (const [key, value] of Object.entries(workflow.constants)) at(key).leaf = z.literal(value);
  for (const { group, fields } of workflow.sections) {
    for (const field of fields) {
      const target = at(field.path);
      target.leaf = fieldShape(field);
      target.optional = !!field.optional || !!field.when;
    }
    if (group) at(group).optional = true;
  }
  const shape = nodeShape(root, {
    ...workflow.defaults,
    ...Object.fromEntries(
      order.filter((key) => !(key in workflow.defaults)).map((key) => [key, undefined]),
    ),
  });
  return z.unknown().transform((input, context) => {
    /** @type {z.ZodSafeParseResult<Record<string, unknown>>} */
    const parsed = shape.safeParse(input);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) context.addIssue(issue);
      return z.NEVER;
    }
    const build = parsed.data;
    for (const { path, message } of evaluateCreation(workflow, build).issues)
      context.addIssue({ code: "custom", path: path?.split(".") ?? [], message });
    return build;
  });
}

/**
 * Validates saved characters. The result has a fixed key order, so equal characters have equal JSON.
 * @param {{ systemId: string, edition: string, schemaVersion: string, build: ReturnType<typeof buildSchema>,
 *   sheet: import("./sheet.mjs").SheetDefinition,
 *   evaluate: (character: Pick<SystemCharacter, "build" | "state">) =>
 *     import("./sheet.mjs").SheetEvaluation }} system
 * @returns {z.ZodType<SystemCharacter, unknown>}
 */
export function characterSchema({ systemId, edition, schemaVersion, build, sheet, evaluate }) {
  const state = z
    .object(Object.fromEntries(Object.keys(sheet.resources).map((id) => [id, integer])))
    .strict();
  const document = z
    .object({
      system: z.literal(systemId),
      edition: z.literal(edition),
      schemaVersion: z.literal(schemaVersion),
      id: z.string().min(1),
      name: z.string().trim().min(1).max(80),
      build,
      state,
    })
    .strict();
  return z.unknown().transform((input, context) => {
    const parsed = document.safeParse(input);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) context.addIssue(issue);
      return z.NEVER;
    }
    const character = /** @type {SystemCharacter} */ (parsed.data);
    const view = evaluate(character);
    for (const [id, value] of Object.entries(character.state))
      if (!view.accepts(id, value))
        context.addIssue({
          code: "custom",
          path: ["state", id],
          message: `${view.resources[id]?.label ?? id} is outside the character’s limits.`,
        });
    return character;
  });
}
