"use client";

import type { SheetCheck, SheetCheckPanel } from "../lib/sheet-checks";
import { signed } from "../lib/presentation";

export function SheetChecks({
  entries,
  layout,
  markerLabel,
}: {
  entries: readonly SheetCheck[];
  layout: SheetCheckPanel["layout"];
  markerLabel?: string | undefined;
}) {
  const cards = layout === "cards";
  return (
    <>
      {markerLabel && (
        <p className="generated-skill-key">
          <i className="prof-dot proficient" aria-hidden="true" />
          {markerLabel}
        </p>
      )}
      <div
        className={cards ? "abilities generated-ability-cards" : "skill-list generated-roll-rows"}
      >
        {entries.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className={cards ? "ability-card" : undefined}
            aria-label={entry.accessibleName}
            aria-description={entry.accessibleDescription}
            disabled={entry.disabled}
            title={entry.inspect ? "Click to roll · Shift-click to inspect calculation" : undefined}
            onClick={(event) => {
              if (event.shiftKey && entry.inspect) entry.inspect();
              else entry.roll();
            }}
          >
            {!cards && (
              <i
                className={entry.marker ? `prof-dot ${entry.marker}` : undefined}
                aria-hidden="true"
              />
            )}
            <span>{entry.label}</span>
            {cards && (
              <strong>{entry.modifier === undefined ? "—" : signed(entry.modifier)}</strong>
            )}
            {entry.detail && (
              <small aria-hidden={entry.accessibleDescription ? true : undefined}>
                {entry.detail}
              </small>
            )}
            {!cards && (
              <strong>{entry.modifier === undefined ? "—" : signed(entry.modifier)}</strong>
            )}
          </button>
        ))}
      </div>
    </>
  );
}

export function SheetCheckSection({ panel }: { panel: SheetCheckPanel }) {
  return (
    <section
      className={panel.responsive ? "panel skill-checks-panel" : "panel"}
      aria-label={panel.title}
    >
      <div className="panel-heading">
        {panel.eyebrow && <span>{panel.eyebrow}</span>}
        <h2>{panel.title}</h2>
      </div>
      {panel.help?.map((text) => (
        <p key={text} className="empty">
          {text}
        </p>
      ))}
      {panel.controls?.map(({ id, label, pressed, activate }) => (
        <button
          key={id}
          type="button"
          className="button secondary compact"
          aria-pressed={pressed}
          onClick={activate}
        >
          {label}
        </button>
      ))}
      <SheetChecks entries={panel.entries} layout={panel.layout} />
    </section>
  );
}
