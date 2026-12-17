import { z } from "zod";
import { applyEntry } from "./evaluation-steps.mjs";
import { isRecord } from "./formula.mjs";
import { sameValue } from "./formula.mjs";
import { loadProgram } from "./program.mjs";
import { mergeNamed } from "./sheet-program.mjs";

/** @typedef {Readonly<Record<string, unknown>>} Values */
/** @typedef {{ path: string, before: unknown, after: unknown, reason: string, traceId: string }} Change */
/** @typedef {{ id: string, severity: string, code: string, message: Record<string, string>,
 *   paths: string[] }} Issue */

const name = z.string().regex(/^[A-Za-z_]\w*$/);

/**
 * The shape of a request. Lists and records can be nested. A field that is `optional` or has a
 * `default` may be left out. A `confirmed` field must be true. The `key` of a variant says which set
 * of fields it has.
 * @typedef {{ optional?: boolean | undefined, default?: unknown }
 *   & ({ type: "text", max?: number | undefined } | { type: "boolean" } | { type: "confirmed" }
 *   | { type: "number", min?: number | undefined, max?: number | undefined }
 *   | { type: "integer", min?: number | undefined, max?: number | undefined }
 *   | { type: "choice", options: string[] }
 *   | { type: "list", of: Shape, min?: number | undefined }
 *   | { type: "record", fields: Record<string, Shape> }
 *   | { type: "variant", key: string, of: Record<string, Record<string, Shape>> })} Shape
 */
const field = { optional: z.boolean().optional(), default: z.unknown().optional() };
/** @type {z.ZodType<Shape>} */
const shapeSchema = z.lazy(() => {
  const bounds = { min: z.number().optional(), max: z.number().optional(), ...field };
  return z.discriminatedUnion("type", [
    z.object({ type: z.literal("text"), max: z.number().int().optional(), ...field }).strict(),
    z.object({ type: z.literal("boolean"), ...field }).strict(),
    z.object({ type: z.literal("confirmed"), ...field }).strict(),
    z.object({ type: z.literal("number"), ...bounds }).strict(),
    z.object({ type: z.literal("integer"), ...bounds }).strict(),
    z.object({ type: z.literal("choice"), options: z.string().array().min(1), ...field }).strict(),
    z
      .object({
        type: z.literal("list"),
        of: shapeSchema,
        min: z.number().int().optional(),
        ...field,
      })
      .strict(),
    z
      .object({ type: z.literal("record"), fields: z.record(z.string(), shapeSchema), ...field })
      .strict(),
    z
      .object({
        type: z.literal("variant"),
        key: z.string(),
        of: z.record(z.string(), z.record(z.string(), shapeSchema)),
        ...field,
      })
      .strict(),
  ]);
});

/** @param {Record<string, Shape>} fields @returns {Record<string, z.ZodType>} */
function fieldSchemas(fields) {
  return Object.fromEntries(
    Object.entries(fields).map(([key, shape]) => {
      const schema = requestSchema(shape);
      if (shape.default !== undefined) return [key, schema.default(shape.default)];
      return [key, shape.optional ? schema.optional() : schema];
    }),
  );
}

/** @param {Shape} shape @returns {z.ZodType} */
function requestSchema(shape) {
  switch (shape.type) {
    case "text":
      return z
        .string()
        .trim()
        .min(1)
        .max(shape.max ?? Infinity);
    case "boolean":
      return z.boolean();
    case "confirmed":
      return z.literal(true);
    case "number":
    case "integer": {
      const { min = -Infinity, max = Infinity } = shape;
      const number = z.number().min(min).max(max);
      return shape.type === "integer" ? number.int() : number;
    }
    case "choice":
      return z.string().refine((value) => shape.options.includes(value), {
        message: `Expected one of ${shape.options.join(", ")}.`,
      });
    case "list":
      return requestSchema(shape.of)
        .array()
        .min(shape.min ?? 0);
    case "record":
      return z.object(fieldSchemas(shape.fields)).strict();
    case "variant": {
      const variants = Object.entries(shape.of).map(([id, fields]) =>
        z.object({ ...fieldSchemas(fields), [shape.key]: z.literal(id) }).strict(),
      );
      return z.union(/** @type {[z.ZodType, z.ZodType]} */ (/** @type {unknown} */ (variants)));
    }
  }
}

