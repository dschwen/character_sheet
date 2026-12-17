import { z } from "zod";
import { childScope, nameValue } from "./formula.mjs";
import { defineLazily, loadProgram } from "./program.mjs";

/** @typedef {import("./formula.mjs").Scope} Scope */
/** @typedef {import("./program.mjs").Functions} Functions */
/** @typedef {Readonly<Record<string, unknown>>} Values */
/**
 * What a command can ask the app to do. Each effect receives the value its step describes, and
 * its result can be named with `$as`.
 * @typedef {Readonly<Record<string, (value: unknown) => unknown>>} Effects
 */

const formula = z.string().startsWith("=");
const name = z.string().regex(/^[A-Za-z_]\w*$/);

const directivesSchema = z
  .object({
    // Values named for this step and the ones after it, worked out when used.
    $let: z.record(name, z.unknown()).default({}),
    // Skips this step unless the formula holds.
    $when: formula.optional(),
    // Ends the command, and any command that runs it, unless the formula holds.
    $require: formula.optional(),
    // Stops with an error that tells the player why.
    $fail: z.string().optional(),
    // Runs another command. `$with` gives its arguments.
    $run: name.optional(),
    $with: z.unknown().array().default([]),
    // Names the result of the step's effect.
    $as: name.optional(),
  })
  .strict();
const stepsSchema = z.record(z.string(), z.unknown()).array();
const commandSchema = z.union([
  stepsSchema.transform((steps) => ({ parameters: [], steps })),
  z.object({ parameters: name.array().default([]), steps: stepsSchema }).strict(),
]);

const part = z
  .object({
    definitions: z.record(z.string(), z.unknown()).default({}),
    commands: z.record(name, commandSchema).default({}),
    blocks: z.record(z.string(), z.unknown()).default({}),
  })
  .strict();

/**
 * A sheet described by package data.
 *
 * - `definitions` are named values and functions.
 * - `blocks` are the templates of the sheet's panels. Their buttons and fields name a command.
 * - `commands` list the steps a button or field runs. A step can check a requirement, run another
 *   command, or ask for one effect such as `$save` or `$message`.
 */
export const sheetProgramSchema = z.object({
  parts: part.array(),
  summary: z.unknown().optional(),
  subtitle: z.unknown().optional(),
  quickActions: z.unknown().optional(),
  initiative: z.unknown().optional(),
});

/** Merges named entries and rejects a name that two parts use.
 * @template T @param {readonly Readonly<Record<string, T>>[]} groups @returns {Record<string, T>} */
export function mergeNamed(groups) {
  /** @type {Record<string, T>} */
  const result = {};
  for (const group of groups)
    for (const [key, value] of Object.entries(group)) {
      if (Object.hasOwn(result, key)) throw new Error(`${key} is defined twice.`);
      result[key] = value;
    }
  return result;
}

/**
 * @param {unknown} data
 * @param {{ definitions?: Record<string, unknown>, inputs: readonly string[],
 *   functions?: Functions, effects: readonly string[] }} host
 */
