import { z } from "zod";

export const key = z
  .string()
  .regex(/^[A-Za-z][\w-]*$/)
  .refine((value) => !["constructor", "prototype"].includes(value));
export const path = z
  .string()
  .refine((value) => value.split(".").every((part) => key.safeParse(part).success));
const label = z.string().min(1);
const arithmetic = z.enum(["add", "multiply", "min", "max"]);
const operator = z.enum(["lt", "lte", "gt", "gte"]);
const itemFilter = z.object({ property: key, equals: z.string() }).strict();

/** Paths start at a root such as `build`, `state`, `facts`, `lists` or a named table.
 * @typedef {number | { kind: "ref", path: string } |
 *   { kind: z.infer<typeof arithmetic>, args: Expression[] } |
 *   { kind: "ceil", value: Expression } |
 *   { kind: "if", when: Condition, then: Expression, else: Expression } |
 *   { kind: "count", path: string, names?: string[] | undefined, rank?: number | undefined } |
 *   { kind: "matches", paths: string[], equals: string } |
 *   { kind: "items", from: string, property: string, reduce: "first" | "max" | "sum",
 *     where?: z.infer<typeof itemFilter> | undefined, selected?: boolean | undefined }
 * } Expression */
/** @typedef {{ kind: "includes", path: string, value: string } |
 *   { kind: "equals", path: string, value: string } |
 *   { kind: "present", path: string } |
 *   { kind: "all" | "any", of: Condition[] } |
 *   { kind: "not", of: Condition } |
 *   { kind: "compare", op: z.infer<typeof operator>, left: Expression, right: Expression }
 * } Condition */

/** @type {z.ZodType<Expression>} */
export const expressionSchema = z.lazy(() =>
  z.union([
    z.number().finite(),
    z.object({ kind: z.literal("ref"), path }).strict(),
    z.object({ kind: arithmetic, args: z.array(expressionSchema).min(1).max(24) }).strict(),
    z.object({ kind: z.literal("ceil"), value: expressionSchema }).strict(),
    z
      .object({
        kind: z.literal("if"),
        when: conditionSchema,
        then: expressionSchema,
        else: expressionSchema,
      })
      .strict(),
    // The length of a list. `names` and `rank` limit a ranked list.
    z
      .object({
        kind: z.literal("count"),
        path,
        names: label.array().min(1).optional(),
        rank: z.number().int().optional(),
      })
      .strict(),
    // How many of these paths hold the value.
    z.object({ kind: z.literal("matches"), paths: path.array().min(1), equals: label }).strict(),
    // A numeric property across the chosen items of a collection. Missing properties are 0.
    z
      .object({
        kind: z.literal("items"),
        from: key,
        property: key,
        reduce: z.enum(["first", "max", "sum"]),
        where: itemFilter.optional(),
        selected: z.boolean().optional(),
      })
      .strict(),
  ]),
);
/** @type {z.ZodType<Condition>} */
export const conditionSchema = z.lazy(() =>
  z.union([
    z.object({ kind: z.literal("includes"), path, value: z.string() }).strict(),
    z.object({ kind: z.literal("equals"), path, value: z.string() }).strict(),
    // A value that is neither absent, empty text nor 0.
    z.object({ kind: z.literal("present"), path }).strict(),
    z.object({ kind: z.enum(["all", "any"]), of: conditionSchema.array().min(1) }).strict(),
    z.object({ kind: z.literal("not"), of: conditionSchema }).strict(),
    z
      .object({
        kind: z.literal("compare"),
        op: operator,
        left: expressionSchema,
        right: expressionSchema,
      })
      .strict(),
  ]),
);
export const conditionsSchema = z.array(conditionSchema).min(1);

/** @param {unknown} value @returns {value is Record<string, unknown>} */
export function isRecord(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** @param {unknown} input @param {string} valuePath */
export function valueAt(input, valuePath) {
  /** @type {unknown} */
  let value = input;
  for (const part of valuePath.split(".")) {
    if (!isRecord(value) || !Object.hasOwn(value, part)) return undefined;
    value = value[part];
  }
  return value;
}

/** @param {unknown} value @returns {unknown[]} */
export function listOf(value) {
  return Array.isArray(value) ? value : [];
}

/** @typedef {{ property: string, equals: string }} ItemFilter */
/** Items from a collection. With `selected`, only the selected ones in selection order.
 * @param {unknown} items @param {{ where?: ItemFilter | undefined, selected?: boolean | undefined }} query
 */
export function queryItems(items, { where, selected }) {
  const matching = listOf(items)
    .filter(isRecord)
    .filter((item) => !where || item[where.property] === where.equals);
  if (!selected) return matching;
  return matching
    .filter((item) => typeof item.position === "number")
    .sort((a, b) => Number(a.position) - Number(b.position));
}

/** @typedef {(catalog: string, id: string) => Record<string, unknown> | undefined} CatalogLookup */

/** @param {(path: string) => unknown} read @param {CatalogLookup} [lookup] */
export function createEvaluator(read, lookup) {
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
      case "count": {
        const { names, rank } = expression;
        return listOf(read(expression.path)).filter(
          (entry) =>
            (rank === undefined || valueAt(entry, "rank") === rank) &&
            (!names || names.some((name) => name === entry || name === valueAt(entry, "name"))),
        ).length;
      }
      case "matches":
        return expression.paths.filter((path) => read(path) === expression.equals).length;
      case "items": {
        const values = queryItems(read("items." + expression.from), expression).map((item) =>
          Number(item[expression.property] ?? 0),
        );
        if (expression.reduce === "first") return values[0] ?? 0;
        return expression.reduce === "max"
          ? Math.max(0, ...values)
          : values.reduce((sum, value) => sum + value, 0);
      }
    }
  }

  /** @param {Condition} condition @returns {boolean} */
  function matches(condition) {
    switch (condition.kind) {
      case "includes":
        return listOf(read(condition.path)).includes(condition.value);
      case "equals":
        return read(condition.path) === condition.value;
      case "present":
        return !!read(condition.path);
      case "all":
        return condition.of.every(matches);
      case "any":
        return condition.of.some(matches);
      case "not":
        return !matches(condition.of);
      case "compare": {
        const left = number(condition.left);
        const right = number(condition.right);
        switch (condition.op) {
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
    }
  }

  /** Fills `{path}`. `{path|catalog}` shows the label of the catalog option with that ID and
   * `{path|catalog.property}` another of its properties.
   * @param {string} template */
  function text(template) {
    return template.replace(/\{([\w.-]+)(?:\|([\w-]+)(?:\.([\w-]+))?)?\}/g, (...match) => {
      /** @type {unknown[]} */
      const groups = match;
      const [path, catalog, property] = groups
        .slice(1, 4)
        .map((group) => (typeof group === "string" ? group : ""));
      let value = read(path ?? "");
      if (catalog && typeof value === "string") {
        const option = lookup?.(catalog, value);
        value = property ? option?.[property] : (option?.label ?? value);
      }
      if (Array.isArray(value)) return value.filter((item) => typeof item === "string").join(", ");
      return typeof value === "number" || typeof value === "string" ? String(value) : "";
    });
  }

  /** @param {readonly Condition[] | undefined} conditions */
  const available = (conditions) => conditions?.every(matches) ?? true;
  return { number, matches, text, available };
}
