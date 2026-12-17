/**
 * The formula language of package data. Formulas read values and build new ones. They cannot change
 * a value or reach anything the host did not name.
 *
 *   skills.filter(id => !taken.includes(id)).slice(0, count)
 *   let row = rows.find(row => row.level == level); row.bonus ?? 2
 *
 * Operators work as in JavaScript with these differences. `==` compares lists and objects by
 * content and treats a missing value as null. Reading a property of a missing value gives a
 * missing value. Objects leave out missing values. Arithmetic requires numbers.
 */

/** @typedef {Record<string, unknown>} Scope */
/** @typedef {(...args: unknown[]) => unknown} Callable */
/** @typedef {(scope: Scope) => unknown} Run */
/** @typedef {{ run: Run, names: ReadonlySet<string> }} Formula */
/** @typedef {{ type: "number" | "string" | "template" | "name" | "symbol" | "end", text: string, at: number }} Token */

const symbols = /^(?:\.\.\.|=>|\?\?|\|\||&&|==|!=|<=|>=|[<>+\-*/%!?:.,;=()[\]{}])/;

/** @param {string} source @returns {Token[]} */
function tokenize(source) {
  /** @type {Token[]} */
  const tokens = [];
  let at = 0;
  while (at < source.length) {
    const rest = source.slice(at);
    const space = /^\s+/.exec(rest);
    if (space) {
      at += space[0].length;
      continue;
    }
    const start = at;
    const number = /^\d+(?:\.\d+)?/.exec(rest);
    const name = /^[A-Za-z_]\w*/.exec(rest);
    const quoted = /^'((?:[^'\\]|\\.)*)'/.exec(rest);
    const symbol = symbols.exec(rest);
    /** @param {Token["type"]} type @param {string} text @param {number} length */
    const add = (type, text, length) => {
      tokens.push({ type, text, at: start });
      at += length;
    };
    if (number) add("number", number[0], number[0].length);
    else if (name) add("name", name[0], name[0].length);
    else if (quoted) add("string", (quoted[1] ?? "").replace(/\\(.)/g, "$1"), quoted[0].length);
    else if (rest.startsWith("`")) {
      const text = templateText(rest);
      add("template", text, text.length + 2);
    } else if (symbol) add("symbol", symbol[0], symbol[0].length);
    else throw new Error(`Unexpected ${rest.charAt(0)} at ${String(at)} in formula: ${source}`);
  }
  tokens.push({ type: "end", text: "", at });
  return tokens;
}

/** The text between backticks, including any nested templates. @param {string} source */
function templateText(source) {
  let depth = 0;
  for (let at = 1; at < source.length; at += 1) {
    if (depth === 0 && source[at] === "`") return source.slice(1, at);
    if (source.startsWith("${", at)) {
      depth += 1;
      at += 1;
    } else if (depth > 0) {
      if (source[at] === "`") at += templateText(source.slice(at)).length + 1;
      else if (source[at] === "{") depth += 1;
      else if (source[at] === "}") depth -= 1;
    }
  }
  throw new Error(`Unclosed template in formula: ${source}`);
}

/** True for a plain object, not a list. @param {unknown} value
 * @returns {value is Record<string, unknown>} */
export function isRecord(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** A scope that also sees the names of its parent. @param {Scope | null} parent */
export function childScope(parent) {
  /** @type {unknown} */
  const scope = Object.create(parent);
  return /** @type {Scope} */ (scope);
}

/** Names a value, hiding the same name in the parent scope.
 * @param {Scope} scope @param {string} name @param {unknown} value */
export function nameValue(scope, name, value) {
  Object.defineProperty(scope, name, { value, enumerable: true, configurable: true });
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** @param {unknown} left @param {unknown} right @returns {boolean} */
export function sameValue(left, right) {
  if (left === right) return true;
  if (left === undefined || left === null || right === undefined || right === null)
    return (left ?? null) === (right ?? null);
  if (Array.isArray(left) && Array.isArray(right))
    return (
      left.length === right.length && left.every((item, index) => sameValue(item, right[index]))
    );
  if (!isObject(left) || !isObject(right)) return false;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && sameValue(left[key], right[key]))
  );
}

/** @param {unknown} value @param {string} use @returns {number} */
function numberFor(value, use) {
  if (typeof value !== "number") throw new Error(`${use} needs a number, not ${describe(value)}.`);
  return value;
}