export function loadSheetProgram(data, { definitions = {}, inputs, functions = {}, effects }) {
  const { parts, ...views } = sheetProgramSchema.parse(data);
  const program = loadProgram({
    definitions: mergeNamed([definitions, ...parts.map((entry) => entry.definitions)]),
    inputs,
    functions,
  });
  const sources = mergeNamed(parts.map(({ commands }) => commands));
  const blocks = new Map(
    Object.entries(mergeNamed(parts.map((entry) => entry.blocks))).map(([id, source]) => [
      id,
      program.template(source, id),
    ]),
  );
  const keywords = new Set(Object.keys(directivesSchema.shape));

  const commands = new Map(
    Object.entries(sources).map(([id, { parameters, steps }]) => {
      const parsed = steps.map((step) => {
        const own = Object.entries(step);
        const directives = directivesSchema.parse(
          Object.fromEntries(own.filter(([key]) => keywords.has(key))),
        );
        const requested = own.filter(([key]) => !keywords.has(key));
        const [effect] = requested;
        if (requested.length > 1) throw new Error(`${id}: a step has one effect.`);
        if (effect && !effects.includes(effect[0].slice(1)))
          throw new Error(`${id} uses the unknown effect ${effect[0]}.`);
        if (directives.$run && (!Object.hasOwn(sources, directives.$run) || effect))
          throw new Error(`${id} cannot run ${directives.$run}.`);
        if (directives.$as && !effect) throw new Error(`${id}: $as needs an effect.`);
        return { directives, effect };
      });
      const locals = parsed.flatMap(({ directives: { $let, $as } }) => [
        ...Object.keys($let),
        ...($as ? [$as] : []),
      ]);
      const extra = [...new Set(["value", "clicked", ...parameters, ...locals])];
      /** @param {unknown} source @param {string} label */
      const compile = (source, label) => program.command(source, `${id}.${label}`, extra);
      return [
        id,
        {
          parameters,
          extra,
          steps: parsed.map(
            ({ directives: { $let, $when, $require, $fail, $run, $with, $as }, effect }) => ({
              values: Object.entries($let).map(([key, source]) => ({
                key,
                run: compile(source, key),
              })),
              when: $when === undefined ? undefined : compile($when, "$when"),
              require: $require === undefined ? undefined : compile($require, "$require"),
              fail: $fail === undefined ? undefined : compile($fail, "$fail"),
              run: $run,
              args: $with.map((source, index) => compile(source, `$with ${String(index)}`)),
              as: $as,
              effect: effect && { id: effect[0].slice(1), run: compile(effect[1], effect[0]) },
            }),
          ),
        },
      ];
    }),
  );

  /** @param {Scope} bound @param {Effects} host @param {string} id
   * @param {readonly unknown[]} args @param {Values} input @returns {Promise<boolean>} */
  async function perform(bound, host, id, args, input) {
    const command = commands.get(id);
    if (!command) throw new Error(`Unknown command ${id}.`);
    const scope = childScope(bound);
    for (const key of command.extra) nameValue(scope, key, input[key]);
    for (const [index, parameter] of command.parameters.entries())
      nameValue(scope, parameter, args[index]);
    for (const step of command.steps) {
      for (const { key, run } of step.values) defineLazily(scope, key, () => run(scope));
      if (step.when && !step.when(scope)) continue;
      if (step.require && !step.require(scope)) return false;
      if (step.fail) throw new Error(String(step.fail(scope)));
      if (step.run) {
        const given = step.args.map((run) => run(scope));
        if (!(await perform(bound, host, step.run, given, {}))) return false;
      }
      if (step.effect) {
        const value = step.effect.run(scope);
        const effect = host[step.effect.id];
        if (!effect) throw new Error(`The sheet cannot ${step.effect.id} here.`);
        const result = effect(value);
        // A field's change must reach the page before the next key press.
        const settled = result instanceof Promise ? /** @type {unknown} */ (await result) : result;
        if (step.as) nameValue(scope, step.as, settled);
      }
    }
    return true;
  }

  const summary = program.template(views.summary, "summary");
  const subtitle = program.template(views.subtitle ?? "", "subtitle");
  const quickActions = program.template(views.quickActions ?? [], "quickActions");
  const initiative = program.template(views.initiative, "initiative");

  return {
    /** The sheet for one set of inputs. @param {Values} values */
    open(values) {
      const scope = program.bind(values);
      return {
        summary: () => summary(scope),
        /** The line under the character's name. */
        subtitle: () => String(subtitle(scope)),
        quickActions: () => quickActions(scope),
        initiative: () => initiative(scope),
        /** The content of a panel, or nothing when no block has this ID. @param {string} id */
        block: (id) => blocks.get(id)?.(scope),
        /** Reads a definition, with arguments when it takes them.
         * @param {string} definition @param {readonly unknown[]} [args] */
        read: (definition, args) => program.read(scope, definition, args),
        /** Runs a command with the inputs this sheet was opened with.
         * @param {string} id @param {readonly unknown[]} args @param {Values} input
         * @param {Effects} host */
        run: async (id, args, input, host) => {
          try {
            await perform(scope, host, id, args, input);
          } catch (error) {
            // The player needs the reason, not the place in the package data.
            let cause = error;
            while (cause instanceof Error && cause.cause !== undefined) cause = cause.cause;
            throw cause;
          }
        },
      };
    },
    blockIds: [...blocks.keys()],
  };
}

/** @typedef {ReturnType<typeof loadSheetProgram>} SheetProgram */
/** @typedef {ReturnType<SheetProgram["open"]>} OpenSheet */
