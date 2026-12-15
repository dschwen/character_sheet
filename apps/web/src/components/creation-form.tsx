"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import type { ChoiceField, CreationFormModel, FormField } from "../lib/creation-form";
import { FILTER_SELECT_THRESHOLD, FilterSelect } from "./filter-select";

function ChoiceInput({ field }: { field: ChoiceField }) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const visible = field.options.filter(
    (option) => !needle || option.label.toLowerCase().includes(needle),
  );
  const cards = field.layout === "cards";
  const checks = field.layout === "checks";
  const rows = checks || field.layout === "rows";
  const bounded = field.max !== undefined && !field.single;
  return (
    <div className={field.className} role="group" aria-label={field.label}>
      {field.showLabel && <h3>{field.label}</h3>}
      {bounded && (
        <small>
          {field.selected.length} / {field.max} selected
        </small>
      )}
      {field.help?.map((note) => (
        <p key={note}>{note}</p>
      ))}
      {field.searchable && (
        <label>
          Search eligible spells
          <input
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
            }}
          />
          <small>
            Selected:{" "}
            {field.options
              .filter(({ id }) => field.selected.includes(id))
              .map(({ label }) => label)
              .join(", ") || "None"}
          </small>
        </label>
      )}
      <div
        className={
          cards ? "builder-choice-grid" : rows ? "creation-choice-rows" : "builder-token-grid"
        }
      >
        {visible.map((option) => {
          const selected = field.selected.includes(option.id);
          const disabled =
            option.unavailable !== undefined ||
            (!selected &&
              !field.single &&
              !field.replaceAtLimit &&
              field.max !== undefined &&
              field.selected.length >= field.max);
          function choose() {
            if (field.single && selected) return;
            const next = selected
              ? field.selected.filter((id) => id !== option.id)
              : field.single || field.replaceAtLimit
                ? [option.id]
                : [...field.selected, option.id];
            field.change(next, option.id);
          }
          if (checks) {
            return (
              <label
                key={option.id}
                className={selected ? "creation-check selected" : "creation-check"}
              >
                <input type="checkbox" checked={selected} disabled={disabled} onChange={choose} />
                {option.label}
              </label>
            );
          }
          return (
            <button
              key={option.id}
              type="button"
              className={
                [cards && "builder-choice", selected && "selected"].filter(Boolean).join(" ") ||
                undefined
              }
              aria-pressed={selected}
              disabled={disabled}
              onClick={choose}
              title={!cards ? (option.unavailable ?? option.detail) : undefined}
            >
              {cards ? (
                <>
                  {field.badge && <span>{field.badge}</span>}
                  <strong>{option.label}</strong>
                  {option.detail && <p>{option.detail}</p>}
                  {option.unavailable && <small>{option.unavailable}</small>}
                </>
              ) : rows ? (
                <>
                  <i className={selected ? "prof-dot proficient" : "prof-dot"} aria-hidden="true" />
                  <span>{option.label}</span>
                </>
              ) : (
                option.label
              )}
            </button>
          );
        })}
      </div>
      {visible.length === 0 && needle && <p>No matching options.</p>}
    </div>
  );
}

