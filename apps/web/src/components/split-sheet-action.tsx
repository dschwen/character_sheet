"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { SheetButton } from "../lib/sheet-content";

export function SplitSheetAction({
  menu,
  importance,
  children,
  execute,
}: {
  menu: NonNullable<SheetButton["menu"]>;
  importance: NonNullable<SheetButton["importance"]>;
  children: ReactNode;
  execute: (run: SheetButton["run"]) => void;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const focusLast = useRef(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: Event) {
      const element = popup.current;
      if (!element?.matches(":popover-open")) return;
      if (event.target instanceof Node && element.contains(event.target)) return;
      element.hidePopover();
    }
    window.addEventListener("resize", dismiss);
    window.addEventListener("scroll", dismiss, true);
    return () => {
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("scroll", dismiss, true);
    };
  }, [open]);

  useEffect(() => {
    if (menu.disabled && popup.current?.matches(":popover-open")) popup.current.hidePopover();
  }, [menu.disabled]);

  function positionMenu() {
    const element = popup.current;
    const button = trigger.current;
    if (!element || !button || menu.disabled) return;
    const anchor = button.getBoundingClientRect();
    const gap = 6;
    const gutter = 8;
    element.style.maxHeight = "";
    const size = element.getBoundingClientRect();
    const below = window.innerHeight - anchor.bottom - gap - gutter;
    const above = anchor.top - gap - gutter;
    const placeAbove = size.height > below && above > below;
    const height = Math.min(size.height, Math.max(0, placeAbove ? above : below));
    element.style.maxHeight = `${String(height)}px`;
    element.style.left = `${String(Math.max(gutter, Math.min(anchor.right - size.width, document.documentElement.clientWidth - size.width - gutter)))}px`;
    element.style.top = `${String(placeAbove ? anchor.top - gap - height : anchor.bottom + gap)}px`;
    element.dataset.positioned = "true";
    const items = [...element.querySelectorAll<HTMLButtonElement>("button")];
    (focusLast.current ? items.at(-1) : items[0])?.focus();
    focusLast.current = false;
  }

  function closeMenu() {
    popup.current?.hidePopover();
    trigger.current?.focus({ preventScroll: true });
  }

  return (
    <div className="split-sheet-action">
      {children}
      <button
        ref={trigger}
        className={`button ${importance} split-sheet-trigger`}
        type="button"
        title={menu.label}
        aria-label={menu.label}
        aria-controls={id}
        aria-haspopup="menu"
        aria-expanded={open}
        popoverTarget={id}
        disabled={menu.disabled}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          focusLast.current = event.key === "ArrowUp";
          event.currentTarget.click();
        }}
      >
        <span className="split-sheet-chevron" aria-hidden="true" />
      </button>
      <div
        id={id}
        ref={popup}
        className="split-sheet-menu"
        role="menu"
        aria-label={menu.label}
        popover="auto"
        onBeforeToggle={(event) => {
          delete event.currentTarget.dataset.positioned;
        }}
        onToggle={(event) => {
          const visible = event.newState === "open";
          setOpen(visible);
          if (visible) positionMenu();
        }}
        onBlur={(event) => {
          if (
            event.relatedTarget &&
            event.relatedTarget !== trigger.current &&
            !event.currentTarget.contains(event.relatedTarget)
          )
            event.currentTarget.hidePopover();
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            closeMenu();
            return;
          }
          if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
          if (!items.length) return;
          const active = items.findIndex((item) => item === document.activeElement);
          const last = items.length - 1;
          const next =
            event.key === "Home"
              ? 0
              : event.key === "End"
                ? last
                : event.key === "ArrowDown"
                  ? (active + 1) % items.length
                  : active <= 0
                    ? last
                    : active - 1;
          items[next]?.focus();
        }}
      >
        {menu.options.map(({ id, label, detail, disabled, run }) => (
          <button
            key={id}
            type="button"
            role="menuitem"
            tabIndex={-1}
            aria-disabled={disabled}
            aria-description={detail}
            onClick={() => {
              if (disabled) return;
              closeMenu();
              execute(run);
            }}
          >
            <span>{label}</span>
            {detail && <small aria-hidden="true">{detail}</small>}
          </button>
        ))}
      </div>
    </div>
  );
}