const transitionSchema = z
  .object({
    request: shapeSchema,
    // Starts the ID of every trace, so that changes of different transitions stay apart.
    trace: z.string().min(1),
    checks: z.unknown().array(),
    changes: z.unknown().array(),
    result: z.record(z.string(), z.unknown()).default({}),
  })
  .strict();

const resolutionSchema = z
  .object({ request: shapeSchema, checks: z.unknown().array().default([]), result: z.unknown() })
  .strict();

/**
 * Changes to a document that package data describes.
 *
 * - `request` is the shape of what the caller asks for.
 * - `checks` is a template list of issues `{code, message, paths}`. Lists may be nested. An issue
 *   with an `id` came from another check and stays as it is. Each check sees the `issues` found
 *   before it. Any error stops the transition.
 * - `changes` is a list of templates. Each runs after the changes before it and sees their outcome
 *   as `next`. A change names a `path` and its new `value`, or `remove`, and says why with `reason`,
 *   `operation`, `inputs` and `sources`. An entry with its own `changes` groups them under `$when`.
 * - `result` adds properties to the outcome. It sees `next`, `applicable` and `issues`. Its
 *   `traces` explain what the transition settles besides the changes.
 *
 * A resolution answers a request without changing the document, such as how to roll a declared
 * attack. Its `checks` are templates `{message}`, or lists of them. The first one found refuses the
 * request.
 *
 * The `steps` build the sheet of a character. Each is a list of templates that add to the sheet, as
 * `evaluation-steps.mjs` describes. Each template sees the sheet so far as `partial`. One part has
 * the `evaluation`: the parts of the sheet at the `start`, the order of the `steps` and the
 * `result`, which sees the finished sheet as `partial`. Optional `guards` can report issues
 * before running any calculations that require a well-formed character.
 */
const evaluationSchema = z
  .object({
    start: z.record(z.string(), z.unknown()),
    guards: z.unknown().array().default([]),
    steps: name.array().min(1),
    result: z.unknown(),
  })
  .strict();

const programSchema = z.object({
  parts: z
    .object({
      definitions: z.record(z.string(), z.unknown()).default({}),
      transitions: z.record(name, transitionSchema).default({}),
      resolutions: z.record(name, resolutionSchema).default({}),
      steps: z.record(name, z.unknown().array()).default({}),
      evaluation: evaluationSchema.optional(),
    })
    .strict()
    .array(),
});

const refusalSchema = z.object({ message: z.string() }).strict();
const issueSchema = z.object({
  id: z.string().optional(),
  severity: z.string().default("error"),
  code: z.string(),
  message: z.union([z.string().transform((en) => ({ en })), z.record(z.string(), z.string())]),
  paths: z.string().array(),
});
const changeSchema = z
  .object({
    path: z.union([z.string(), z.number().int()]).array().min(1),
    value: z.unknown().optional(),
    remove: z.boolean().default(false),
    // What the player had, when the document leaves it out.
    before: z.unknown().optional(),
    reason: z.string(),
    operation: z.string(),
    inputs: z.unknown().array(),
    sources: z.unknown().array(),
  })
  .strict();

const traceSchema = z
  .object({
    operation: z.string(),
    inputs: z.unknown().array(),
    result: z.unknown().optional(),
    label: z.string().optional(),
    sources: z.unknown().array(),
  })
  .strict();
const settledSchema = traceSchema.extend({ id: z.string() });

/** @typedef {z.infer<typeof changeSchema>["path"]} Path */

/** The place of a path step in a list: its index, or the entry with that ID.
 * @param {readonly unknown[]} list @param {string | number} step */
function placeIn(list, step) {
  const at =
    typeof step === "number" ? step : list.findIndex((item) => isRecord(item) && item.id === step);
  if (at < 0 || at >= list.length) throw new Error(`The list has no entry ${String(step)}.`);
  return at;
}

/** @param {unknown} source @param {Path} path @returns {unknown} */
function readAt(source, [step, ...rest]) {
  if (step === undefined) return source;
  if (Array.isArray(source)) return readAt(source[placeIn(source, step)], rest);
  return isRecord(source) && Object.hasOwn(source, step) ? readAt(source[step], rest) : undefined;
}

/** A copy with one value replaced, or removed when it is missing.
 * @param {unknown} source @param {Path} path @param {unknown} value @returns {unknown} */