function FieldInput({ field }: { field: FormField }) {
  const helpId = useId();
  const help = field.help?.map((note) => <small key={note}>{note}</small>);
  switch (field.type) {
    case "text":
    case "integer":
    case "select": {
      const describedBy = help?.length ? helpId : undefined;
      const card = field.type !== "text" && field.appearance === "card";
      return (
        <div
          className={
            field.type === "text"
              ? "creation-wide"
              : card
                ? "ability-card creation-score-card"
                : undefined
          }
        >
          <label>
            {field.label}
            {field.type === "select" && field.options.length > FILTER_SELECT_THRESHOLD ? (
              <FilterSelect
                label={field.label}
                describedBy={describedBy}
                value={field.value}
                disabled={field.disabled}
                options={field.options.map(({ id, label, detail, unavailable }) => ({
                  id,
                  label,
                  detail,
                  disabled: unavailable !== undefined,
                }))}
                onChange={(id) => {
                  field.change(id);
                }}
              />
            ) : field.type === "select" ? (
              <select
                aria-label={field.label}
                aria-describedby={describedBy}
                value={field.value}
                disabled={field.disabled}
                onChange={(event) => {
                  field.change(event.target.value);
                }}
              >
                {field.options.map(({ id, label, detail, unavailable }) => (
                  <option key={id} value={id} disabled={unavailable !== undefined}>
                    {label}
                    {detail ? ` · ${detail}` : ""}
                  </option>
                ))}
              </select>
            ) : field.type === "integer" ? (
              <input
                type="number"
                readOnly={field.readOnly}
                required
                aria-describedby={describedBy}
                value={Number.isFinite(field.value) ? field.value : ""}
                min={field.min}
                max={field.max}
                onChange={(event) => {
                  field.change(event.target.valueAsNumber);
                }}
              />
            ) : field.multiline ? (
              <textarea
                value={field.value}
                maxLength={field.maxLength}
                rows={4}
                aria-describedby={describedBy}
                onChange={(event) => {
                  field.change(event.target.value);
                }}
              />
            ) : (
              <input
                value={field.value}
                maxLength={field.maxLength}
                required={field.required}
                aria-describedby={describedBy}
                onChange={(event) => {
                  field.change(event.target.value);
                }}
              />
            )}
          </label>
          {describedBy && (
            <div id={helpId} className="creation-field-help">
              {help}
            </div>
          )}
        </div>
      );
    }
    case "checkbox":
      return (
        <label className="creation-check">
          <input
            type="checkbox"
            checked={field.checked}
            disabled={field.disabled}
            onChange={(event) => {
              field.change(event.target.checked);
            }}
          />
          {field.label}
        </label>
      );
    case "choices":
      return <ChoiceInput field={field} />;
    case "group": {
      const contents = (
        <>
          {help?.length ? <div className="creation-section-help">{help}</div> : null}
          <FormFields fields={field.fields} grid={field.layout === "grid"} />
        </>
      );
      if (field.appearance === "collapsible") {
        return (
          <details className={field.className}>
            <summary>{field.label}</summary>
            {contents}
          </details>
        );
      }
      if (field.appearance === "fieldset") {
        return (
          <fieldset className={field.className} aria-label={field.label}>
            <legend>{field.label}</legend>
            {contents}
          </fieldset>
        );
      }
      return (
        <section className={field.className} aria-label={field.label || undefined}>
          {field.label && <h2>{field.label}</h2>}
          {contents}
        </section>
      );
    }
    case "summary":
      return (
        <section>
          {field.label && <h2>{field.label}</h2>}
          <dl className="creation-summary">
            {field.entries.map(({ label, value }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      );
  }
}

export function FormFields({ fields, grid }: { fields: readonly FormField[]; grid?: boolean }) {
  return (
    <div className={grid ? "creation-fields" : "creation-stack"}>
      {fields.map((field) => (
        <FieldInput key={field.id} field={field} />
      ))}
    </div>
  );
}

export function CreationForm({
  model,
  onCancel,
  onComplete,
}: {
  model: CreationFormModel;
  onCancel: () => void;
  onComplete: () => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const stepChanged = useRef(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  const step = model.steps[index];
  const last = index === model.steps.length - 1;
  const multipleSteps = model.steps.length > 1;
  const busy = model.busy === true;
  const blocked = busy || model.submitDisabled === true;

  useEffect(() => {
    const dialog = modal.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  useEffect(() => {
    if (!stepChanged.current || !body.current) return;
    stepChanged.current = false;
    body.current.scrollTop = 0;
    body.current.focus({ preventScroll: true });
  }, [index]);

  function navigate(next: number) {
    if (index === next) return;
    stepChanged.current = true;
    setIndex(next);
    setError("");
  }

  return (
    <dialog
      ref={modal}
      className="form-dialog creation-dialog"
      aria-label={model.title}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
    >
      <header>
        <div>
          <h2>{model.title}</h2>
          {model.subtitle && <p>{model.subtitle}</p>}
        </div>
        <button
          type="button"
          className="button secondary"
          aria-label={model.closeLabel ?? "Cancel"}
          disabled={model.busy}
          onClick={onCancel}
        >
          ×
        </button>
      </header>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (blocked) return;
          if (!last) {
            navigate(index + 1);
            return;
          }
          setSubmitted(true);
          setError("");
          if (model.issues.length > 0) return;
          try {
            onComplete();
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Could not save this character.");
          }
        }}
      >
        {multipleSteps && (
          <nav className="creation-steps" aria-label="Character creation steps">
            {model.steps.map(({ id, label }, position) => (
              <button
                key={id}
                className="button secondary"
                type="button"
                aria-current={index === position ? "step" : undefined}
                onClick={() => {
                  navigate(position);
                }}
              >
                {label}
              </button>
            ))}
          </nav>
        )}
        <div
          className="creation-body"
          ref={body}
          tabIndex={-1}
          role="region"
          aria-label={step?.label}
        >
          {step && (
            <div inert={model.lockFields === true || busy}>
              <FormFields key={step.id} fields={step.fields} />
            </div>
          )}
          {model.status && <p role="status">{model.status}</p>}
          {last && (submitted || multipleSteps || model.issuesLabel) && model.issues.length > 0 && (
            <ul role="alert" className="builder-issues" aria-label={model.issuesLabel}>
              {model.issues.map((issue, position) => (
                <li key={`${String(position)}-${issue}`}>{issue}</li>
              ))}
            </ul>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
        <footer className="creation-footer">
          {multipleSteps && (
            <button
              className="button secondary"
              type="button"
              disabled={index === 0}
              onClick={() => {
                navigate(index - 1);
              }}
            >
              Back
            </button>
          )}
          <button
            className="button primary"
            type="submit"
            disabled={blocked || (last && multipleSteps && model.issues.length > 0)}
          >
            {last ? (model.submitLabel ?? "Create character") : (model.continueLabel ?? "Continue")}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