/** @param {unknown} value */
function describe(value) {
  return value === undefined || typeof value === "function"
    ? `a ${value ? "function" : "missing value"}`
    : JSON.stringify(value).slice(0, 80);
}

/** @param {unknown} value */
function textOf(value) {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  throw new Error(`Text cannot contain ${describe(value)}.`);
}

/** @param {unknown} value @param {string} use @returns {Callable} */
function callable(value, use) {
  if (typeof value !== "function") throw new Error(`${use} is not a function.`);
  return /** @type {Callable} */ (value);
}

/** @param {unknown} value @param {string} use @returns {unknown[]} */
function listFor(value, use) {
  if (!Array.isArray(value)) throw new Error(`${use} needs a list, not ${describe(value)}.`);
  return value;
}

/** @param {unknown[]} list */
function unique(list) {
  const seen = new Set();
  return list.filter((item) => {
    const key = isObject(item) || Array.isArray(item) ? JSON.stringify(item) : item;
    return !seen.has(key) && !!seen.add(key);
  });
}

/** @param {unknown} a @param {unknown} b */
function order(a, b) {
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  return textOf(a).localeCompare(textOf(b));
}

/** @type {Record<string, (list: unknown[], ...args: unknown[]) => unknown>} */
const listMethods = {
  map: (list, each) => list.map((item, index) => callable(each, "map")(item, index)),
  flatMap: (list, each) => list.flatMap((item, index) => callable(each, "flatMap")(item, index)),
  filter: (list, test) => list.filter((item, index) => callable(test, "filter")(item, index)),
  find: (list, test) => list.find((item, index) => callable(test, "find")(item, index)),
  findIndex: (list, test) => list.findIndex((item, i) => callable(test, "findIndex")(item, i)),
  some: (list, test) => list.some((item, index) => callable(test, "some")(item, index)),
  every: (list, test) => list.every((item, index) => callable(test, "every")(item, index)),
  reduce: (list, step, start) => {
    let total = start;
    for (const [index, item] of list.entries())
      total = callable(step, "reduce")(total, item, index);
    return total;
  },
  includes: (list, value) => list.some((item) => sameValue(item, value)),
  indexOf: (list, value) => list.findIndex((item) => sameValue(item, value)),
  slice: (list, start, end) =>
    list.slice(numberFor(start, "slice"), end === undefined ? undefined : numberFor(end, "slice")),
  join: (list, separator) => list.map(textOf).join(textOf(separator)),
  // Sorts by one or more keys. Equal items keep their order.
  sortBy: (list, ...keys) =>
    [...list].sort((a, b) => {
      for (const key of keys) {
        const difference = order(callable(key, "sortBy")(a), callable(key, "sortBy")(b));
        if (difference) return difference;
      }
      return 0;
    }),
  unique: (list) => unique(list),
  without: (list, others) => {
    const omitted = new Set(listFor(others, "without"));
    return list.filter((item) => !omitted.has(item));
  },
  sum: (list) => list.reduce((/** @type {number} */ sum, item) => sum + numberFor(item, "sum"), 0),
};

/** @type {Record<string, (text: string, ...args: unknown[]) => unknown>} */
const textMethods = {
  includes: (text, value) => text.includes(textOf(value)),
  startsWith: (text, value) => text.startsWith(textOf(value)),
  endsWith: (text, value) => text.endsWith(textOf(value)),
  replace: (text, from, to) => text.replaceAll(textOf(from), textOf(to)),
  split: (text, separator) => text.split(textOf(separator)),
  trim: (text) => text.trim(),
  lower: (text) => text.toLowerCase(),
  upper: (text) => text.toUpperCase(),
  slice: (text, start, end) =>
    text.slice(numberFor(start, "slice"), end === undefined ? undefined : numberFor(end, "slice")),
  // A capital for each word of an ID such as `sleight-of-hand`.
  title: (text) =>
    text
      .split(/[.-]/)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" "),
  words: (text) => text.replace(/([a-z])([A-Z])/g, "$1-$2"),
};

