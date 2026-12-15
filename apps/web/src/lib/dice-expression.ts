import {
  dicePoolRollDetail,
  resolveDicePoolRoll,
  rollDice,
  type DicePoolRollRequest,
  type RandomSource,
  type RolledDice,
} from "./dice-roll";

export const campaignDieSizes = [4, 6, 8, 10, 12, 20, 100] as const;
const campaignDieSizeSet = new Set<number>(campaignDieSizes);
const maxDicePerRoll = 12;

interface DiceTerm extends Pick<DicePoolRollRequest, "diceSize" | "diceCount"> {
  sign: 1 | -1;
}

interface DiceExpression {
  label: string;
  groups: DiceTerm[];
  modifier: number;
}

export interface DiceExpressionResult {
  label: string;
  expression: string;
  detail: string;
  total: number;
  dice?: readonly RolledDice[];
}

function parseExpression(input: string): DiceExpression {
  const text = input.trim();
  const token = /([+-]?)\s*(?:(\d*)\s*d\s*(\d+)|(\d+))\s*/iy;
  const groups: DiceTerm[] = [];
  let dice = 0;
  let maximumDiceTotal = 0;
  let modifier = 0;
  while (token.lastIndex < text.length) {
    const start = token.lastIndex;
    const match = token.exec(text);
    if (!match || (start > 0 && !match[1])) {
      throw new Error("Enter dice expressions like d6, 4d4+6 or 2d20+2d8.");
    }
    const [, signText, countText, sizeText, numberText] = match;
    const sign = signText === "-" ? -1 : 1;
    if (sizeText === undefined) {
      modifier += sign * Number(numberText);
      if (!Number.isSafeInteger(modifier)) throw new Error("The roll modifier is too large.");
      continue;
    }
    const diceSize = Number(sizeText);
    if (!campaignDieSizeSet.has(diceSize)) {
      throw new Error("Choose d4, d6, d8, d10, d12, d20 or d100.");
    }
    const diceCount = countText ? Number(countText) : 1;
    dice += diceCount;
    if (diceCount < 1 || dice > maxDicePerRoll) {
      throw new Error(`Use 1–${String(maxDicePerRoll)} dice per result.`);
    }
    maximumDiceTotal += diceSize * diceCount;
    groups.push({ diceSize, diceCount, sign });
  }
  if (groups.length === 0) throw new Error("Each result needs at least one die, such as d6.");
  if (!Number.isSafeInteger(maximumDiceTotal + Math.abs(modifier))) {
    throw new Error("The roll modifier is too large.");
  }
  const label = text.replace(/\s+/g, "").toLowerCase();
  if (label.length > 240) throw new Error("Keep each roll expression to 240 characters or fewer.");
  return { label, groups, modifier };
}

export function parseDiceExpressions(input: string): DiceExpression[] {
  return input.split(",").map(parseExpression);
}

export function resolveDiceExpression(
  { label, groups, modifier }: DiceExpression,
  dice: readonly (readonly number[])[],
): DiceExpressionResult {
  if (groups.length !== dice.length) throw new Error("The roll returned incomplete dice.");
  const pools = groups.map(({ diceSize, diceCount, sign }, index) => ({
    ...resolveDicePoolRoll({ label, diceSize, diceCount }, dice[index] ?? []),
    sign,
  }));
  const subtotals = pools.map((pool) => pool.total * pool.sign);
  if (modifier !== 0) subtotals.push(modifier);
  const total = subtotals.reduce((sum, value) => sum + value, 0);
  const arithmetic = subtotals
    .map((value, index) =>
      index === 0 ? String(value) : ` ${value < 0 ? "−" : "+"} ${String(Math.abs(value))}`,
    )
    .join("");
  return {
    label,
    total,
    expression: `${arithmetic} = ${String(total)}`,
    detail: pools.map(dicePoolRollDetail).join(" · "),
    dice: groups.map(({ diceSize }, index) => ({ size: diceSize, values: dice[index] ?? [] })),
  };
}

export function rollDiceExpression(roll: DiceExpression, random?: RandomSource) {
  const dice = roll.groups.map(
    ({ diceSize, diceCount }) => rollDice({ label: roll.label, diceSize, diceCount }, random).dice,
  );
  return resolveDiceExpression(roll, dice);
}
