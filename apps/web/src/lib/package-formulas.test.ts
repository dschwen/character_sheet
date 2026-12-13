import { describe, expect, it } from "vitest";
import {
  childScope,
  formulaFunctions,
  parseFormula,
} from "../../../../packages/system-workflows/formula.mjs";
import { loadProgram } from "../../../../packages/system-workflows/program.mjs";

function evaluate(source: string, values: Record<string, unknown> = {}) {
  return parseFormula(source).run(Object.assign(childScope(null), formulaFunctions, values));
}

describe("package formulas", () => {
  it.each<[string, unknown]>([
    ["1 + 2 * 3 - 4 / 2", 5],
    ["(1 + 2) * 3 % 4", 1],
    ["10 - 3 - 2", 5],
    ["!false && 2 > 1 || missing.value", true],
    ["missing.value.deeper ?? 'none'", "none"],
    ["rows.find(row => row.level == 2).name", "two"],
    ["let first = rows[0]; let name = first.name; `${name}: ${first.level + 1}`", "one: 2"],
    ["`${rows.map(row => `<${row.name}>`).join(`, `)}`", "<one>, <two>"],
    ["{...rows[0], level: null, ['a' ]: 1}", { name: "one", a: 1 }],
    ["[...rows.map(({}) => 1)]", "error"],
    ["rows.reduce((total, row) => total + row.level, 0)", 3],
    ["fill(['b', 'x', 'b'], ['a', 'b', 'c'], 2)", ["b", "a"]],
    ["[3, 1, 2].sortBy(n => n == 2, n => n)", [1, 3, 2]],
    ["[[1], [1], [2]].unique()", [[1], [2]]],
    ["[7, 7.5, '7', 9007199254740992].map(n => isInteger(n))", [true, false, false, false]],
    ["'a' in ['a', 'b'] ? 'yes' : 'no'", "yes"],
    ["{a: 1, b: [2]} == {b: [2], a: 1}", true],
    ["'sleight-of-hand'.title()", "Sleight Of Hand"],
    ["object(entries({a: 1}).map(entry => [entry.key + '', 2]))", "error"],
  ])("evaluates %s", (source, expected) => {
    const values = {
      missing: undefined,
      rows: [
        { level: 1, name: "one" },
        { level: 2, name: "two" },
      ],
    };
    if (expected === "error") expect(() => evaluate(source, values)).toThrow();
    else expect(evaluate(source, values)).toEqual(expected);
  });

  it("cannot reach the host through a value", () => {
    for (const source of [
      "rows.constructor",
      "'text'.constructor",
      "{}.__proto__",
      "{}['constructor']",
      "(x => x).constructor",
    ])
      expect(evaluate(source, { rows: [] }), source).toBeUndefined();
    expect(() => evaluate("rows.push(1)", { rows: [] })).toThrow("Cannot use push");
    expect(() => evaluate("globalThis")).toThrow("Unknown name");
  });

  it("reports arithmetic on a missing value", () => {
    expect(() => evaluate("draft.leve + 1", { draft: { level: 1 } })).toThrow("needs a number");
  });
});

describe("package definitions", () => {
  const source = {
    inputs: ["draft"],
    functions: { row: (level: unknown) => ({ level, bonus: Number(level) * 2 }) },
    definitions: {
      levels: "=range(1, 3)",
      "bonus(level)": "=row(level).bonus",
      current: "=bonus(draft.level)",
      card: {
        title: "=`Level ${draft.level}`",
        note: "=draft.note",
        rows: [
          "First",
          {
            $each: "=levels",
            $as: "level",
            $let: { total: "=bonus(level)" },
            $when: "=level != draft.level",
            label: "=`${level}: ${total}`",
          },
          { $each: "=levels", $value: "=item" },
        ],
      },
    },
  };

  it("fills templates from formulas", () => {
    const program = loadProgram(source);
    const card = program.template("=card", "card");
    expect(card(program.bind({ draft: { level: 2 } }))).toEqual({
      title: "Level 2",
      rows: ["First", { label: "1: 2" }, { label: "3: 6" }, 1, 2, 3],
    });
    expect(program.template("=current", "x")(program.bind({ draft: { level: 5 } }))).toBe(10);
  });

  it("works out shared definitions once", () => {
    let calls = 0;
    const program = loadProgram({
      inputs: ["draft"],
      functions: { count: () => (calls += 1) },
      definitions: { fixed: "=count()", varying: "=fixed + draft.level" },
    });
    const varying = program.template("=varying", "varying");
    expect(varying(program.bind({ draft: { level: 1 } }))).toBe(2);
    expect(varying(program.bind({ draft: { level: 2 } }))).toBe(3);
  });

  it("rejects misspelled names and circular definitions", () => {
    expect(() => loadProgram({ ...source, definitions: { wrong: "=drafts.level" } })).toThrow(
      "wrong uses the unknown name drafts",
    );
    const program = loadProgram({ inputs: [], definitions: { a: "=b", b: "=a" } });
    expect(() => program.template("=a", "a")(program.bind({}))).toThrow("defined by itself");
  });
});
