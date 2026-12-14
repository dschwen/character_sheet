import { describe, expect, it, vi } from "vitest";
import type { DiceRoller } from "@dnd/webgl-dice";

import {
  defaultDiceStyle,
  rollD20Fullscreen,
  rollDiceFullscreen,
  type PhysicalDiceThrow,
} from "./fullscreen-dice";

const throwAndWait = vi.hoisted(() => vi.fn<DiceRoller["throwAndWait"]>());

vi.mock("@dnd/webgl-dice", () => ({
  DiceRoller: class {
    clear = vi.fn();
    throwAndWait = throwAndWait;
  },
}));

function physicalThrows(...results: readonly number[][]): PhysicalDiceThrow {
  let index = 0;
  return vi.fn(() => {
    const result = results[index];
    index += 1;
    if (result === undefined) throw new Error("Unexpected physical throw.");
    return Promise.resolve(result);
  });
}

describe("fullscreen physical dice result mapping", () => {
  it("does not leave a delayed unhandled rejection when renderer initialization fails", async () => {
    vi.useFakeTimers();
    try {
      // This suite runs in Node, where no fullscreen renderer can initialize.
      await expect(
        rollDiceFullscreen({ label: "Unavailable renderer", diceCount: 1, diceSize: 6 }),
      ).rejects.toThrow("only available in a browser");
      await vi.runAllTimersAsync();
      const result = await rollDiceFullscreen(
        { label: "Subsequent roll", diceCount: 1, diceSize: 6 },
        physicalThrows([4]),
      );
      expect(result.total).toBe(4);
    } finally {
      vi.useRealTimers();
    }
  });
  it("keeps the higher physical d20 for Advantage", async () => {
    const result = await rollD20Fullscreen(
      { label: "Attack", modifier: 5, mode: "advantage" },
      physicalThrows([7, 16]),
    );

    expect(result).toMatchObject({ dice: [7, 16], kept: 16, total: 21 });
  });

  it("physically rerolls eligible d20 results before choosing the kept die", async () => {
    const throwDice = physicalThrows([1, 12], [18]);
    const result = await rollD20Fullscreen(
      {
        label: "Halfling save",
        modifier: 2,
        mode: "disadvantage",
        rerollValues: [1],
        rerollSource: "Luck",
      },
      throwDice,
    );

    expect(throwDice).toHaveBeenNthCalledWith(1, 20, 2);
    expect(throwDice).toHaveBeenNthCalledWith(2, 20, 1);
    expect(result).toMatchObject({
      dice: [18, 12],
      kept: 12,
      total: 14,
      rerolls: [{ dieIndex: 0, original: 1, replacement: 18 }],
    });
  });

  it("uses every settled damage die and applies the modifier", async () => {
    const result = await rollDiceFullscreen(
      { label: "Greatsword damage", diceCount: 2, diceSize: 6, modifier: 4 },
      physicalThrows([3, 6]),
    );

    expect(result).toMatchObject({ dice: [3, 6], modifier: 4, total: 13 });
  });

  it("includes physically rolled bonus dice in a d20 result", async () => {
    const throwDice = physicalThrows([13], [3]);
    const result = await rollD20Fullscreen(
      {
        label: "Blessed attack",
        modifier: 5,
        mode: "normal",
        bonusDice: [{ diceCount: 1, diceSize: 4, source: "Blessed" }],
      },
      throwDice,
    );

    expect(throwDice).toHaveBeenNthCalledWith(1, 20, 1);
    expect(throwDice).toHaveBeenNthCalledWith(2, 4, 1);
    expect(result).toMatchObject({
      kept: 13,
      bonusDiceRolls: [{ source: "Blessed", dice: [3] }],
      total: 21,
    });
  });

  it("paints custom text on the 1 and 20 of a d20 and still reads numbers", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", {});
    throwAndWait.mockReset().mockResolvedValueOnce(["20", "4"]);
    try {
      const result = await rollD20Fullscreen(
        {
          label: "Custom faces",
          mode: "normal",
          modifier: 0,
          bonusDice: [{ diceSize: 4, diceCount: 1, source: "Bless" }],
        },
        undefined,
        { ...defaultDiceStyle, lowFace: "FAIL", highFace: "CRIT" },
      );
      expect(result).toMatchObject({ kept: 20, total: 24 });
      expect(throwAndWait.mock.calls[0]?.[0].map(({ faceText }) => faceText)).toEqual([
        { "1": "FAIL", "20": "CRIT" },
        undefined,
      ]);
    } finally {
      await vi.runAllTimersAsync();
      throwAndWait.mockReset();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("throws labeled d10 pairs and reads each pair as one percentile result", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", {});
    throwAndWait
      .mockResolvedValueOnce(["00", "0", "00", "7", "90", "9", "20", "0"])
      .mockResolvedValueOnce(["16", "50", "2", "3"]);
    try {
      const pool = await rollDiceFullscreen(
        { label: "Percentile pool", diceCount: 4, diceSize: 100 },
        undefined,
        { ...defaultDiceStyle, color: "#ffffcc" },
      );
      expect(pool).toMatchObject({ dice: [100, 7, 99, 20], total: 226 });
      const specs = throwAndWait.mock.calls[0]?.[0];
      const tens = ["00", "10", "20", "30", "40", "50", "60", "70", "80", "90"];
      const ones = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];
      expect(specs?.map(({ labels }) => labels)).toEqual([
        tens,
        ones,
        tens,
        ones,
        tens,
        ones,
        tens,
        ones,
      ]);
      expect(specs?.every(({ type, labelColor }) => type === "d10" && labelColor === "#111")).toBe(
        true,
      );

      const mixed = await rollD20Fullscreen({
        label: "Mixed dice",
        mode: "normal",
        modifier: 0,
        bonusDice: [
          { diceSize: 100, diceCount: 1, source: "Percentile" },
          { diceSize: 4, diceCount: 1, source: "Other" },
        ],
      });
      expect(throwAndWait.mock.calls[1]?.[0].map(({ type }) => type)).toEqual([
        "d20",
        "d10",
        "d10",
        "d4",
      ]);
      expect(mixed).toMatchObject({
        kept: 16,
        bonusDiceRolls: [{ dice: [52] }, { dice: [3] }],
        total: 71,
      });
    } finally {
      await vi.runAllTimersAsync();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});
