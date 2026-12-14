import { z } from "zod";
import { childScope, formulaFunctions, nameValue, parseFormula } from "./formula.mjs";
import { isRecord } from "./expression.mjs";

/**
 * Named definitions that package data writes as templates.
 *
 * A template is JSON in which text starting with `=` is a formula. An object can also carry:
 * - `$each` and `$as`: in a list, repeat this entry for every item of a formula's list
 * - `$let`: values named for the rest of the entry, worked out when used
 * - `$when`: in a list, leave the entry out unless the formula holds
 * - `$spread`: start from the object a formula gives
 * - `$value`: use this template instead of the remaining properties
 *
 * Properties without a value are left out.
 */

/** @typedef {import("./formula.mjs").Scope} Scope */
/** @typedef {import("./formula.mjs").Run} Run */
/** @typedef {import("./formula.mjs").Callable} Callable */
/**
 * Functions the host supplies. An object groups functions under a name, as in `rules.heal(amount)`.
 * @typedef {Readonly<Record<string, unknown>>} Functions
 */
/** @typedef {{ run: (scope: Scope) => unknown[], names: ReadonlySet<string> }} Entries */
/** @typedef {{ run: Run, names: ReadonlySet<string> }} Template */

const identifier = /^[A-Za-z_]\w*$/;
const formulaText = z.string().startsWith("=");
const directivesSchema = z
  .object({
    $each: formulaText.optional(),
    $as: z.string().regex(identifier).default("item"),
    $let: z.record(z.string().regex(identifier), z.unknown()).default({}),
    $when: formulaText.optional(),
    $spread: formulaText.optional(),
    $value: z.unknown().optional(),
  })
  .strict();

/** @param {unknown} source @param {string} place @returns {Template} */
function compileTemplate(source, place) {
  if (typeof source === "string" && source.startsWith("=")) {
    try {
      return parseFormula(source.slice(1));
    } catch (error) {
      throw new Error(`${place}: ${error instanceof Error ? error.message : "Invalid formula."}`);
    }
  }
  if (Array.isArray(source)) {
    const entries = source.map((entry, index) =>
      compileEntry(entry, `${place}[${String(index)}]`, true),
    );
    return {
      run: (scope) => entries.flatMap(({ run }) => run(scope)),
      names: new Set(entries.flatMap(({ names }) => [...names])),
    };
  }
  if (!isRecord(source)) return { run: () => source, names: new Set() };
  const { run, names } = compileEntry(source, place, false);
  return { run: (scope) => run(scope)[0], names };
}

/** @param {unknown} source @param {string} place @param {boolean} listed @returns {Entries} */
function compileEntry(source, place, listed) {
  if (!isRecord(source)) {
    const { run, names } = compileTemplate(source, place);
    return { run: (scope) => [run(scope)], names };
  }
  const directives = directivesSchema.parse(
    Object.fromEntries(Object.entries(source).filter(([key]) => key.startsWith("$"))),
  );
  if (!listed && (directives.$each ?? directives.$when))
    throw new Error(`${place}: $each and $when belong in a list.`);
  /** @param {unknown} part @param {string} name */
  const compile = (part, name) => compileTemplate(part, `${place}.${name}`);
  const each = directives.$each === undefined ? undefined : compile(directives.$each, "$each");
  const when = directives.$when === undefined ? undefined : compile(directives.$when, "$when");
  const spread =
    directives.$spread === undefined ? undefined : compile(directives.$spread, "$spread");
  const variables = Object.entries(directives.$let).map(([name, value]) => ({
    name,
    ...compile(value, name),
  }));
  const properties = Object.entries(source)
    .filter(([key]) => !key.startsWith("$"))
    .map(([key, value]) => ({ key, ...compile(value, key) }));
  const value = "$value" in source ? compile(source.$value, "$value") : undefined;
  if (value && (properties.length || spread)) throw new Error(`${place}: $value stands alone.`);

  // Names the entry declares itself are not needed from outside.
  const inner = [when, spread, value, ...properties].flatMap((part) => [...(part?.names ?? [])]);
  const needed = [...variables]
    .reverse()
    .reduce(
      (/** @type {string[]} */ names, variable) => [
        ...names.filter((name) => name !== variable.name),
        ...variable.names,
      ],
      inner,
    );
  const names = new Set([
    ...(each ? needed.filter((name) => name !== directives.$as) : needed),
    ...(each?.names ?? []),
  ]);

  /** @param {Scope} outer @param {unknown[]} item @returns {unknown[]} */
  function entry(outer, ...item) {
    const scope = childScope(outer);
    if (item.length) nameValue(scope, directives.$as, item[0]);
    for (const { name, run } of variables) defineLazily(scope, name, () => run(scope));
    if (when && !when.run(scope)) return [];
    if (value) return [value.run(scope)];
    const base = spread?.run(scope);
    /** @type {Record<string, unknown>} */
    const result = isRecord(base) ? { ...base } : {};
    for (const { key, run } of properties) {
      const property = run(scope);
      if (property !== undefined) result[key] = property;
    }
    return [result];
  }
  return {
    names,
    run: (scope) => {
      if (!each) return entry(scope);
      const items = each.run(scope);
      if (!Array.isArray(items)) throw new Error(`${place}: $each needs a list.`);
      return items.flatMap((/** @type {unknown} */ item) => entry(scope, item));
    },
  };
}

