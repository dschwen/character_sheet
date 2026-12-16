/**
 * The result of a check's dice: the kept die, the total and a natural critical.
 * @param {{ request: { diceCount: number, diceSize: number }, modifier: number,
 *   keep: "highest" | "lowest", critical?: { success: number, failure: number } | undefined }} roll
 * @param {readonly number[]} dice
 */
export function resolveCheckRoll({ request, modifier, keep, critical }, dice) {
  if (
    dice.length !== request.diceCount ||
    dice.some((value) => !Number.isInteger(value) || value < 1 || value > request.diceSize)
  )
    throw new Error("Dice do not match the requested roll.");
  const kept = keep === "lowest" ? Math.min(...dice) : Math.max(...dice);
  return {
    kept,
    total: kept + modifier,
    critical:
      kept === critical?.success ? "success" : kept === critical?.failure ? "failure" : undefined,
  };
}
