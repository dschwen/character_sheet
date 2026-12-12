"use client";

import { useEffect, useId, useRef, useState } from "react";
import { campaignDieSizes } from "../lib/dice-expression";

export function CampaignQuickRoll({
  disabled,
  onRoll,
}: {
  disabled: boolean;
  onRoll: (die: string) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const widget = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const visible = open && !disabled;

  useEffect(() => {
    if (!open) return;
    if (disabled) {
      setOpen(false);
      return;
    }
    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !widget.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", dismissOutside);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
    };
  }, [disabled, open]);

  function dismiss() {
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <div
      className="campaign-quick-roll"
      ref={widget}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (!visible || event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        dismiss();
      }}
    >
      <button
        type="button"
        className="button secondary campaign-quick-roll-trigger"
        aria-label="Quick roll"
        title="Quick roll"
        aria-controls={id}
        aria-expanded={visible}
        aria-disabled={disabled}
        ref={trigger}
        onClick={() => {
          if (!disabled) setOpen((previous) => !previous);
        }}
      >
        <span className="campaign-quick-roll-icon" aria-hidden="true" />
      </button>
      <div
        id={id}
        className="campaign-quick-roll-menu"
        role="group"
        aria-label="Quick roll dice"
        hidden={!visible}
      >
        {campaignDieSizes.map((size) => {
          const die = `d${String(size)}`;
          return (
            <button
              key={size}
              type="button"
              onClick={() => {
                dismiss();
                onRoll(die);
              }}
            >
              {die}
            </button>
          );
        })}
      </div>
    </div>
  );
}