/** Functions every formula can call. @type {Readonly<Record<string, Callable>>} */
export const formulaFunctions = {
  min: (...values) => Math.min(...values.map((value) => numberFor(value, "min"))),
  max: (...values) => Math.max(...values.map((value) => numberFor(value, "max"))),
  floor: (value) => Math.floor(numberFor(value, "floor")),
  ceil: (value) => Math.ceil(numberFor(value, "ceil")),
  number: (value) => Number(value),
  /** Larger whole numbers lose precision, so sums with them would be wrong. */
  isInteger: (value) => Number.isSafeInteger(value),
  isNumber: (value) => typeof value === "number" && Number.isFinite(value),
  isText: (value) => typeof value === "string",
  isList: (value) => Array.isArray(value),
  isRecord,
  keys: (value) => (isObject(value) ? Object.keys(value) : []),
  values: (value) => (isObject(value) ? Object.values(value) : []),
  entries: (value) =>
    isObject(value) ? Object.entries(value).map(([key, item]) => ({ key, value: item })) : [],
  // Builds an object from `[key, value]` pairs.
  object: (pairs) => {
    /** @type {Record<string, unknown>} */
    const result = {};
    for (const pair of listFor(pairs, "object")) {
      const [key, value] = listFor(pair, "object");
      result[textOf(key)] = value;
    }
    return result;
  },
  range: (from, to) => {
    const start = numberFor(from, "range");
    const length = Math.max(0, numberFor(to, "range") - start + 1);
    if (length > 1000) throw new Error("A range holds at most 1000 numbers.");
    return Array.from({ length }, (_, index) => start + index);
  },
  // Keeps the current selections that are still offered and adds more up to the count.
  fill: (current, candidates, count) => {
    const offered = new Set(listFor(candidates, "fill"));
    const kept = unique(listFor(current ?? [], "fill")).filter((item) => offered.has(item));
    return unique([...kept, ...offered]).slice(0, Math.max(0, numberFor(count, "fill")));
  },
  fail: (message) => {
    throw new Error(textOf(message));
  },
};

/** @param {unknown} target @param {unknown} key */
function member(target, key) {
  if (target === undefined || target === null) return undefined;
  if (Array.isArray(target)) {
    /** @type {unknown[]} */
    const list = target;
    return key === "length" ? list.length : typeof key === "number" ? list[key] : undefined;
  }
  if (typeof target === "string") return key === "length" ? target.length : undefined;
  if (!isObject(target) || (typeof key !== "string" && typeof key !== "number")) return undefined;
  return Object.hasOwn(target, key) ? target[key] : undefined;
}

/** @type {Record<string, number>} */
const precedence = {
  "??": 1,
  "||": 2,
  "&&": 3,
  "==": 4,
  "!=": 4,
  "<": 5,
  "<=": 5,
  ">": 5,
  ">=": 5,
  in: 5,
  "+": 6,
  "-": 6,
  "*": 7,
  "/": 7,
  "%": 7,
};

/** @type {Record<string, (left: unknown, right: unknown) => unknown>} */
const operators = {
  "==": sameValue,
  "!=": (left, right) => !sameValue(left, right),
  "<": (left, right) => numberFor(left, "<") < numberFor(right, "<"),
  "<=": (left, right) => numberFor(left, "<=") <= numberFor(right, "<="),
  ">": (left, right) => numberFor(left, ">") > numberFor(right, ">"),
  ">=": (left, right) => numberFor(left, ">=") >= numberFor(right, ">="),
  in: (left, right) => listFor(right, "in").some((item) => sameValue(item, left)),
  "+": (left, right) => numberFor(left, "+") + numberFor(right, "+"),
  "-": (left, right) => numberFor(left, "-") - numberFor(right, "-"),
  "*": (left, right) => numberFor(left, "*") * numberFor(right, "*"),
  "/": (left, right) => numberFor(left, "/") / numberFor(right, "/"),
  "%": (left, right) => numberFor(left, "%") % numberFor(right, "%"),
};

/** Parses a formula. `names` lists the values it needs from its surroundings.
 * @param {string} source @returns {Formula} */
