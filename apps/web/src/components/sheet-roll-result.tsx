"use client";

import { rollDetail, rollExpression, type DiceRollResult } from "../lib/dice-roll";
import type { DiceExpressionResult } from "../lib/dice-expression";
import { diceLabelColor } from "../lib/fullscreen-dice";
import { titleCase } from "../lib/presentation";

export function SheetRollResult({
  result,
  color,
  dismiss,
}: {
  result: DiceRollResult | DiceExpressionResult;
  color?: string;
  dismiss: () => void;
}) {
  const rolledD20 = "kind" in result && result.kind === "d20" ? result : undefined;
  const die = rolledD20?.kept ?? result.total;
  const tone = !rolledD20
    ? " pool"
    : die >= (rolledD20.criticalThreshold ?? 20)
      ? " critical"
      : die === 1
        ? " fumble"
        : "";
  return (
    <div className="dice-result" role="status" aria-live="polite">
      <div
        className={`dice-face${tone}`}
        style={color ? { backgroundColor: color, color: diceLabelColor(color) } : undefined}
        aria-label={`${rolledD20 ? "Kept die" : "Dice total"} ${String(die)}`}
      >
        {die}
      </div>
      <div>
        <span>
          {result.label}
          {rolledD20 ? ` · ${titleCase(rolledD20.mode)}` : ""}
        </span>
        <strong>{"kind" in result ? rollExpression(result) : result.expression}</strong>
        <small>{"kind" in result ? rollDetail(result) : result.detail}</small>
      </div>
      <button type="button" aria-label="Dismiss dice result" onClick={dismiss}>
        ×
      </button>
    </div>
  );
}
