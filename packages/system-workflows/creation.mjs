import { z } from "zod";

const key = z
  .string()
  .regex(/^[A-Za-z][\w-]*$/)
  .refine((value) => !["constructor", "prototype"].includes(value));
const path = z
  .string()
  .refine((value) => value.split(".").every((part) => key.safeParse(part).success));
const integer = z.number().int().safe();
const length = integer.nonnegative();
const label = z.string().min(1);
const catalogItem = z.object({ id: label, label: label.optional() }).strict();
const rankedSelections = z.array(z.object({ name: z.string(), rank: integer }).strict());
const field = { path, label };
const fieldSchema = z.discriminatedUnion("type", [
  z
    .object({
      ...field,
      type: z.literal("text"),
      maxLength: length,
      multiline: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      ...field,
      type: z.literal("integer"),
      min: integer,
      max: integer,
      select: z.boolean().optional(),
    })
    .strict(),
  z.object({ ...field, type: z.literal("choice"), catalog: key }).strict(),
  z
    .object({
      ...field,
      type: z.literal("multiple"),
      catalog: key,
      min: length,
      max: length,
      slots: z.array(label).min(1).optional(),
    })
    .strict(),
  z
    .object({
      ...field,
      type: z.literal("ranked"),
      catalog: key,
      ranks: z.array(z.object({ value: integer.positive(), label, cost: length }).strict()).min(1),
    })
    .strict(),
]);
const condition = z.object({ path, equals: z.string() }).strict();
const term = z
  .object({
    path,
    measure: z.enum(["value", "count", "rank-cost"]),
    factor: integer.optional(),
  })
  .strict();
const budgetSchema = z
  .object({
    id: key,
    label,
    amount: integer,
    gains: z.array(term).default([]),
    spends: z.array(term).min(1),
    equality: z.boolean().default(false),
    message: label,
  })
  .strict();
const arraySchema = z
  .object({
    when: condition,
    fields: z.array(path).min(1),
    minimums: z.array(integer).min(1),
    message: label,
  })
  .strict();

export const systemManifestSchema = z
  .object({
    systemId: key,
    edition: label,
    version: label,
    label,
  })
  .strict();

const creationPackageSchema = z
  .object({
    schemaVersion: z.literal(1),
    manifest: systemManifestSchema,
    creation: z
      .object({
        title: label,
        editTitle: label,
        subtitle: label.optional(),
        defaults: z.record(z.unknown()),
        catalogs: z.record(key, z.array(catalogItem).min(1)),
        sections: z
          .array(
            z
              .object({
                id: key,
                label: label.optional(),
                collapsible: z.boolean().optional(),
                help: z
                  .array(z.object({ text: label, when: condition.optional() }).strict())
                  .optional(),
                budgets: z.array(key).optional(),
                fields: z.array(fieldSchema).min(1),
              })
              .strict(),
          )
          .min(1),
        budgets: z.array(budgetSchema).default([]),
        sortedMinimums: z.array(arraySchema).default([]),
      })
      .strict(),
  })
  .strict();

/** @typedef {z.infer<typeof creationPackageSchema>} CreationPackage */
/** @typedef {CreationPackage["creation"]} CreationWorkflow */
/** @typedef {z.infer<typeof fieldSchema>} CreationField */
/** @typedef {{path?: string, message: string}} CreationIssue */
/** @typedef {Record<string, unknown>} CreationValues */