function replaceAt(source, [step, ...rest], value) {
  if (step === undefined) return value;
  if (Array.isArray(source)) {
    /** @type {unknown[]} */
    const list = source;
    const at = placeIn(list, step);
    return list.map((item, index) => (index === at ? replaceAt(item, rest, value) : item));
  }
  if (!isRecord(source)) throw new Error(`Nothing holds ${String(step)}.`);
  const next = replaceAt(source[step], rest, value);
  if (next !== undefined) return { ...source, [step]: next };
  return Object.fromEntries(Object.entries(source).filter(([key]) => key !== String(step)));
}

/**
 * @param {unknown} data
 * @param {{ inputs: readonly string[], lasting?: readonly string[], document: string,
 *   functions?: import("./program.mjs").Functions }} host `document` names the input that a
 *   transition changes. Formulas also see the checked `request`.
 */
export function loadTransitions(data, { inputs, lasting, document, functions = {} }) {
  const { parts } = programSchema.parse(data);
  const program = loadProgram({
    definitions: mergeNamed(parts.map(({ definitions }) => definitions)),
    inputs: [...inputs, "request"],
    ...(lasting && { lasting }),
    functions,
  });

  /** @typedef {(scope: import("./formula.mjs").Scope, next: unknown) => Iterable<unknown>} Step */
  /** @param {unknown} source @param {string} place @returns {Step} */
  function compileChange(source, place) {
    if (isRecord(source) && Array.isArray(source.changes)) {
      const { changes, $when = "=true", ...others } = source;
      if (Object.keys(others).length) throw new Error(`${place}: a group holds only changes.`);
      const when = program.template([{ $when, $value: true }], place, ["next"]);
      const steps = changes.map((change, index) =>
        compileChange(change, `${place}[${String(index)}]`),
      );
      return (scope, next) =>
        /** @type {unknown[]} */ (when(scope, { next })).length ? steps : [];
    }
    const run = program.template([source], place, ["next"]);
    return (scope, next) => /** @type {unknown[]} */ (run(scope, { next }));
  }

  const transitions = Object.fromEntries(
    Object.entries(mergeNamed(parts.map(({ transitions }) => transitions))).map(([id, source]) => [
      id,
      {
        trace: source.trace,
        request: requestSchema(source.request),
        checks: source.checks.map((check, index) =>
          program.template([check], `${id} check ${String(index + 1)}`, ["issues"]),
        ),
        changes: source.changes.map((change, index) =>
          compileChange(change, `${id} change ${String(index + 1)}`),
        ),
        result: program.template(source.result, `${id} result`, ["next", "applicable", "issues"]),
      },
    ]),
  );

  const resolutions = Object.fromEntries(
    Object.entries(mergeNamed(parts.map(({ resolutions }) => resolutions))).map(([id, source]) => [
      id,
      {
        request: requestSchema(source.request),
        checks: source.checks.map((check, index) =>
          program.template([check], `${id} check ${String(index + 1)}`),
        ),
        result: program.template(source.result, `${id} result`),
      },
    ]),
  );

  const steps = Object.fromEntries(
    Object.entries(mergeNamed(parts.map((part) => part.steps))).map(([id, entries]) => [
      id,
      entries.map((entry, index) =>
        program.template([entry], `${id} entry ${String(index + 1)}`, ["partial"]),
      ),
    ]),
  );

  const evaluations = parts.flatMap((part) => part.evaluation ?? []);
  if (evaluations.length > 1) throw new Error("The package has more than one evaluation.");
  const [evaluation] = evaluations;
  const order = evaluation?.steps ?? [];
  for (const id of order)
    if (!Object.hasOwn(steps, id)) throw new Error(`The package has no step ${id}.`);
  for (const id of Object.keys(steps))
    if (order.filter((other) => other === id).length !== 1)
      throw new Error(`The evaluation must run step ${id} once.`);
  const guards =
    evaluation?.guards.map((entry, index) =>
      program.template([entry], `evaluation guard ${String(index + 1)}`),
    ) ?? [];
  const orderedSteps = order.flatMap((id) => steps[id] ?? []);
  const finish = program.template(evaluation?.result, "evaluation result", ["partial"]);

  /** Builds the sheet of a character. @param {Values} values */
  function evaluate(values) {
    if (!evaluation) throw new Error("The package has no evaluation.");
    const scope = program.bind(values);
    /** @type {import("./evaluation-steps.mjs").Sheet} */
    const sheet = { facts: {}, values: {}, traces: {}, validations: [], ...evaluation.start };
    for (const guard of guards) {
      const entries = /** @type {unknown[]} */ (guard(scope));
      for (const entry of entries.flat(Infinity)) applyEntry(sheet, entry);
    }
    if (sheet.validations.some((issue) => isRecord(issue) && issue.severity === "error"))
      return sheet;
    for (const template of orderedSteps) {
      const entries = /** @type {unknown[]} */ (template(scope, { partial: sheet }));
      for (const entry of entries.flat(Infinity)) applyEntry(sheet, entry);
    }
    return finish(scope, { partial: sheet });
  }

  /** Answers a request, or throws the reason to refuse it.
   * @param {string} id @param {Values} values @param {unknown} request */
  function resolve(id, values, request) {
    const resolution = Object.hasOwn(resolutions, id) ? resolutions[id] : undefined;
    if (!resolution) throw new Error(`The package has no resolution ${id}.`);
    const scope = program.bind({ ...values, request: resolution.request.parse(request) });
    for (const check of resolution.checks) {
      const [refusal] = /** @type {unknown[]} */ (check(scope)).flat(Infinity);
      if (refusal !== undefined) throw new Error(refusalSchema.parse(refusal).message);
    }
    return resolution.result(scope);
  }

  /**
   * Works out a transition without changing its inputs.
   * @param {string} id @param {Values} values @param {unknown} request
   */
  function propose(id, values, request) {
    const transition = Object.hasOwn(transitions, id) ? transitions[id] : undefined;
    if (!transition) throw new Error(`The package has no transition ${id}.`);
    const scope = program.bind({ ...values, request: transition.request.parse(request) });
    /** @type {Issue[]} */
    const issues = [];
    for (const check of transition.checks) {
      const found = /** @type {unknown[]} */ (check(scope, { issues: [...issues] }));
      for (const entry of found.flat(Infinity)) {
        const { id: known, ...issue } = issueSchema.parse(entry);
        const numbered = `${issue.code.toLowerCase()}-${String(issues.length + 1)}`;
        issues.push({ id: known ?? numbered, ...issue });
      }
    }
    const applicable = !issues.some(({ severity }) => severity === "error");
    let next = values[document];
    /** @type {Change[]} */
    const changes = [];
    /** @type {Record<string, unknown>} */
    const traces = {};

    /** @param {string} id @param {string} node @param {z.infer<typeof traceSchema>} trace */
    function explain(id, node, { operation, inputs, result, label, sources }) {
      const step = { id: `${id}.${node}`, operation, inputs, output: result };
      const nodes = [label === undefined ? step : { ...step, label }];
      traces[id] = { id, result, nodes, sourceReferences: sources };
    }
    /** @param {unknown} source */
    function apply(source) {
      const change = changeSchema.parse(source);
      const path = change.path.join(".");
      if (!change.remove && change.value === undefined) throw new Error(`${path} has no value.`);
      const before = change.before ?? readAt(next, change.path) ?? null;
      const after = change.remove ? null : change.value;
      next = replaceAt(next, change.path, change.remove ? undefined : after);
      if (sameValue(before, after)) return;
      const { reason, operation, inputs, sources } = change;
      const traceId = `${transition?.trace ?? ""}.${path}`;
      changes.push({ path, before, after, reason, traceId });
      explain(traceId, "apply", { operation, inputs, result: after, label: reason, sources });
    }
    /** @param {Iterable<unknown>} steps */
    function run(steps) {
      for (const step of steps) {
        if (typeof step === "function") {
          const group = /** @type {Step} */ (step);
          run(group(scope, next));
        } else if (Array.isArray(step)) run(step);
        else apply(step);
      }
    }
    if (applicable) run(transition.changes);
    const { traces: settled = [], ...result } = /** @type {Values} */ (
      transition.result(scope, { next, applicable, issues })
    );
    for (const { id: settledId, ...trace } of settledSchema.array().parse(settled))
      explain(settledId, "settle", trace);
    return {
      ...result,
      applicable,
      changes,
      validations: issues,
      traces,
    };
  }

  /** Reads a definition, with arguments when it takes them. Inputs that are left out are missing.
   * @param {string} definition @param {readonly unknown[]} [args] @param {Values} [values] */
  function read(definition, args, values = {}) {
    return program.read(program.bind(values), definition, args);
  }
  return { propose, resolve, evaluate, read };
}
