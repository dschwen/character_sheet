import { z } from "zod";
import {
  conditionSchema,
  createEvaluator,
  expressionSchema,
  isRecord,
  key,
  listOf,
  path,
  valueAt,
} from "./expression.mjs";

/** @typedef {import("./expression.mjs").Expression} Expression */
/** @typedef {import("./expression.mjs").Condition} Condition */

// Field paths are relative to the build. Expressions and conditions name their root, such as
// `build.className`.

const integer = z.number().int();
const length = integer.nonnegative();
const label = z.string().min(1);
const catalogItem = z
  .object({ id: label, label: label.optional() })
  .catchall(z.union([z.string(), z.number(), z.boolean(), z.string().array(), z.number().array()]));
// Keeps items whose property contains a value the build holds at one of these paths.
const catalogFilter = z.object({ property: key, paths: path.array().min(1) }).strict();
const catalogSchema = z.union([
  z.array(catalogItem).min(1),
  // Combines catalogs. A later item replaces an earlier one with the same ID.
  z
    .object({
      union: z
        .object({
          catalog: key,
          when: conditionSchema.optional(),
          filter: catalogFilter.optional(),
        })
        .strict()
        .array()
        .min(1),
      sort: z.boolean().optional(),
    })
    .strict(),
  // The items already selected in another field.
  z.object({ selectedIn: path, catalog: key }).strict(),
  // Options named after the item chosen at another path.
  z
    .object({
      named: z
        .object({ id: label, label, path, catalog: key, text: label })
        .strict()
        .array()
        .min(1),
    })
    .strict(),
]);
const bound = z.union([integer, expressionSchema]);
const rankedSelections = z.array(z.object({ name: z.string(), rank: integer }).strict());
const field = {
  path,
  label,
  when: conditionSchema.optional(),
  // Documents may omit the value, and an empty list is left out.
  optional: z.boolean().optional(),
  // Supplied when a document omits the value.
  fallback: z.unknown().optional(),
};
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
      max: bound,
      select: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      ...field,
      type: z.literal("choice"),
      catalog: key,
      // Hides the option chosen at another path, unless it can repeat.
      exclude: z.object({ path, except: label.array().optional() }).strict().optional(),
    })
    .strict(),
  z
    .object({
      ...field,
      type: z.literal("multiple"),
      catalog: key,
      min: length,
      max: bound,
      slots: z.array(label).min(1).optional(),
      // Drops selections that leave the catalog while editing.
      prune: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      ...field,
      type: z.literal("ranked"),
      catalog: key,
      ranks: z
        .array(
          z
            .object({
              value: integer.positive(),
              label,
              cost: length,
              variant: z.object({ when: conditionSchema, label }).strict().optional(),
            })
            .strict(),
        )
        .min(1),
    })
    .strict(),
]);
const condition = z.object({ path, equals: z.string() }).strict();
// Sections in a group apply while the build holds a value at the group's key.
const groupSchema = z
  .object({
    when: conditionSchema,
    unavailable: label,
    defaults: z.unknown().optional(),
    // `offer` shows the group on characters saved without it. `setup` waits for a request.
    adopt: z.enum(["offer", "setup"]),
  })
  .strict();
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
    amount: bound,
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

const creationSchema = z
  .object({
    title: label,
    editTitle: label,
    subtitle: label.optional(),
    // Values every build holds that have no field.
    constants: z.record(key, z.union([z.string(), z.number()])).default({}),
    defaults: z.record(z.string(), z.unknown()),
    catalogs: z.record(key, catalogSchema),
    groups: z.record(key, groupSchema).default({}),
    sections: z
      .array(
        z
          .object({
            id: key,
            label: label.optional(),
            group: key.optional(),
            collapsible: z.boolean().optional(),
            help: z
              .array(
                z
                  .object({ text: label, when: z.union([condition, conditionSchema]).optional() })
                  .strict(),
              )
              .optional(),
            // Reported when a build holds a value for a field that no longer applies.
            unexpected: label.optional(),
            budgets: z.array(key).optional(),
            fields: z.array(fieldSchema).min(1),
          })
          .strict(),
      )
      .min(1),
    budgets: z.array(budgetSchema).default([]),
    sortedMinimums: z.array(arraySchema).default([]),
    // Values that cannot repeat across these paths.
    distinct: z
      .array(z.object({ paths: path.array().min(2), message: label }).strict())
      .default([]),
  })
  .strict();

