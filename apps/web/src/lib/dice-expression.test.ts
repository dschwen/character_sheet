import { describe, expect, it } from "vitest";
import { parseDiceExpressions, resolveDiceExpression, rollDiceExpression } from "./dice-expression";

describe("campaign dice expressions", () => {
  it("parses omitted counts, mixed dice, modifiers, and separate results", () => {
    const rolls = parseDiceExpressions("d6, 2D12, 4d4 + 6, 2d20 + 2d8, 2d20, 3d8+2");
    expect(rolls.map(({ label }) => label)).toEqual([
      "d6",
      "2d12",
      "4d4+6",
      "2d20+2d8",
      "2d20",
      "3d8+2",
    ]);
    expect(rolls[0]?.groups).toEqual([{ diceCount: 1, diceSize: 6, sign: 1 }]);
    expect(rolls[2]?.modifier).toBe(6);
    expect(rolls[3]?.groups).toEqual([
      { diceCount: 2, diceSize: 20, sign: 1 },
      { diceCount: 2, diceSize: 8, sign: 1 },
    ]);
  });

  it("sums groups and modifiers while retaining every individual die in the details", () => {
    const [roll] = parseDiceExpressions("2d20+2d8-2");
    if (!roll) throw new Error("Missing test roll.");
    expect(
      resolveDiceExpression(roll, [
        [6, 9],
        [2, 8],
      ]),
    ).toEqual({
      label: "2d20+2d8-2",
      total: 23,
      expression: "15 + 10 − 2 = 23",
      detail: "2d20 rolled: 6, 9 · 2d8 rolled: 2, 8",
      dice: [
        { size: 20, values: [6, 9] },
        { size: 8, values: [2, 8] },
      ],
    });
  });

  it("uses the same totals and detail for software rolls, including d100", () => {
    const [roll] = parseDiceExpressions("d100-d6+2");
    if (!roll) throw new Error("Missing test roll.");
    expect(rollDiceExpression(roll, () => 0.5)).toMatchObject({
      total: 49,
      expression: "51 − 4 + 2 = 49",
      detail: "1d100 rolled: 51 · 1d6 rolled: 4",
    });
  });

  it.each(["2d20,", "2d6++1", "1 2d6", "4", "0d20", "6d8+7d4", "d7", "d20+9007199254740991"])(
    "rejects invalid notation or counts in %s",
    (input) => {
      expect(() => parseDiceExpressions(input)).toThrow();
    },
  );
});
