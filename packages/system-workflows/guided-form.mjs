import { z } from "zod";
import { isRecord } from "./expression.mjs";
import { loadProgram } from "./program.mjs";

/** @typedef {import("./formula.mjs").Scope} Scope */
/** @typedef {import("./formula.mjs").Callable} Callable */
/** @typedef {Record<string, unknown>} Draft */
/** @typedef {Readonly<Record<string, unknown>>} Options */
/** @typedef {{ value?: unknown, clicked?: unknown, args?: readonly unknown[] }} ActionInput */

const formula = z.string().startsWith("=");
const name = z.string().regex(/^[A-Za-z_]\w*$/);

/**
 * One change to a draft. Assignments in a step all read the draft as the step found it, and the
 * next step sees the result.
 * @typedef {Record<string, unknown>} Step
 */
const directivesSchema = z
  .object({
    // Ends the action unless the formula holds.
    $require: formula.optional(),
    // Skips this step unless the formula holds.
    $when: formula.optional(),
    // Assigns the properties of an object that a formula gives.
    $assign: formula.optional(),
    // Starts over with these options.
    $restart: z.record(z.unknown()).optional(),
    // Runs the steps of another action. `$with` gives its arguments.
    $run: name.optional(),
    $with: z.unknown().array().default([]),
    // Runs steps for every item of a list. The list is read once.
    $each: formula.optional(),
    $as: name.default("item"),
    $do: z.record(z.unknown()).array().optional(),
  })
  .strict();
const actionSchema = z
  .object({ parameters: name.array().default([]), steps: z.record(z.unknown()).array() })
  .strict();

const formSchema = z
  .object({
    start: z.record(z.unknown()).array().min(1),
    issues: z.unknown(),
    // What the host's check of the document adds.
    resultIssues: z.unknown().default([]),
    form: z.unknown(),
    document: z.unknown(),
  })
  .strict();

/**
 * Forms whose choices depend on each other, described by package data. The forms of a package
 * share definitions and actions.
 *
 * - `start` creates the first draft from `options`.
 * - `actions` change the draft. They read the control's `value` and the `clicked` option.
 * - `issues` lists what still needs attention.
 * - `form` describes the steps and fields. A field's `action` names the action it runs.
 * - `document` is the saved result.
 *
 * The templates can read `draft`, `options` and `result`, which the host works out from the
 * document. `form` also reads the current `issues`.
 */
export const guidedFormsSchema = z
  .object({
    definitions: z.record(z.unknown()),
    actions: z.record(
      name,
      z.union([
        z
          .record(z.unknown())
          .array()
          .transform((steps) => ({ parameters: [], steps })),
        actionSchema,
      ]),
    ),
    forms: z.record(name, formSchema),
  })
  .strict();

const inputs = ["draft", "options", "result", "issues"];
const controls = ["value", "clicked"];

/** @param {unknown} value */
function asRecord(value) {
  return isRecord(value) ? value : {};
}