const creationPackageSchema = z
  .object({
    schemaVersion: z.literal(1),
    manifest: systemManifestSchema,
    creation: creationSchema,
  })
  .strict();

/** @typedef {z.infer<typeof creationPackageSchema>} CreationPackage */
/** @typedef {CreationPackage["creation"]} CreationWorkflow */
/** @typedef {z.infer<typeof catalogItem>} CatalogItem */
/** @typedef {z.infer<typeof fieldSchema>} CreationField */
/** @typedef {{path?: string, message: string}} CreationIssue */
/** @typedef {Record<string, unknown>} CreationValues */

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

/** Removes a value.
 * @param {CreationValues} draft @param {string} fieldPath @returns {CreationValues} */
function withoutValue(draft, fieldPath) {
  const [first, ...rest] = fieldPath.split(".");
  if (!first || !Object.hasOwn(draft, first)) return draft;
  const child = draft[first];
  if (rest.length && isRecord(child))
    return { ...draft, [first]: withoutValue(child, rest.join(".")) };
  return Object.fromEntries(Object.entries(draft).filter(([key]) => key !== first));
}

/** @param {CreationWorkflow} workflow @param {unknown} values */
function resolver(workflow, values) {
  const inputs = { build: values };
  const evaluator = createEvaluator(
    (path) => valueAt(inputs, path),
    (catalog, id) => options(catalog).find((option) => option.id === id),
  );
  /** @type {Map<string, readonly CatalogItem[]>} */
  const resolved = new Map();

  /** @param {string} id @returns {readonly CatalogItem[]} */
  function options(id) {
    const known = resolved.get(id);
    if (known) return known;
    const source = workflow.catalogs[id];
    /** @type {readonly CatalogItem[]} */
    let items = [];
    // A catalog that refers to itself sees an empty list.
    resolved.set(id, items);
    if (Array.isArray(source)) items = source;
    else if (source && "union" in source) {
      /** @type {Map<string, CatalogItem>} */
      const merged = new Map();
      for (const { catalog, when, filter } of source.union) {
        if (when && !evaluator.matches(when)) continue;
        const wanted = filter?.paths.map((path) => valueAt(values, path));
        for (const item of options(catalog)) {
          const property = filter && item[filter.property];
          const tags = Array.isArray(property) ? /** @type {unknown[]} */ (property) : [property];
          if (!wanted || wanted.some((value) => value !== undefined && tags.includes(value)))
            merged.set(item.id, item);
        }
      }
      items = [...merged.values()];
      if (source.sort)
        items = [...items].sort((a, b) => (a.label ?? a.id).localeCompare(b.label ?? b.id));
    } else if (source && "selectedIn" in source) {
      const chosen = listOf(valueAt(values, source.selectedIn));
      items = options(source.catalog).filter(({ id }) => chosen.includes(id));
    } else if (source) {
      items = source.named.map(({ id, label, path, catalog, text }) => {
        const choice = valueAt(values, path);
        const item = options(catalog).find(({ id }) => id === choice);
        return { id, label: item ? text.replace("{label}", item.label ?? item.id) : label };
      });
    }
    resolved.set(id, items);
    return items;
  }
  return { ...evaluator, options };
}

/** @param {CreationField} field @param {ReturnType<typeof resolver>} resolve @param {unknown} values */
function fieldOptions(field, resolve, values) {
  if (!("catalog" in field)) return [];
  const options = resolve.options(field.catalog);
  if (field.type !== "choice" || !field.exclude) return options;
  const { path, except } = field.exclude;
  const taken = valueAt(values, path);
  return options.filter(({ id }) => id !== taken || except?.includes(id));
}

