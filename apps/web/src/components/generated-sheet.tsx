"use client";

import React, { useRef, useState } from "react";
import {
  evaluateSheet,
  proposeSheetAction,
  resolveSheetRoll,
  type SheetBlock,
  type SheetDefinition,
  type SheetInputs,
} from "../../../../packages/system-workflows/sheet.mjs";
import type {
  SheetRollBlock,
  SheetViewBlock,
  SheetView,
} from "../../../../packages/system-workflows/sheet-presentation";
import { CampaignRequestUnconfirmed } from "../lib/campaign-api";
import type { SheetContent as Content } from "../lib/sheet-content";
import { ActionIcon } from "./action-icon";
import { SheetContent } from "./sheet-content";
import { SheetChecks } from "./sheet-checks";
import { SheetNavigation } from "./sheet-navigation";
import { signed } from "../lib/presentation";
import { rollDice } from "../lib/dice-roll";
import type { DiceExpressionResult } from "../lib/dice-expression";
import { rollDiceFullscreen, type DiceStyle } from "../lib/fullscreen-dice";

function sheetList(value: unknown, ranks?: Record<string, string>) {
  const entries: unknown[] = Array.isArray(value) ? value : [];
  return entries.flatMap((entry) => {
    if (typeof entry === "string") return [entry];
    if (
      ranks &&
      entry &&
      typeof entry === "object" &&
      "name" in entry &&
      typeof entry.name === "string" &&
      "rank" in entry &&
      typeof entry.rank === "number"
    ) {
      const label = ranks[String(entry.rank)];
      return [label ? `${entry.name} (${label})` : entry.name];
    }
    return [];
  });
}

interface AssistedRoll {
  id: string;
  advantage: number;
  benefits: string[];
}

const noBenefits: readonly { id: string; label: string }[] = [];
const noSelection: readonly string[] = [];