/** @param {unknown} value @returns {value is CreationValues} */
function isRecord(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** @param {unknown} input @param {string} fieldPath */
export function creationValue(input, fieldPath) {
  /** @type {unknown} */
  let value = input;
  for (const part of fieldPath.split(".")) {
    if (!isRecord(value) || !Object.hasOwn(value, part)) return undefined;
    value = value[part];
  }
  return value;
}

/** @param {CreationValues} draft @param {string} fieldPath @param {unknown} value @returns {CreationValues} */
export function setCreationValue(draft, fieldPath, value) {
  const [first, ...rest] = fieldPath.split(".");
  if (!first) return draft;
  const next = draft[first];
  return {
    ...draft,
    [first]: rest.length
      ? setCreationValue(isRecord(next) ? next : {}, rest.join("."), value)
      : value,
  };
}

/** @param {CreationWorkflow} workflow @param {string} catalog */
export function creationOptions(workflow, catalog) {
  return workflow.catalogs[catalog] ?? [];
}

/** @param {CreationWorkflow} workflow @param {CreationField} field @param {unknown} value */
function validField(workflow, field, value) {
  if (field.type === "text") return typeof value === "string" && value.length <= field.maxLength;
  if (field.type === "integer")
    return (
      typeof value === "number" &&
      Number.isInteger(value) &&
      value >= field.min &&
      value <= field.max
    );
  const options = creationOptions(workflow, field.catalog);
  const contains = (/** @type {unknown} */ id) => options.some((option) => option.id === id);
  if (field.type === "choice") return contains(value);
  if (!Array.isArray(value)) return false;
  if (field.type === "multiple") {
    return (
      value.length >= field.min &&
      value.length <= field.max &&
      new Set(value).size === value.length &&
      value.every(contains)
    );
  }
  const ranks = rankedSelections.safeParse(value);
  return (
    ranks.success &&
    new Set(ranks.data.map(({ name }) => name)).size === ranks.data.length &&
    ranks.data.every(
      ({ name, rank }) => contains(name) && field.ranks.some(({ value }) => value === rank),
    )
  );
}

/** @param {CreationWorkflow} workflow @param {unknown} values */
export function evaluateCreation(workflow, values) {
  const fields = workflow.sections.flatMap((section) => section.fields);
  /** @type {CreationIssue[]} */
  const issues = [];
  const invalid = new Set();
  const byPath = new Map(fields.map((field) => [field.path, field]));
  for (const field of fields) {
    if (validField(workflow, field, creationValue(values, field.path))) continue;
    invalid.add(field.path);
    issues.push({ path: field.path, message: `Review ${field.label.toLowerCase()}.` });
  }

  /** @param {z.infer<typeof term>} entry */
  const measure = ({ path, measure, factor = 1 }) => {
    const field = byPath.get(path);
    const value = creationValue(values, path);
    if (measure === "value" && typeof value === "number") return factor * value;
    if (measure === "count" && Array.isArray(value)) return factor * value.length;
    if (measure === "rank-cost" && field?.type === "ranked" && Array.isArray(value)) {
      /** @type {unknown[]} */
      const entries = value;
      return (
        factor *
        entries.reduce(
          (/** @type {number} */ sum, entry) =>
            sum +
            (field.ranks.find((rank) => isRecord(entry) && entry.rank === rank.value)?.cost ?? 0),
          0,
        )
      );
    }
    return 0;
  };
  /** @type {Record<string, number>} */
  const remaining = {};
  for (const budget of workflow.budgets) {
    if ([...budget.gains, ...budget.spends].some(({ path }) => invalid.has(path))) continue;
    const gains = budget.gains.reduce((total, term) => total + measure(term), budget.amount);
    const spends = budget.spends.reduce((total, term) => total + measure(term), 0);
    const available = gains - spends;
    remaining[budget.id] = available;
    if (available < 0 || (budget.equality && available !== 0))
      issues.push({ message: budget.message });
  }
  for (const rule of workflow.sortedMinimums) {
    if (
      creationValue(values, rule.when.path) !== rule.when.equals ||
      rule.fields.some((path) => invalid.has(path))
    )
      continue;
    const sorted = rule.fields
      .map((path) => Number(creationValue(values, path)))
      .sort((a, b) => b - a);
    if (rule.minimums.some((minimum, index) => (sorted[index] ?? -Infinity) < minimum)) {
      issues.push({ message: rule.message });
    }
  }
  return { issues, remaining };
}

/** @param {unknown} data */
export function loadCreationPackage(data) {
  const result = creationPackageSchema.parse(data);
  const { creation, manifest } = result;
  const fail = (/** @type {string} */ message) => {
    throw new Error(`Invalid ${manifest.label} creation package. ${message}`);
  };
  const fields = creation.sections.flatMap(({ fields }) => fields);
  const byPath = new Map(fields.map((field) => [field.path, field]));
  const distinct = (/** @type {readonly unknown[]} */ values) =>
    new Set(values).size === values.length;
  if (
    !distinct(creation.sections.map(({ id }) => id)) ||
    !distinct(fields.map(({ path }) => path)) ||
    !distinct(creation.budgets.map(({ id }) => id))
  )
    fail("Duplicate section, field, or budget ID.");
  if (fields.some(({ path }) => fields.some((child) => child.path.startsWith(path + "."))))
    fail("A field path cannot contain another field.");
  for (const [id, items] of Object.entries(creation.catalogs)) {
    if (!distinct(items.map(({ id }) => id))) fail(`Duplicate option in ${id}.`);
  }
  for (const field of fields) {
    if ("catalog" in field && !Object.hasOwn(creation.catalogs, field.catalog))
      fail(`Unknown catalog for ${field.path}.`);
    if ("min" in field && field.min > field.max) fail(`Invalid bounds for ${field.path}.`);
    if (field.type === "integer" && field.select && field.max - field.min > 100)
      fail(`Too many integer options for ${field.path}.`);
    if (
      field.type === "multiple" &&
      (field.max > creationOptions(creation, field.catalog).length ||
        (field.slots && field.slots.length !== field.max))
    )
      fail(`Invalid options for ${field.path}.`);
    if (field.type === "ranked" && !distinct(field.ranks.map(({ value }) => value)))
      fail(`Duplicate rank for ${field.path}.`);
  }
  /** @param {z.infer<typeof condition>} when */
  function checkCondition(when) {
    const field = byPath.get(when.path);
    if (field?.type !== "choice" || !validField(creation, field, when.equals))
      fail(`Invalid condition on ${when.path}.`);
  }
  for (const section of creation.sections) {
    if (section.collapsible && !section.label) fail(`Missing label for ${section.id}.`);
    for (const item of section.help ?? []) if (item.when) checkCondition(item.when);
    for (const id of section.budgets ?? [])
      if (!creation.budgets.some((budget) => budget.id === id)) fail(`Unknown budget ${id}.`);
  }
  for (const budget of creation.budgets) {
    for (const term of [...budget.gains, ...budget.spends]) {
      const expected = { value: "integer", count: "multiple", "rank-cost": "ranked" }[term.measure];
      if (byPath.get(term.path)?.type !== expected) fail(`Invalid operand ${term.path}.`);
    }
  }
  for (const rule of creation.sortedMinimums) {
    checkCondition(rule.when);
    if (
      rule.fields.length !== rule.minimums.length ||
      !distinct(rule.fields) ||
      rule.fields.some((path) => byPath.get(path)?.type !== "integer")
    )
      fail("Invalid sorted minimum rule.");
  }
  const { issues } = evaluateCreation(creation, creation.defaults);
  if (issues.length) fail(issues.map(({ message }) => message).join(" "));
  return result;
}
