"use client";

import React, { useState } from "react";
import type { SheetView } from "../../../../packages/system-workflows/sheet-presentation";
import type { SheetContent as Content } from "../lib/sheet-content";
import { ActionIcon } from "./action-icon";
import { SheetContent } from "./sheet-content";
import { SheetNavigation } from "./sheet-navigation";

/** Draws a character sheet from the content its package's sheet program produced. */
export function GeneratedSheet({
  name,
  subtitle,
  views,
  content,
  summaryContent,
  selectedSection,
  onSectionChange,
}: {
  name: string;
  subtitle: string;
  views: readonly SheetView[];
  summaryContent?: Content | undefined;
  content: Readonly<Record<string, Content | undefined>>;
  selectedSection?: string | undefined;
  onSectionChange?: ((section: string) => void) | undefined;
}) {
  const [section, setSection] = useState(views[0]?.id);
  const active = views.find(({ id }) => id === (selectedSection ?? section)) ?? views[0];
  type Panel = SheetView["panels"][number];
  const visiblePanels = (active?.panels ?? []).filter((panel) =>
    panel.blocks.some((block) => content[block.source] !== undefined),
  );
  const renderPanel = (panel: Panel, order?: number) => (
    <section
      key={panel.id}
      className={["panel", panel.wide && "panel-wide"].filter(Boolean).join(" ")}
      style={order === undefined ? undefined : { order }}
      aria-label={panel.title}
    >
      <header className="panel-heading">
        <h2>{panel.title}</h2>
      </header>
      {panel.blocks.map((block, index) => {
        const value = content[block.source];
        return value ? (
          <SheetContent key={index} block={value} presentation={block.presentation} />
        ) : null;
      })}
    </section>
  );

  return (
    <>
      <section className="character-hero">
        <div className="hero-copy">
          <h1>{name}</h1>
          <p>{subtitle}</p>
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
        {summaryContent && <SheetContent block={summaryContent} />}
      </section>
      {active && (
        <SheetNavigation
          className="generated-sheet-nav"
          sections={views}
          selected={active.id}
          onSelect={onSectionChange ?? setSection}
        />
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
