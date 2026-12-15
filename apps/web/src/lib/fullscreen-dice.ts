import type { DiceRoller, DieSpec, DieType, ThrowOptions } from "@dnd/webgl-dice";
import { resolveDicePoolChoices, validatePoolChoiceCount } from "./dice-pool-choice";

import {
  resolveD20Roll,
  resolveDicePoolRoll,
  type D20RollRequest,
  type D20RollResult,
  type DicePoolRollRequest,
  type DicePoolRollResult,
} from "./dice-roll";

export type PhysicalDiceThrow = (diceSize: number, diceCount: number) => Promise<readonly number[]>;

const supportedDiceSizes = new Set([4, 6, 8, 10, 12, 20]);
const percentileTens = Array.from({ length: 10 }, (_, digit) =>
  String(digit * 10).padStart(2, "0"),
);
const percentileOnes = Array.from({ length: 10 }, (_, digit) => String(digit));
const origins = ["bottom-left", "bottom-right", "left", "right"] as const;
let rollerPromise: Promise<DiceRoller> | undefined;
let rollQueue: Promise<void> = Promise.resolve();
let clearTimer: ReturnType<typeof setTimeout> | undefined;
let throwIndex = 0;

function dieType(diceSize: number): DieType {
  if (!supportedDiceSizes.has(diceSize)) {
    throw new RangeError(`The fullscreen roller does not support d${String(diceSize)} dice.`);
  }
  return `d${String(diceSize)}` as DieType;
}

async function fullscreenRoller(): Promise<DiceRoller> {
  if (typeof window === "undefined") {
    throw new Error("The fullscreen dice roller is only available in a browser.");
  }
  rollerPromise ??= import("@dnd/webgl-dice").then(
    ({ DiceRoller: WebGlDiceRoller }) =>
      new WebGlDiceRoller({
        fullscreen: true,
        transparent: true,
        pointerEvents: false,
        zIndex: 9999,
        viewportWorldHeight: 12,
      }),
  );
  return rollerPromise;
}

export interface DiceStyle {
  color: string;
  /** The text on the face of a d20 for 1 and for 20. The result of the roll stays a number. */
  lowFace: string;
  highFace: string;
}

export const defaultDiceStyle: DiceStyle = { color: "#214f42", lowFace: "1", highFace: "20" };

export function diceLabelColor(color: string): string {
  const rgb = Number.parseInt(color.slice(1), 16);
  const luminance = [16, 8, 0].reduce((sum, shift, index) => {
    const srgb = ((rgb >> shift) & 255) / 255;
    const linear = srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    return sum + linear * ([0.2126, 0.7152, 0.0722][index] ?? 0);
  }, 0);
  return luminance > 0.179 ? "#111" : "#fffefa";
}

function dieSpecs(diceSize: number, diceCount: number, style: DiceStyle): DieSpec[] {
  if (!Number.isInteger(diceCount) || diceCount < 1) {
    throw new RangeError("A physical roll requires at least one die.");
  }
  const percentile = diceSize === 100;
  const type = dieType(percentile ? 10 : diceSize);
  const physicalCount = percentile ? diceCount * 2 : diceCount;
  const radius = physicalCount > 6 ? 0.55 : physicalCount > 3 ? 0.68 : type === "d20" ? 0.82 : 0.88;
  const spec: DieSpec = {
    type,
    radius,
    color: Number.parseInt(style.color.slice(1), 16),
    labelColor: diceLabelColor(style.color),
    ...(type === "d20" ? { faceText: { "1": style.lowFace, "20": style.highFace } } : {}),
    emboss: "recessed",
    embossStrength: 0.22,
  };
  return Array.from({ length: physicalCount }, (_, index) =>
    percentile ? { ...spec, labels: index % 2 === 0 ? percentileTens : percentileOnes } : spec,
  );
}

async function throwPhysicalDice(
  diceSize: number,
  diceCount: number,
  style: DiceStyle,
): Promise<readonly number[]> {
  const results = await throwPhysicalDiceGroups([{ diceSize, diceCount }], style);
  return results[0] ?? [];
}

async function throwPhysicalDiceGroups(
  groups: readonly { diceSize: number; diceCount: number }[],
  style: DiceStyle,
): Promise<readonly (readonly number[])[]> {
  const roller = await fullscreenRoller();
  if (clearTimer !== undefined) clearTimeout(clearTimer);
  roller.clear();
  const from = origins[throwIndex % origins.length] ?? "bottom-left";
  throwIndex += 1;
  const toward: ThrowOptions["toward"] = from.includes("left") ? "top-right" : "top-left";
  const groupSpecs = groups.map(({ diceSize, diceCount }) => ({
    diceSize,
    specs: dieSpecs(diceSize, diceCount, style),
  }));
  const specs = groupSpecs.flatMap((group) => group.specs);
  const labels = await roller.throwAndWait(specs, {
    from,
    toward,
    velocity: 10,
    lift: 5,
    spin: 22,
    spread: 0.75,
    timeout: 7000,
  });
  if (labels.length !== specs.length)
    throw new Error("The physical roll returned incomplete dice.");
  const values = labels.map((label) => {
    const value = Number(label);
    if (!Number.isInteger(value)) throw new Error(`The physical die returned ${label}.`);
    return value;
  });
  let offset = 0;
  return groupSpecs.map(({ diceSize, specs }) => {
    const result = values.slice(offset, offset + specs.length);
    offset += specs.length;
    if (diceSize !== 100) return result;
    const percentiles: number[] = [];
    for (let index = 0; index < result.length; index += 2) {
      const tens = result[index];
      const ones = result[index + 1];
      if (
        tens === undefined ||
        tens < 0 ||
        tens > 90 ||
        tens % 10 !== 0 ||
        ones === undefined ||
        ones < 0 ||
        ones > 9
      ) {
        throw new Error("The physical roll returned an invalid percentile pair.");
      }
      percentiles.push(tens + ones || 100);
    }
    return percentiles;
  });
}

