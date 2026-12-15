"use client";

import React, { useEffect, useId, useRef, useState } from "react";

export interface FilterSelectOption {
  id: string;
  label: string;
  detail?: string | undefined;
  disabled?: boolean | undefined;
}

/** Fields with more options than this get a filterable list instead of a native select. */
export const FILTER_SELECT_THRESHOLD = 8;

function matches(option: FilterSelectOption, needle: string): boolean {
  const text = `${option.label} ${option.detail ?? ""}`.toLowerCase().replace(/[’‘]/gu, "'");
  return needle.split(/\s+/u).every((word) => text.includes(word));
}

/**
 * A combobox for long option lists: typing filters the list, the arrow keys move through it,
 * Enter accepts the highlighted option and Escape closes it unchanged.
 */
export function FilterSelect({
  label,
  value,
  options,
  disabled,
  describedBy,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly FilterSelectOption[];
  disabled?: boolean | undefined;
  describedBy?: string | undefined;
  onChange: (id: string) => void;
}) {
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(-1);
  const selected = options.find((option) => option.id === value);
  const needle = (query ?? "").trim().toLowerCase().replace(/[’‘]/gu, "'");
  const visible = needle ? options.filter((option) => matches(option, needle)) : options;
  const shown = selected
    ? `${selected.label}${selected.detail ? ` · ${selected.detail}` : ""}`
    : "";

  useEffect(() => {
    if (!open || active < 0) return;
    listRef.current
      ?.querySelector(`[data-index="${String(active)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  function openList(list = visible) {
    setOpen(true);
    const index = list.findIndex((option) => option.id === value);
    setActive(index >= 0 ? index : list.findIndex((option) => !option.disabled));
  }
  function close() {
    setOpen(false);
    setQuery(null);
    setActive(-1);
  }
  function accept(option: FilterSelectOption | undefined) {
    if (!option || option.disabled) return;
    close();
    if (option.id !== value) onChange(option.id);
  }
  function move(step: number) {
    if (!open) {
      openList();
      return;
    }
    let index = active;
    for (;;) {
      const next = Math.min(Math.max(index + step, 0), visible.length - 1);
      if (next === index) return;
      index = next;
      if (!visible[index]?.disabled) {
        setActive(index);
        return;
      }
    }
  }

  return (
    <div className="filter-select">
      <input
        role="combobox"
        aria-label={label}
        aria-describedby={describedBy}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && active >= 0 ? `${listId}-${String(active)}` : undefined}
        data-value={value}
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        placeholder={open ? shown || "Type to filter" : undefined}
        value={open ? (query ?? "") : shown}
        onFocus={(event) => {
          event.currentTarget.select();
        }}
        onClick={() => {
          if (open) close();
          else openList();
        }}
        onBlur={close}
        onChange={(event) => {
          const text = event.target.value;
          setQuery(text);
          const word = text.trim().toLowerCase().replace(/[’‘]/gu, "'");
          const list = word ? options.filter((option) => matches(option, word)) : options;
          setOpen(true);
          setActive(list.findIndex((option) => !option.disabled));
        }}
        onKeyDown={(event) => {
          switch (event.key) {
            case "ArrowDown":
              event.preventDefault();
              move(1);
              break;
            case "ArrowUp":
              event.preventDefault();
              move(-1);
              break;
            case "PageDown":
              event.preventDefault();
              move(8);
              break;
            case "PageUp":
              event.preventDefault();
              move(-8);
              break;
            case "Enter":
              if (open) {
                event.preventDefault();
                accept(visible[active]);
              }
              break;
            case "Escape":
              if (open) {
                event.preventDefault();
                close();
              }
              break;
          }
        }}
      />
      {open && visible.length === 0 && (
        <p className="filter-select-list filter-select-empty" id={listId} role="status">
          No matches
        </p>
      )}
      {open && visible.length > 0 && (
        <ul
          className="filter-select-list"
          id={listId}
          role="listbox"
          aria-label="Matching options"
          ref={listRef}
        >
          {visible.map((option, index) => (
            <li
              key={option.id}
              id={`${listId}-${String(index)}`}
              data-index={index}
              data-value={option.id}
              role="option"
              aria-selected={option.id === value}
              aria-disabled={option.disabled ? true : undefined}
              className={index === active ? "active" : undefined}
              onMouseDown={(event) => {
                event.preventDefault();
              }}
              onMouseMove={() => {
                if (!option.disabled && index !== active) setActive(index);
              }}
              onClick={(event) => {
                // The list sits inside the field's label, whose click would reopen it.
                event.preventDefault();
                accept(option);
              }}
            >
              {option.label}
              {option.detail && <small>{option.detail}</small>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