/** @param {CreationField} field @param {ReturnType<typeof resolver>} resolve @param {unknown} values
 * @param {boolean} offered */
function resolveField(field, resolve, values, offered) {
  const options = fieldOptions(field, resolve, values);
  switch (field.type) {
    case "integer":
      return { ...field, max: resolve.number(field.max), options };
    case "multiple":
      return {
        ...field,
        min: offered ? 0 : field.min,
        max: Math.min(resolve.number(field.max), options.length),
        options,
      };
    case "ranked":
      return {
        ...field,
        ranks: field.ranks.map(({ variant, ...rank }) =>
          variant && resolve.matches(variant.when) ? { ...rank, label: variant.label } : rank,
        ),
        options,
      };
    default:
      return { ...field, options };
  }
}

/**
 * The parts of a workflow that apply to these values, with every limit and option list worked out.
 * @param {CreationWorkflow} workflow @param {unknown} values
 * @param {readonly string[]} [offered] Groups that may stay empty.
 */
export function resolveCreation(workflow, values, offered = []) {
  const resolve = resolver(workflow, values);
  const sections = workflow.sections.flatMap(({ group, help, fields, ...section }) => {
    if (group && valueAt(values, group) === undefined) return [];
    const definition = group === undefined ? undefined : workflow.groups[group];
    if (definition && !resolve.matches(definition.when)) return [];
    return [
      {
        ...section,
        help: (help ?? []).flatMap(({ text, when }) => {
          const shown =
            !when ||
            ("kind" in when ? resolve.matches(when) : valueAt(values, when.path) === when.equals);
          return shown ? [resolve.text(text)] : [];
        }),
        fields: fields
          .filter(({ when }) => !when || resolve.matches(when))
          .map((field) =>
            resolveField(field, resolve, values, group !== undefined && offered.includes(group)),
          ),
      },
    ];
  });
  return {
    sections,
    budgets: workflow.budgets.map((budget) => ({
      ...budget,
      amount: resolve.number(budget.amount),
    })),
  };
}

/** @typedef {ReturnType<typeof resolveCreation>} ResolvedCreation */
/** @typedef {ResolvedCreation["sections"][number]["fields"][number]} ResolvedField */

/** @param {CreationWorkflow} workflow @param {unknown} values @param {string} catalog */
export function creationOptions(workflow, values, catalog) {
  return resolver(workflow, values).options(catalog);
}

/** @param {CreationWorkflow} workflow @param {string} group @param {unknown} values */
export function groupApplies(workflow, group, values) {
  const definition = Object.hasOwn(workflow.groups, group) ? workflow.groups[group] : undefined;
  return !!definition && resolver(workflow, values).matches(definition.when);
}

/** Paths of the fields that apply. Two fields can share a path when their conditions differ.
 * @param {readonly CreationField[]} fields @param {ReturnType<typeof resolver>} resolve */
function activePaths(fields, resolve) {
  return new Set(
    fields.filter(({ when }) => !when || resolve.matches(when)).map(({ path }) => path),
  );
}

/** Removes choices that an edit made meaningless.
 * @param {CreationWorkflow} workflow @param {CreationValues} values */
export function tidyCreation(workflow, values) {
  let next = values;
  for (const { group, fields } of workflow.sections) {
    if (group && valueAt(next, group) === undefined) continue;
    for (const field of fields) {
      const value = valueAt(next, field.path);
      if (value === undefined) continue;
      const resolve = resolver(workflow, next);
      if (!activePaths(fields, resolve).has(field.path)) next = withoutValue(next, field.path);
      else if (field.type === "multiple" && field.prune) {
        const options = resolve.options(field.catalog);
        next = setCreationValue(
          next,
          field.path,
          listOf(value).filter((id) => options.some((option) => option.id === id)),
        );
      }
    }
  }
  return next;
}