/** Throws dice that land on given values: the rolls of other players, in their style. */
export function replayDiceFullscreen(
  groups: readonly { size: number; values: readonly number[] }[],
  style: DiceStyle,
): Promise<void> {
  return enqueueRoll(async () => {
    const roller = await fullscreenRoller();
    if (clearTimer !== undefined) clearTimeout(clearTimer);
    roller.clear();
    const from = origins[throwIndex % origins.length] ?? "bottom-left";
    throwIndex += 1;
    const specs = groups.flatMap(({ size, values }) => dieSpecs(size, values.length, style));
    const results = groups.flatMap(({ size, values }) =>
      size === 100
        ? values.flatMap((value) => [
            String(Math.floor((value % 100) / 10) * 10).padStart(2, "0"),
            String(value % 10),
          ])
        : values.map(String),
    );
    await roller.throwAndWait(specs, {
      from,
      toward: from.includes("left") ? "top-right" : "top-left",
      velocity: 10,
      lift: 5,
      spin: 22,
      spread: 0.75,
      timeout: 7000,
      results,
    });
  });
}

function scheduleClear(): void {
  clearTimer = setTimeout(() => {
    void fullscreenRoller().then(
      (roller) => {
        roller.clear();
      },
      () => {
        // Initialization failed; there is no fullscreen canvas to clear.
      },
    );
  }, 1800);
}

function enqueueRoll<T>(roll: () => Promise<T>): Promise<T> {
  const result = rollQueue.then(roll, roll);
  rollQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result.finally(scheduleClear);
}

async function resolvePhysicalD20(
  request: D20RollRequest,
  throwDice: PhysicalDiceThrow,
): Promise<D20RollResult> {
  const diceCount = request.mode === "normal" ? 1 : 2;
  const initialDice = await throwDice(20, diceCount);
  const rerollValues = new Set(request.rerollValues ?? []);
  const replacementCount = initialDice.filter((value) => rerollValues.has(value)).length;
  const replacements = replacementCount === 0 ? [] : await throwDice(20, replacementCount);
  const bonusDiceResults = [];
  for (const bonus of request.bonusDice ?? []) {
    bonusDiceResults.push(await throwDice(bonus.diceSize, bonus.diceCount));
  }
  return resolveD20Roll(request, initialDice, replacements, bonusDiceResults);
}

async function resolveFullscreenD20(
  request: D20RollRequest,
  style: DiceStyle,
): Promise<D20RollResult> {
  const groups = [
    { diceSize: 20, diceCount: request.mode === "normal" ? 1 : 2 },
    ...(request.bonusDice ?? []).map(({ diceSize, diceCount }) => ({ diceSize, diceCount })),
  ];
  const [initialDice = [], ...bonusDiceResults] = await throwPhysicalDiceGroups(groups, style);
  const rerollValues = new Set(request.rerollValues ?? []);
  const replacementCount = initialDice.filter((value) => rerollValues.has(value)).length;
  const replacements =
    replacementCount === 0 ? [] : await throwPhysicalDice(20, replacementCount, style);
  return resolveD20Roll(request, initialDice, replacements, bonusDiceResults);
}

export function rollD20Fullscreen(
  request: D20RollRequest,
  throwDice?: PhysicalDiceThrow,
  style = defaultDiceStyle,
): Promise<D20RollResult> {
  return throwDice === undefined
    ? enqueueRoll(() => resolveFullscreenD20(request, style))
    : resolvePhysicalD20(request, throwDice);
}

async function resolvePhysicalDicePool(
  request: DicePoolRollRequest,
  throwDice: PhysicalDiceThrow,
): Promise<DicePoolRollResult> {
  return resolveDicePoolRoll(request, await throwDice(request.diceSize, request.diceCount));
}

export function rollDiceFullscreen(
  request: DicePoolRollRequest,
  throwDice?: PhysicalDiceThrow,
  style = defaultDiceStyle,
): Promise<DicePoolRollResult> {
  return throwDice === undefined
    ? enqueueRoll(() =>
        resolvePhysicalDicePool(request, (size, count) => throwPhysicalDice(size, count, style)),
      )
    : resolvePhysicalDicePool(request, throwDice);
}

export function rollDiceGroupsFullscreen(
  groups: readonly Pick<DicePoolRollRequest, "diceSize" | "diceCount">[],
  style = defaultDiceStyle,
) {
  return enqueueRoll(() => throwPhysicalDiceGroups(groups, style));
}

export function rollDiceChoicesFullscreen(
  request: DicePoolRollRequest,
  count: number,
  throwDice?: PhysicalDiceThrow,
  style = defaultDiceStyle,
): Promise<DicePoolRollResult[]> {
  validatePoolChoiceCount(count);
  const roll = async () =>
    resolveDicePoolChoices(
      request,
      count,
      await (throwDice
        ? throwDice(request.diceSize, request.diceCount * count)
        : throwPhysicalDice(request.diceSize, request.diceCount * count, style)),
    );
  return throwDice === undefined ? enqueueRoll(roll) : roll();
}