export function GeneratedSheet({
  name,
  definition,
  inputs,
  views,
  content,
  summaryContent,
  selectedSection,
  onSectionChange,
  onChange,
  onAction,
  onRoll,
  onDisplayRoll,
  onBenefitRoll,
  rollBenefits = noBenefits,
  selectedBenefits = noSelection,
  onBenefitsChange,
  diceStyle,
  stateLocked = false,
  hiddenActions = [],
}: {
  name: string;
  definition: SheetDefinition;
  inputs: SheetInputs;
  views?: readonly SheetView[];
  summaryContent?: Content | undefined;
  content?: Readonly<Record<string, Content | undefined>> | undefined;
  selectedSection?: string | undefined;
  onSectionChange?: ((section: string) => void) | undefined;
  onChange: (changes: Record<string, number>) => void;
  onAction?: ((id: string, changes: Record<string, number>) => Promise<void>) | undefined;
  onRoll?: ((result: DiceExpressionResult) => Promise<unknown>) | undefined;
  onDisplayRoll: (result: DiceExpressionResult) => void;
  onBenefitRoll?:
    | ((id: string, advantage: number, benefits: string[]) => Promise<DiceExpressionResult>)
    | undefined;
  rollBenefits?: readonly { id: string; label: string }[];
  selectedBenefits?: readonly string[];
  onBenefitsChange?: ((ids: string[]) => void) | undefined;
  diceStyle?: DiceStyle;
  stateLocked?: boolean;
  hiddenActions?: readonly string[] | undefined;
}) {
  const [section, setSection] = useState(views?.[0]?.id);
  const [advantage, setAdvantage] = useState(0);
  const [rolling, setRolling] = useState(false);
  const rollSequence = useRef(0);
  const [roll, setRoll] = useState("");
  const [pendingRoll, setPendingRoll] = useState<AssistedRoll>();
  const [actionError, setActionError] = useState("");
  const view = evaluateSheet(definition, inputs);
  const { summary } = definition;
  const active = views?.find(({ id }) => id === (selectedSection ?? section)) ?? views?.[0];
  interface DisplayPanel {
    id: string;
    title: string;
    wide?: boolean | undefined;
    blocks: readonly (SheetBlock | SheetViewBlock)[];
  }
  const panels: readonly DisplayPanel[] = active
    ? active.panels.flatMap<DisplayPanel>((panel) => {
        if (typeof panel !== "string") return [panel];
        const original = definition.panels.find(({ id }) => id === panel);
        return original ? [original] : [];
      })
    : definition.panels;
  const benefitsForRoll = rollBenefits.filter(({ id }) => selectedBenefits.includes(id));

  async function rollWithBenefits(check: AssistedRoll) {
    if (!onBenefitRoll) return;
    rollSequence.current += 1;
    setRolling(true);
    try {
      const result = await onBenefitRoll(check.id, check.advantage, check.benefits);
      onBenefitsChange?.([]);
      setPendingRoll(undefined);
      onDisplayRoll(result);
      setRoll("");
    } catch (cause) {
      if (cause instanceof CampaignRequestUnconfirmed) {
        setPendingRoll(check);
        setRoll(
          "The campaign did not confirm this roll. Retry confirmation to recover the result.",
        );
      } else {
        setPendingRoll(undefined);
        setRoll(cause instanceof Error ? cause.message : "Could not complete the roll.");
      }
    } finally {
      setRolling(false);
    }
  }

  async function act(id: string, proposal: ReturnType<typeof proposeSheetAction>) {
    if (!proposal) return;
    if (proposal.type === "update") {
      setActionError("");
      try {
        if (onAction) await onAction(id, proposal.changes);
        else onChange(proposal.changes);
      } catch (cause) {
        setActionError(cause instanceof Error ? cause.message : "Could not complete the action.");
      }
      return;
    }
    if (benefitsForRoll.length && onBenefitRoll) {
      if (pendingRoll) {
        setRoll("Confirm the previous roll before using another initiative benefit.");
        return;
      }
      await rollWithBenefits({
        id,
        advantage,
        benefits: benefitsForRoll.map((benefit) => benefit.id),
      });
      return;
    }
    const sequence = ++rollSequence.current;
    setRolling(true);
    try {
      const { request } = proposal;
      const { dice } = await rollDiceFullscreen(request, undefined, diceStyle).catch(() =>
        rollDice(request),
      );
      const result = resolveSheetRoll(proposal, dice);
      const critical = result.critical ? ` · critical ${result.critical}` : "";
      const detail = `kept ${String(result.kept)} from ${dice.join(", ")}${critical}`;
      const pool = `${String(request.diceCount)}d${String(request.diceSize)}`;
      const keep = request.diceCount > 1 ? (proposal.keep === "lowest" ? "kl1" : "kh1") : "";
      const modifier =
        proposal.modifier === 0
          ? ""
          : proposal.modifier > 0
            ? "+" + String(proposal.modifier)
            : String(proposal.modifier);
      const receipt = {
        label: request.label,
        total: result.total,
        expression: pool + keep + modifier,
        detail,
      };
      onDisplayRoll(receipt);
      setRoll("");
      if (onRoll) {
        void onRoll(receipt).catch(() => {
          if (rollSequence.current === sequence)
            setRoll("The campaign could not confirm this result.");
        });
      }
    } catch (cause) {
      setRoll(cause instanceof Error ? cause.message : "Could not complete the roll.");
    } finally {
      setRolling(false);
    }
  }

  function renderRolls(block: SheetRollBlock) {
    const experts = block.expertisePath ? sheetList(view.read(block.expertisePath)) : [];
    const masteries = block.masteryPath ? sheetList(view.read(block.masteryPath)) : undefined;
    return (
      <SheetChecks
        layout={block.type === "roll-cards" ? "cards" : "rows"}
        markerLabel={masteries ? "Mastered" : undefined}
        entries={block.entries.flatMap(({ id, label, detail }) => {
          const action = definition.actions[id];
          if (action?.type !== "roll" || hiddenActions.includes(id)) return [];
          const proposal = proposeSheetAction(view, action, advantage);
          const modifier = proposal?.type === "roll" ? proposal.modifier : undefined;
          const mastered = masteries?.includes(action.label);
          const adept = experts.includes(action.label);
          return [
            {
              id,
              label: label ?? action.label,
              detail,
              modifier,
              marker: masteries
                ? adept
                  ? "expertise"
                  : mastered
                    ? "proficient"
                    : "none"
                : undefined,
              accessibleName: `${action.label} ${modifier === undefined ? "—" : signed(modifier)}`,
              accessibleDescription:
                [detail, masteries && (adept ? "Adept" : mastered ? "Mastered" : "Untrained")]
                  .filter(Boolean)
                  .join(" · ") || undefined,
              disabled: rolling || !proposal,
              roll: () => {
                void act(id, proposal);
              },
            },
          ];
        })}
      />
    );
  }

  function renderBlock(block: SheetBlock | SheetViewBlock) {
    switch (block.type) {
      case "projection": {
        const value = content?.[block.source];
        return value ? <SheetContent block={value} presentation={block.presentation} /> : null;
      }
      case "roll-cards":
      case "roll-rows":
        return renderRolls(block);
      case "text": {
        if (!view.available(block.when)) return null;
        const text = view.text(block.text);
        return text ? <p>{text}</p> : null;
      }
      case "list": {
        const entries = [...(block.prefix ?? []), ...sheetList(view.read(block.path), block.ranks)];
        const label = block.label ? block.label + ": " : "";
        return entries.length ? (
          <p>
            {label}
            {entries.join(block.separator ?? ", ")}
          </p>
        ) : null;
      }
      case "resources":
        return (
          <div className="generated-sheet-fields">
            {block.ids.map((id) => {
              const resource = view.resources[id];
              if (!resource) return null;
              const { label, min, max, value } = resource;
              return (
                <label key={id}>
                  {label} ({max} max)
                  <input
                    type="number"
                    min={min}
                    max={max}
                    disabled={stateLocked}
                    value={value ?? ""}
                    onChange={(event) => {
                      const value = event.target.valueAsNumber;
                      if (view.accepts(id, value)) onChange({ [id]: value });
                    }}
                  />
                </label>
              );
            })}
          </div>
        );
      case "actions":
        return (
          <div className="generated-sheet-actions">
            {block.ids.map((id) => {
              const action = definition.actions[id];
              if (!action || hiddenActions.includes(id)) return null;
              const proposal = proposeSheetAction(view, action, advantage);
              let suffix = "";
              if (action.type === "roll" && action.showModifier && proposal?.type === "roll") {
                const { modifier } = proposal;
                suffix =
                  " " +
                  (action.showModifier === "signed" && modifier >= 0 ? "+" : "") +
                  String(modifier);
              }
              return (
                <button
                  key={id}
                  type="button"
                  className="button secondary"
                  disabled={!proposal || (action.type === "roll" ? rolling : stateLocked)}
                  onClick={() => {
                    void act(id, proposal);
                  }}
                >
                  {action.label}
                  {suffix}
                </button>
              );
            })}
          </div>
        );
      case "roll-controls": {
        const options = definition.advantage;
        return (
          <>
            {options && (
              <label>
                {options.label}{" "}
                <input
                  type="number"
                  min={options.min}
                  max={options.max}
                  value={advantage}
                  onChange={(event) => {
                    const value = event.target.valueAsNumber;
                    if (Number.isInteger(value) && value >= options.min && value <= options.max)
                      setAdvantage(value);
                  }}
                />
              </label>
            )}
            {rollBenefits.length > 0 && (
              <fieldset disabled={rolling}>
                <legend>Initiative benefits for the next check or save</legend>
                {rollBenefits.map(({ id, label }) => (
                  <label key={id}>
                    <input
                      type="checkbox"
                      checked={selectedBenefits.includes(id)}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        const others = selectedBenefits.filter((value) => value !== id);
                        onBenefitsChange?.(checked ? [...others, id] : others);
                      }}
                    />
                    Use {label}
                  </label>
                ))}
              </fieldset>
            )}
            {roll && <p role="status">{roll}</p>}
            {pendingRoll && (
              <button
                type="button"
                className="button secondary"
                disabled={rolling}
                onClick={() => {
                  void rollWithBenefits(pendingRoll);
                }}
              >
                Retry roll confirmation
              </button>
            )}
          </>
        );
      }
    }
  }

  const visiblePanels = panels.filter((panel) =>
    panel.blocks.some(
      (block) => block.type !== "projection" || content?.[block.source] !== undefined,
    ),
  );
  const renderPanel = (panel: (typeof panels)[number], order?: number) => (
    <section
      key={panel.id}
      className={[
        "panel",
        panel.wide && "panel-wide",
        panel.blocks.some((block) => block.type === "roll-rows" && block.masteryPath) &&
          "skill-checks-panel",
      ]
        .filter(Boolean)
        .join(" ")}
      style={order === undefined ? undefined : { order }}
      aria-label={panel.title}
    >
      <header className="panel-heading">
        <h2>{panel.title}</h2>
      </header>
      {panel.blocks.map((block, index) => (
        <React.Fragment key={index}>{renderBlock(block)}</React.Fragment>
      ))}
    </section>
  );

  return (
    <>
      <section className="character-hero">
        <div className="hero-copy">
          <h1>{name}</h1>
          <p>
            {[
              view.text(summary.subtitle),
              summary.description &&
                sheetList(view.read(summary.description.path)).join(summary.description.separator),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {summaryContent?.type === "facts" && summaryContent.rolls && (
            <div className="hero-rolls">
              {summaryContent.rolls.map(({ id, label, value, title, roll }) => (
                <button
                  key={id}
                  type="button"
                  className="hero-roll"
                  title={title}
                  aria-label={`${title} ${value}`}
                  onClick={roll}
                >
                  <ActionIcon name="d20" />
                  <span>{label}</span>
                  <strong>{value}</strong>
                </button>
              ))}
            </div>
          )}
        </div>
        {summaryContent ? (
          <SheetContent block={summaryContent} />
        ) : (
          <div className="generated-sheet-fields">
            {summary.readouts.map((readout) => (
              <strong key={readout}>{view.text(readout)}</strong>
            ))}
          </div>
        )}
      </section>
      {actionError && <p role="alert">{actionError}</p>}
      {active && (
        <>
          <SheetNavigation
            className="generated-sheet-nav"
            sections={views ?? []}
            selected={active.id}
            onSelect={onSectionChange ?? setSection}
          />
          <div className="generated-roll-controls">{renderBlock({ type: "roll-controls" })}</div>
        </>
      )}
      <div
        className={`sheet-grid ${active?.columns === "three" ? "overview-grid" : "two-column"} generated-sheet`}
      >
        {flowSegments(visiblePanels, active?.columns !== "three").map((segment) =>
          segment.kind === "panel" ? (
            renderPanel(segment.panel)
          ) : (
            <div key={segment.key} className="sheet-flow">
              {segment.columns.map((column, index) => (
                <div key={index} className="sheet-flow-column">
                  {column.map(({ panel, order }) => renderPanel(panel, order))}
                </div>
              ))}
            </div>
          ),
        )}
      </div>
    </>
  );
}

type FlowSegment<T> =
  | { kind: "panel"; panel: T }
  | { kind: "flow"; key: string; columns: { panel: T; order: number }[][] };

/**
 * Splits panels into wide panels and runs of ordinary panels. A run is dealt into two columns in
 * reading order, so each column stacks its panels without the gaps that grid rows leave. Narrow
 * screens show one column, ordered by `order`.
 */
function flowSegments<T extends { id: string; wide?: boolean | undefined }>(
  panels: readonly T[],
  flow: boolean,
): FlowSegment<T>[] {
  if (!flow) return panels.map((panel) => ({ kind: "panel", panel }));
  const segments: FlowSegment<T>[] = [];
  let run: T[] = [];
  const close = () => {
    if (run.length > 0) {
      const columns: { panel: T; order: number }[][] = [[], []];
      run.forEach((panel, order) => columns[order % 2]?.push({ panel, order }));
      segments.push({ kind: "flow", key: `flow-${run[0]?.id ?? ""}`, columns });
    }
    run = [];
  };
  for (const panel of panels) {
    if (panel.wide) {
      close();
      segments.push({ kind: "panel", panel });
    } else run.push(panel);
  }
  close();
  return segments;
}