export function parseFormula(source) {
  const tokens = tokenize(source);
  let position = 0;
  /** @type {Set<string>} */
  const names = new Set();
  /** @type {string[]} */
  const local = [];

  const peek = (offset = 0) =>
    tokens[Math.min(position + offset, tokens.length - 1)] ?? { type: "end", text: "", at: 0 };
  /** @param {string} text @param {number} [offset] */
  const at = (text, offset) => {
    const token = peek(offset);
    return token.text === text && (token.type === "symbol" || token.type === "name");
  };
  /** @param {string} expected @returns {never} */
  const fail = (expected) => {
    const { text, at: index } = peek();
    throw new Error(
      `Expected ${expected} but found ${text || "the end"} at ${String(index)} in formula: ${source}`,
    );
  };
  /** @param {string} text */
  const accept = (text) => {
    if (!at(text)) return false;
    position += 1;
    return true;
  };
  /** @param {string} text */
  const expect = (text) => {
    if (!accept(text)) fail(text);
  };
  const name = () => {
    const token = peek();
    if (token.type !== "name") fail("a name");
    position += 1;
    return token.text;
  };

  /** @template T @param {readonly string[]} added @param {() => T} parse @returns {T} */
  function withLocals(added, parse) {
    local.push(...added);
    const result = parse();
    local.length -= added.length;
    return result;
  }

  /** The parameters of a function that starts here. */
  function parameters() {
    if (peek().type === "name" && at("=>", 1)) {
      const parameter = name();
      position += 1;
      return [parameter];
    }
    if (!at("(")) return undefined;
    let ahead = 1;
    while (peek(ahead).type === "name" || at(",", ahead)) ahead += 1;
    if (!at(")", ahead) || !at("=>", ahead + 1)) return undefined;
    position += 1;
    /** @type {string[]} */
    const found = [];
    while (!accept(")")) {
      found.push(name());
      if (!at(")")) expect(",");
    }
    expect("=>");
    return found;
  }

  /** @returns {Run} */
  function expression() {
    if (accept("let")) {
      const variable = name();
      expect("=");
      const value = expression();
      expect(";");
      const body = withLocals([variable], expression);
      return (scope) => {
        const inner = childScope(scope);
        nameValue(inner, variable, value(scope));
        return body(inner);
      };
    }
    const added = parameters();
    if (added) {
      const body = withLocals(added, expression);
      return (scope) =>
        /** @type {Callable} */
        (...args) => {
          const inner = childScope(scope);
          for (const [index, parameter] of added.entries())
            nameValue(inner, parameter, args[index]);
          return body(inner);
        };
    }
    const test = binary(0);
    if (!accept("?")) return test;
    const then = expression();
    expect(":");
    const otherwise = expression();
    return (scope) => (test(scope) ? then(scope) : otherwise(scope));
  }

  /** @param {number} minimum @returns {Run} */
  function binary(minimum) {
    let left = unary();
    for (;;) {
      const token = peek();
      const operator = token.type === "symbol" || token.text === "in" ? token.text : "";
      const rank = precedence[operator] ?? 0;
      if (rank <= minimum) return left;
      position += 1;
      left = combine(operator, left, binary(rank));
    }
  }

  /** @returns {Run} */
  function unary() {
    if (accept("!")) {
      const value = unary();
      return (scope) => !value(scope);
    }
    if (accept("-")) {
      const value = unary();
      return (scope) => -numberFor(value(scope), "-");
    }
    return postfix(primary());
  }

  /** @param {Run} start @returns {Run} */
  function postfix(start) {
    let target = start;
    for (;;) {
      const value = target;
      if (accept(".")) {
        const key = name();
        if (at("(")) {
          const args = listed("(", ")");
          target = (scope) => callMethod(value(scope), key, args(scope));
        } else target = (scope) => member(value(scope), key);
      } else if (accept("[")) {
        const key = expression();
        expect("]");
        target = (scope) => member(value(scope), key(scope));
      } else if (at("(")) {
        const args = listed("(", ")");
        target = (scope) => callable(value(scope), "The called value")(...args(scope));
      } else return target;
    }
  }

  /** Items between brackets. `...` spreads a list. @param {string} open @param {string} close
   * @returns {(scope: Scope) => unknown[]} */
  function listed(open, close) {
    expect(open);
    /** @type {{ spread: boolean, value: Run }[]} */
    const items = [];
    while (!accept(close)) {
      items.push({ spread: accept("..."), value: expression() });
      if (!at(close)) expect(",");
    }
    if (items.every(({ spread }) => !spread))
      return (scope) => items.map(({ value }) => value(scope));
    return (scope) =>
      items.flatMap(({ spread, value }) =>
        spread ? listFor(value(scope) ?? [], "...") : [value(scope)],
      );
  }

  /** @returns {Run} */
  function objectLiteral() {
    expect("{");
    /** @type {((scope: Scope) => [string, unknown][])[]} */
    const parts = [];
    while (!accept("}")) {
      if (accept("...")) {
        const value = expression();
        parts.push((scope) => {
          const added = value(scope);
          return isObject(added) ? Object.entries(added) : [];
        });
      } else if (accept("[")) {
        const key = expression();
        expect("]");
        expect(":");
        const value = expression();
        parts.push((scope) => [[textOf(key(scope)), value(scope)]]);
      } else {
        const token = peek();
        if (token.type !== "name" && token.type !== "string") fail("a property name");
        position += 1;
        const value = accept(":") ? expression() : reference(token.text);
        parts.push((scope) => [[token.text, value(scope)]]);
      }
      if (!at("}")) expect(",");
    }
    return (scope) => {
      /** @type {Map<string, unknown>} */
      const entries = new Map();
      for (const part of parts) for (const [key, value] of part(scope)) entries.set(key, value);
      return Object.fromEntries([...entries].filter(([, value]) => value !== undefined));
    };
  }

  /** @param {string} id @returns {Run} */
  function reference(id) {
    if (!local.includes(id)) names.add(id);
    return (scope) => {
      if (!(id in scope)) throw new Error(`Unknown name ${id}.`);
      return scope[id];
    };
  }

  /** @returns {Run} */
  function primary() {
    const token = peek();
    if (at("[")) return listed("[", "]");
    if (at("{")) return objectLiteral();
    if (accept("(")) {
      const value = expression();
      expect(")");
      return value;
    }
    position += 1;
    switch (token.type) {
      case "number": {
        const value = Number(token.text);
        return () => value;
      }
      case "string":
        return () => token.text;
      case "template":
        return template(token.text);
      case "name":
        if (token.text === "true") return () => true;
        if (token.text === "false") return () => false;
        if (token.text === "null") return () => undefined;
        return reference(token.text);
      default:
        position -= 1;
        return fail("a value");
    }
  }

  /** @param {string} text @returns {Run} */
  function template(text) {
    /** @type {Run[]} */
    const parts = [];
    let rest = text;
    for (;;) {
      const start = rest.indexOf("${");
      const literal = start < 0 ? rest : rest.slice(0, start);
      if (literal) parts.push(() => literal);
      if (start < 0) break;
      const code = templateCode(rest.slice(start + 2));
      const inner = parseFormula(code);
      for (const id of inner.names) if (!local.includes(id)) names.add(id);
      parts.push((scope) => textOf(inner.run(scope)));
      rest = rest.slice(start + 3 + code.length);
    }
    return (scope) => parts.map((part) => part(scope)).join("");
  }

  const run = expression();
  if (peek().type !== "end") fail("the end");
  return { run, names };
}

