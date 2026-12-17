"use client";

import { useState } from "react";
import type { SheetButton, SheetContent as Content } from "../lib/sheet-content";
import { ActionIcon } from "./action-icon";
import { FormFields } from "./creation-form";
import { SheetChecks } from "./sheet-checks";
import { SplitSheetAction } from "./split-sheet-action";

let revealed: string | undefined;
/** Brings a new result into view without scrolling again when the player returns to the tab. */
function reveal(element: HTMLElement | null, value: string | undefined) {
  if (!element || value === undefined || value === revealed) return;
  revealed = value;
  element.scrollIntoView({ block: "nearest", behavior: "instant" });
}

export function SheetActions({
  commands,
  className,
}: {
  commands: readonly SheetButton[];
  className?: string;
}) {
  const [feedback, report] = useState("");
  function execute(run: SheetButton["run"]) {
    report("");
    void Promise.resolve()
      .then(run)
      .catch((cause: unknown) => {
        report(cause instanceof Error ? cause.message : "Could not complete that action.");
      });
  }
  return (
    <div className={className ? `generated-sheet-actions ${className}` : "generated-sheet-actions"}>
      {feedback && <p role="alert">{feedback}</p>}
      {commands.map(
        ({
          id,
          label,
          name,
          title,
          detail,
          disabled,
          pressed,
          importance = "secondary",
          run,
          menu,
          icon,
        }) => {
          const control = (
            <button
              key={id}
              type="button"
              className={icon ? `button ${importance} icon-button` : `button ${importance}`}
              disabled={disabled}
              title={title ?? (icon ? label : undefined)}
              aria-label={icon ? label : name}
              aria-pressed={pressed}
              aria-description={detail}
              onClick={() => {
                execute(run);
              }}
            >
              {icon ? <ActionIcon name={icon} /> : label}
              {detail && !icon && (
                <small className="sheet-action-caption" aria-hidden="true">
                  {detail}
                </small>
              )}
            </button>
          );
          return menu ? (
            <SplitSheetAction key={id} menu={menu} importance={importance} execute={execute}>
              {control}
            </SplitSheetAction>
          ) : (
            control
          );
        },
      )}
    </div>
  );
}

export function SheetContent({
  block,
  presentation,
}: {
  block: Content;
  presentation?: { listClass?: string | undefined; rowClass?: string | undefined } | undefined;
}) {
  switch (block.type) {
    case "commands":
      return (
        <>
          {block.help && <p>{block.help}</p>}
          {block.fields && <FormFields fields={block.fields} grid />}
          <SheetActions commands={block.commands} />
        </>
      );
    case "cards":
      return block.cards.length ? (
        <div
          className={[
            "sheet-records",
            block.layout === "columns" ? "columns" : undefined,
            presentation?.listClass,
          ]
            .filter(Boolean)
            .join(" ")}
        >
          {block.cards.map((card) => {
            const actionRow = block.layout === "action-rows";
            const heading = (
              <header className={actionRow ? "sheet-record-heading" : undefined}>
                <h3>{card.title}</h3>
                {(actionRow && card.detail) || !!card.tags?.length ? (
                  <div className="sheet-record-labels">
                    {card.detail && <small>{card.detail}</small>}
                    {card.tags?.map((tag) => (
                      <span className="sheet-record-tag" key={tag}>
                        {tag}
                      </span>
                    ))}
                  </div>
                ) : (
                  card.detail && <small>{card.detail}</small>
                )}
              </header>
            );
            const notes = card.lines?.map((line, index) => <p key={index}>{line}</p>);
            return (
              <div
                role={card.groupLabel ? "group" : "article"}
                aria-label={card.groupLabel}
                data-active={card.active ? "true" : undefined}
                className={["sheet-record", actionRow && "sheet-action-row", presentation?.rowClass]
                  .filter(Boolean)
                  .join(" ")}
                key={card.id}
                ref={(element) => {
                  reveal(element, card.reveal);
                }}
              >
                {heading}
                {card.primaryAction && (
                  <SheetActions commands={[card.primaryAction]} className="sheet-record-primary" />
                )}
                {actionRow && notes?.length ? (
                  <div className="sheet-record-notes">{notes}</div>
                ) : (
                  notes
                )}
                {!!card.fields?.length && <FormFields fields={card.fields} grid />}
                {!!card.commands?.length && <SheetActions commands={card.commands} />}
                {card.status && <p role="status">{card.status}</p>}
                {card.groups && <SheetContent block={{ type: "cards", cards: card.groups }} />}
              </div>
            );
          })}
        </div>
      ) : block.empty ? (
        <p className="empty">{block.empty}</p>
      ) : null;
    case "checks":
      return (
        <div className={block.panel.responsive ? "skill-checks-panel" : undefined}>
          {block.panel.help?.map((line) => (
            <p className="empty" key={line}>
              {line}
            </p>
          ))}
          {block.panel.controls && (
            <SheetActions
              commands={block.panel.controls.map(({ activate, ...control }) => ({
                ...control,
                run: activate,
              }))}
            />
          )}
          <SheetChecks layout={block.panel.layout} entries={block.panel.entries} />
        </div>
      );
    case "facts":
      if (block.layout === "vitals")
        return (
          <div className="vitals" aria-label="Character vitals">
            {block.values.map(({ label, value, inspect, presentationClass }) => (
              <button
                key={label}
                className={presentationClass ? `vital-card ${presentationClass}` : "vital-card"}
                type="button"
                onClick={inspect}
                disabled={!inspect}
              >
                <span>{label}</span>
                <strong>{value}</strong>
              </button>
            ))}
          </div>
        );
      return (
        <dl className="fact-list">
          {block.values.map(({ label, value, inspect }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                {inspect ? (
                  <button type="button" className="trace-button" onClick={inspect}>
                    <strong>{value}</strong>
                  </button>
                ) : (
                  value
                )}
              </dd>
            </div>
          ))}
        </dl>
      );
    case "paragraphs":
      return (
        <>
          {block.lines.map((line, index) => (
            <p key={index}>{line}</p>
          ))}
        </>
      );
  }
}