/** @param {unknown} data @param {{ functions: Readonly<Record<string, Callable>> }} host */
export function loadGuidedForms(data, { functions }) {
  const source = guidedFormsSchema.parse(data);
  const program = loadProgram({ definitions: source.definitions, inputs, functions });
  /** @typedef {{ draft: Draft, options: Options, stopped: boolean, restart: (options: Options) => Draft }} Run */
  /** @typedef {(run: Run, values: Readonly<Scope>) => void} Change */

  /** @type {Map<string, { parameters: readonly string[], change: Change }>} */
  const actions = new Map();

  /** @param {readonly Step[]} steps @param {string} place @param {readonly string[]} names
   * @returns {Change} */
  function compileSteps(steps, place, names) {
    const changes = steps.map((step, index) =>
      compileStep(step, `${place}[${String(index)}]`, names),
    );
    return (run, values) => {
      for (const change of changes) {
        if (run.stopped) return;
        change(run, values);
      }
    };
  }

  /** @param {Step} step @param {string} place @param {readonly string[]} names @returns {Change} */
  function compileStep(step, place, names) {
    const { $require, $when, $assign, $restart, $run, $with, $each, $as, $do } =
      directivesSchema.parse(
        Object.fromEntries(Object.entries(step).filter(([key]) => key.startsWith("$"))),
      );
    const assigned = Object.fromEntries(
      Object.entries(step).filter(([key]) => !key.startsWith("$")),
    );
    if (($each === undefined) !== ($do === undefined))
      throw new Error(`${place}: $each and $do belong together.`);
    if ($run !== undefined && !Object.hasOwn(source.actions, $run))
      throw new Error(`${place} runs the unknown action ${$run}.`);
    const read = (/** @type {unknown} */ template, /** @type {string} */ part) => {
      const compiled = program.template(template, `${place}.${part}`, names);
      return (/** @type {Run} */ { draft, options }, /** @type {Readonly<Scope>} */ values) =>
        compiled(program.bind({ draft, options }), values);
    };
    const require = $require === undefined ? undefined : read($require, "$require");
    const when = $when === undefined ? undefined : read($when, "$when");
    const list = $each === undefined ? undefined : read($each, "$each");
    const given = read($with, "$with");
    const nested = compileSteps($do ?? [], place, [...names, $as]);
    const assign = read(assigned, "set");
    const named = $assign === undefined ? undefined : read($assign, "$assign");
    const restart = $restart === undefined ? undefined : read($restart, "$restart");
    return (run, values) => {
      if (require && !require(run, values)) {
        run.stopped = true;
        return;
      }
      if (when && !when(run, values)) return;
      const options = restart?.(run, values);
      if (isRecord(options)) run.draft = run.restart(options);
      const changes = { ...asRecord(assign(run, values)), ...asRecord(named?.(run, values)) };
      if (Object.keys(changes).length) run.draft = { ...run.draft, ...changes };
      const items = list?.(run, values);
      if (Array.isArray(items))
        for (const item of /** @type {unknown[]} */ (items))
          nested(run, { ...values, [$as]: item });
      if ($run !== undefined) {
        const args = given(run, values);
        runAction($run, run, { ...values, args: Array.isArray(args) ? args : [] });
      }
    };
  }

  /** @param {string} id @param {Run} run @param {ActionInput} input */
  function runAction(id, run, { value, clicked, args = [] }) {
    const action = actions.get(id);
    if (!action) throw new Error(`Unknown action ${id}.`);
    // A requirement ends only the action that states it.
    const inner = { ...run, stopped: false };
    action.change(inner, {
      value,
      clicked,
      ...Object.fromEntries(action.parameters.map((name, index) => [name, args[index]])),
    });
    run.draft = inner.draft;
  }

  for (const [id, { parameters, steps }] of Object.entries(source.actions))
    actions.set(id, {
      parameters,
      change: compileSteps(steps, id, [...controls, ...parameters]),
    });

  /** @param {string} id */
  function loadForm(id) {
    const form = source.forms[id];
    if (!form) throw new Error(`Unknown form ${id}.`);
    const start = compileSteps(form.start, `${id}.start`, []);
    const issues = program.template(form.issues, `${id}.issues`);
    const resultIssues = program.template(form.resultIssues, `${id}.resultIssues`);
    const layout = program.template(form.form, `${id}.form`);
    const document = program.template(form.document, `${id}.document`);

    /** @param {Options} options @returns {Draft} */
    function create(options) {
      const run = { draft: {}, options, stopped: false, restart: create };
      start(run, {});
      return run.draft;
    }
    return {
      start: create,
      /** @param {Draft} draft @param {string} action @param {ActionInput} [input]
       * @param {Options} [options] @returns {Draft} */
      act(draft, action, input = {}, options = {}) {
        const run = { draft, options, stopped: false, restart: create };
        runAction(action, run, input);
        return run.draft;
      },
      /** @param {Draft} draft @param {Options} [options] */
      issues(draft, options = {}) {
        return z
          .string()
          .array()
          .parse(issues(program.bind({ draft, options })));
      },
      /** @param {Draft} draft @param {Options} options @param {unknown} result */
      resultIssues(draft, options, result) {
        return z
          .string()
          .array()
          .parse(resultIssues(program.bind({ draft, options, result })));
      },
      /** @param {Draft} draft @param {Options} options @param {unknown} [result] */
      document(draft, options, result) {
        return document(program.bind({ draft, options, result }));
      },
      /** @param {Draft} draft @param {Options} options @param {unknown} result
       * @param {readonly string[]} issues */
      form(draft, options, result, issues) {
        return layout(program.bind({ draft, options, result, issues }));
      },
    };
  }

  /** @type {Map<string, ReturnType<typeof loadForm>>} */
  const forms = new Map();
  return {
    /** @param {string} id */
    form(id) {
      const form = forms.get(id) ?? loadForm(id);
      forms.set(id, form);
      return form;
    },
    /** Reads a definition, with arguments when it takes them.
     * @param {string} definition @param {{ draft?: Draft, options?: Options }} [values]
     * @param {readonly unknown[]} [args] */
    read(definition, values = {}, args) {
      const value = program.bind(values)[definition];
      if (!args || typeof value !== "function") return value;
      const call = /** @type {Callable} */ (value);
      return call(...args);
    },
  };
}

/** @typedef {ReturnType<typeof loadGuidedForms>} GuidedForms */
/** @typedef {ReturnType<GuidedForms["form"]>} GuidedForm */