/** The formula up to the brace that closes it. @param {string} source */
function templateCode(source) {
  let depth = 0;
  for (let at = 0; at < source.length; at += 1) {
    if (source[at] === "`") at += templateText(source.slice(at)).length + 1;
    else if (source[at] === "{") depth += 1;
    else if (source[at] === "}") {
      if (depth === 0) return source.slice(0, at);
      depth -= 1;
    }
  }
  throw new Error(`Unclosed value in template: ${source}`);
}

/** @param {string} operator @param {Run} left @param {Run} right @returns {Run} */
function combine(operator, left, right) {
  if (operator === "&&") return (scope) => left(scope) && right(scope);
  if (operator === "||")
    return (scope) => {
      const value = left(scope);
      if (value) return value;
      return right(scope);
    };
  if (operator === "??") return (scope) => left(scope) ?? right(scope);
  const apply = operators[operator];
  if (!apply) throw new Error(`Unknown operator ${operator}.`);
  return (scope) => apply(left(scope), right(scope));
}

/** @param {unknown} target @param {string} name @param {unknown[]} args */
function callMethod(target, name, args) {
  if (Array.isArray(target) && Object.hasOwn(listMethods, name))
    return listMethods[name]?.(target, ...args);
  if (typeof target === "string" && Object.hasOwn(textMethods, name))
    return textMethods[name]?.(target, ...args);
  // Functions that the host groups under a name.
  if (isObject(target) && Object.hasOwn(target, name) && typeof target[name] === "function")
    return callable(target[name], name)(...args);
  throw new Error(`Cannot use ${name} on ${describe(target)}.`);
}