/** @param {string} signature */
function readSignature(signature) {
  const [, name, , list] = /^(\w+)(\(([\w, ]*)\))?$/.exec(signature) ?? [];
  if (!name || !identifier.test(name)) throw new Error(`Invalid definition ${signature}.`);
  return {
    name,
    parameters: list === undefined ? undefined : list.split(",").map((part) => part.trim()),
  };
}

/** Whether two values, or lists entry by entry, are the same objects.
 * @param {unknown} left @param {unknown} right */
function sameEntries(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right)) return left === right;
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

class DefinitionError extends Error {}

/** Names the definition in which a formula failed. @template T
 * @param {string} name @param {() => T} compute @returns {T} */
function located(name, compute) {
  try {
    return compute();
  } catch (error) {
    if (error instanceof DefinitionError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw new DefinitionError(`${name}: ${message}`, { cause: error });
  }
}

/** @param {Run} run @param {readonly string[]} parameters @param {Scope} scope @returns {Callable} */
function definedFunction(run, parameters, scope) {
  /** @type {Map<string, unknown>} */
  const results = new Map();
  return (...args) => {
    const call = () => {
      const inner = childScope(scope);
      for (const [index, parameter] of parameters.entries())
        nameValue(inner, parameter, args[index]);
      return run(inner);
    };
    if (args.some((arg) => (typeof arg === "object" && arg !== null) || typeof arg === "function"))
      return call();
    const key = JSON.stringify(args);
    if (!results.has(key)) results.set(key, call());
    return results.get(key);
  };
}

/** Names a value that is worked out when first used.
 * @param {Scope} scope @param {string} name @param {() => unknown} compute */
export function defineLazily(scope, name, compute) {
  let state = 0;
  /** @type {unknown} */
  let value;
  Object.defineProperty(scope, name, {
    enumerable: true,
    configurable: true,
    get: () => {
      if (state === 1) throw new Error(`${name} is defined by itself.`);
      if (state === 0) {
        state = 1;
        try {
          value = compute();
          state = 2;
        } finally {
          if (state === 1) state = 0;
        }
      }
      return value;
    },
  });
}

/**
 * Loads definitions. Those that depend on an input are worked out for each set of inputs and the
 * others once. `lasting` names inputs that seldom change, such as the content of a package. What
 * depends on no other input is kept until they do.
 * @param {{ definitions: Record<string, unknown>, inputs: readonly string[],
 *   lasting?: readonly string[], functions?: Functions }} source
 */
export function loadProgram({ definitions, inputs, lasting = [], functions = {} }) {
  const compiled = Object.entries(definitions).map(([signature, source]) => {
    const { name, parameters } = readSignature(signature);
    const { run, names } = compileTemplate(source, name);
    return {
      name,
      parameters,
      run,
      needs: [...names].filter((needed) => !parameters?.includes(needed)),
    };
  });
  const builtin = { ...formulaFunctions, ...functions };
  for (const input of inputs)
    if (Object.hasOwn(builtin, input)) throw new Error(`The input ${input} hides a function.`);
  const known = new Set([...Object.keys(builtin), ...inputs]);
  for (const { name } of compiled) {
    if (known.has(name)) throw new Error(`${name} is defined twice.`);
    known.add(name);
  }
  /** @param {Iterable<string>} names @param {string} place @param {readonly string[]} [extra] */
  function check(names, place, extra = []) {
    for (const name of names)
      if (!known.has(name) && !extra.includes(name))
        throw new Error(`${place} uses the unknown name ${name}.`);
  }
  for (const { name, needs } of compiled) check(needs, name);

  /** The names that depend on some of the inputs. @param {readonly string[]} some */
  function dependents(some) {
    const names = new Set(some);
    for (let size = -1; size !== names.size;) {
      size = names.size;
      for (const { name, needs } of compiled)
        if (needs.some((needed) => names.has(needed))) names.add(name);
    }
    return names;
  }
  const varying = dependents(inputs.filter((input) => !lasting.includes(input)));
  const kept = dependents(lasting);
  const layers = [
    compiled.filter(({ name }) => !varying.has(name) && !kept.has(name)),
    compiled.filter(({ name }) => !varying.has(name) && kept.has(name)),
    compiled.filter(({ name }) => varying.has(name)),
  ];

  /** @param {Scope} scope @param {number} layer */
  function define(scope, layer) {
    for (const { name, parameters, run } of layers[layer] ?? [])
      defineLazily(scope, name, () =>
        parameters
          ? definedFunction((inner) => located(name, () => run(inner)), parameters, scope)
          : located(name, () => run(scope)),
      );
    return scope;
  }
  const shared = define(Object.assign(childScope(null), builtin), 0);
  /** @type {Scope | undefined} */
  let latest;

  /** @param {Readonly<Record<string, unknown>>} values */
  function lastingScope(values) {
    if (latest && lasting.every((input) => sameEntries(latest?.[input], values[input])))
      return latest;
    latest = childScope(shared);
    for (const input of lasting) latest[input] = values[input];
    return define(latest, 1);
  }

  /** A set of inputs. Inputs that are left out read as missing values.
   * @param {Readonly<Record<string, unknown>>} values */
  function bind(values) {
    const scope = childScope(lastingScope(values));
    for (const input of inputs) if (!lasting.includes(input)) scope[input] = values[input];
    return define(scope, 2);
  }

  /** Compiles a template that also sees some named values of the scope it runs in.
   * @param {unknown} source @param {string} place @param {readonly string[]} [extra] */
  function command(source, place, extra = []) {
    const { run, names } = compileTemplate(source, place);
    check(names, place, extra);
    return (/** @type {Scope} */ scope) => {
      try {
        return run(scope);
      } catch (error) {
        throw new Error(`${place}: ${error instanceof Error ? error.message : String(error)}`, {
          cause: error,
        });
      }
    };
  }

  /** Compiles a template that runs against bound inputs and some named values.
   * @param {unknown} source @param {string} place @param {readonly string[]} [extra] */
  function template(source, place, extra = []) {
    const run = command(source, place, extra);
    return (/** @type {Scope} */ scope, /** @type {Readonly<Scope>} */ values = {}) => {
      const inner = childScope(scope);
      for (const name of extra) nameValue(inner, name, values[name]);
      return run(inner);
    };
  }

  /** Reads a definition, with arguments when it takes them.
   * @param {Scope} scope @param {string} definition @param {readonly unknown[]} [args] */
  function read(scope, definition, args) {
    const value = scope[definition];
    if (!args || typeof value !== "function") return value;
    const call = /** @type {Callable} */ (value);
    return call(...args);
  }
  return { bind, command, template, read };
}

/** @typedef {ReturnType<typeof loadProgram>} Program */