/** Leaves out groups that do not apply and optional choices without a selection.
 * @param {CreationWorkflow} workflow @param {CreationValues} values */
export function finishCreation(workflow, values) {
  let next = tidyCreation(workflow, values);
  for (const group of Object.keys(workflow.groups))
    if (!groupApplies(workflow, group, next)) next = withoutValue(next, group);
  for (const { path, optional } of workflow.sections.flatMap(({ fields }) => fields))
    if (optional && !listOf(valueAt(next, path)).length) next = withoutValue(next, path);
  return next;
}

/** @param {ResolvedField} field @param {unknown} value */
function validField(field, value) {
  if (value === undefined && field.optional) return true;
  if (field.type === "text") return typeof value === "string" && value.length <= field.maxLength;
  if (field.type === "integer")
    return (
      typeof value === "number" &&
      Number.isInteger(value) &&
      value >= field.min &&
      value <= field.max
    );
  const contains = (/** @type {unknown} */ id) => field.options.some((option) => option.id === id);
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

/** Choices that cannot stand together. @param {CreationWorkflow} workflow @param {unknown} values */
function conflicts(workflow, values) {
  /** @type {CreationIssue[]} */
  const issues = [];
  for (const [group, { unavailable }] of Object.entries(workflow.groups))
    if (valueAt(values, group) !== undefined && !groupApplies(workflow, group, values))
      issues.push({ path: group, message: unavailable });
  const resolve = resolver(workflow, values);
  for (const { fields, unexpected = "Remove choices that no longer apply." } of workflow.sections) {
    const active = activePaths(fields, resolve);
    const stale = fields.find(
      ({ path }) => !active.has(path) && valueAt(values, path) !== undefined,
    );
    if (stale) issues.push({ path: stale.path, message: unexpected });
  }
  for (const { paths, message } of workflow.distinct) {
    const seen = new Set();
    for (const path of paths) {
      const value = valueAt(values, path);
      const entries = Array.isArray(value) ? listOf(value) : value ? [value] : [];
      if (entries.some((entry) => seen.has(entry))) issues.push({ path, message });
      for (const entry of entries) seen.add(entry);
    }
  }
  return issues;
}

/** @param {CreationWorkflow} workflow @param {unknown} values @param {readonly string[]} [offered] */
export function evaluateCreation(workflow, values, offered) {
  const { sections, budgets } = resolveCreation(workflow, values, offered);
  const fields = sections.flatMap((section) => section.fields);
  /** @type {CreationIssue[]} */
  const issues = [];
  const invalid = new Set();
  const byPath = new Map(fields.map((field) => [field.path, field]));
  for (const field of fields) {
    if (validField(field, valueAt(values, field.path))) continue;
    invalid.add(field.path);
    issues.push({ path: field.path, message: `Review ${field.label.toLowerCase()}.` });
  }

  /** @param {z.infer<typeof term>} entry */
  const measure = ({ path, measure, factor = 1 }) => {
    const field = byPath.get(path);
    const value = valueAt(values, path);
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
  for (const budget of budgets) {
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
      valueAt(values, rule.when.path) !== rule.when.equals ||
      rule.fields.some((path) => invalid.has(path))
    )
      continue;
    const sorted = rule.fields.map((path) => Number(valueAt(values, path))).sort((a, b) => b - a);
    if (rule.minimums.some((minimum, index) => (sorted[index] ?? -Infinity) < minimum)) {
      issues.push({ message: rule.message });
    }
  }
  return { issues: [...issues, ...conflicts(workflow, values)], remaining };
}

/** @param {unknown} data */
export function loadCreationPackage(data) {
  const result = creationPackageSchema.parse(data);
  checkCreation(result.creation, result.manifest.label);
  return result;
}

/** @param {unknown} data @param {string} system */
export function loadCreation(data, system) {
  const creation = creationSchema.parse(data);
  checkCreation(creation, system);
  return creation;
}

/** @param {CreationWorkflow} creation @param {string} system */
function checkCreation(creation, system) {
  const fail = (/** @type {string} */ message) => {
    throw new Error(`Invalid ${system} creation package. ${message}`);
  };
  const fields = creation.sections.flatMap(({ fields }) => fields);
  const byPath = new Map(fields.map((field) => [field.path, field]));
  const distinct = (/** @type {readonly unknown[]} */ values) =>
    new Set(values).size === values.length;
  if (
    !distinct(creation.sections.map(({ id }) => id)) ||
    !distinct(fields.filter(({ when }) => !when).map(({ path }) => path)) ||
    fields.some(({ path, type }) => byPath.get(path)?.type !== type) ||
    !distinct(creation.budgets.map(({ id }) => id))
  )
    fail("Duplicate section, field, or budget ID.");
  if (fields.some(({ path }) => fields.some((child) => child.path.startsWith(path + "."))))
    fail("A field path cannot contain another field.");
  for (const [id, items] of Object.entries(creation.catalogs)) {
    if (Array.isArray(items)) {
      if (!distinct(items.map(({ id }) => id))) fail(`Duplicate option in ${id}.`);
      continue;
    }
    const sources =
      "union" in items
        ? items.union.map(({ catalog }) => catalog)
        : "named" in items
          ? items.named.map(({ catalog }) => catalog)
          : [items.catalog];
    if (sources.some((source) => !Object.hasOwn(creation.catalogs, source)))
      fail(`Unknown source for ${id}.`);
  }
  for (const field of fields) {
    if ("catalog" in field && !Object.hasOwn(creation.catalogs, field.catalog))
      fail(`Unknown catalog for ${field.path}.`);
    if ("min" in field && typeof field.max === "number" && field.min > field.max)
      fail(`Invalid bounds for ${field.path}.`);
    if (
      field.type === "integer" &&
      field.select &&
      (typeof field.max !== "number" || field.max - field.min > 100)
    )
      fail(`Too many integer options for ${field.path}.`);
    if (
      field.type === "multiple" &&
      typeof field.max === "number" &&
      ((Array.isArray(creation.catalogs[field.catalog]) &&
        field.max > listOf(creation.catalogs[field.catalog]).length) ||
        (field.slots && field.slots.length !== field.max))
    )
      fail(`Invalid options for ${field.path}.`);
    if (field.type === "ranked" && !distinct(field.ranks.map(({ value }) => value)))
      fail(`Duplicate rank for ${field.path}.`);
  }
  const known = [
    ...fields.map(({ path }) => path),
    ...Object.keys(creation.constants),
    ...Object.keys(creation.groups),
  ];
  // A misspelled path would otherwise read as an absent value.
  /** @param {unknown} node */
  function checkExpressions(node) {
    if (Array.isArray(node)) node.forEach(checkExpressions);
    if (!isRecord(node)) return;
    if (typeof node.kind === "string" && ("path" in node || "paths" in node))
      for (const path of [node.path, ...listOf(node.paths)])
        if (typeof path === "string" && !known.some((id) => path === "build." + id))
          fail(`Unknown path ${path}.`);
    Object.values(node).forEach(checkExpressions);
  }
  for (const part of [creation.sections, creation.budgets, creation.groups]) checkExpressions(part);
  for (const items of Object.values(creation.catalogs))
    if (!Array.isArray(items)) checkExpressions(items);

  /** @param {z.infer<typeof condition>} when */
  function checkCondition(when) {
    const field = byPath.get(when.path);
    const catalog = field?.type === "choice" ? creation.catalogs[field.catalog] : undefined;
    if (!Array.isArray(catalog) || !catalog.some(({ id }) => id === when.equals))
      fail(`Invalid condition on ${when.path}.`);
  }
  for (const section of creation.sections) {
    if (section.collapsible && !section.label) fail(`Missing label for ${section.id}.`);
    if (section.group && !Object.hasOwn(creation.groups, section.group))
      fail(`Unknown group for ${section.id}.`);
    for (const { when } of section.help ?? []) if (when && !("kind" in when)) checkCondition(when);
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
}
