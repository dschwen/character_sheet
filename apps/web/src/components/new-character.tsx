"use client";

import { useEffect, useRef, useState } from "react";
import type { LoadedRulesPackage } from "@dnd/rules-api";
import { availableCreationPackages } from "../lib/creation-packages";
import type { CreationSession } from "../lib/creation-session";
import type { StoredCharacter } from "../lib/stored-character";
import { CreationDialog } from "./creation-dialog";

interface NewCharacterProps {
  rulesPackage: LoadedRulesPackage;
  onCancel: () => void;
  onComplete: (character: StoredCharacter) => void;
}

export function NewCharacter({ rulesPackage, onCancel, onComplete }: NewCharacterProps) {
  const [creation, setCreation] = useState<CreationSession>();
  const systems = availableCreationPackages(rulesPackage);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (creation) return;
    const current = dialog.current;
    current?.showModal();
    return () => {
      current?.close();
    };
  }, [creation]);

  if (creation)
    return <CreationDialog initial={creation} onCancel={onCancel} onComplete={onComplete} />;
  return (
    <dialog
      ref={dialog}
      className="form-dialog"
      aria-label="Choose a game system"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <header>
        <h2>Choose a game system</h2>
        <button
          type="button"
          className="button secondary"
          onClick={onCancel}
          aria-label="Cancel character creation"
        >
          ×
        </button>
      </header>
      <div className="system-choices">
        {systems.map((option) => (
          <button
            key={option.id}
            type="button"
            className="button secondary"
            onClick={() => {
              setCreation(option.open());
            }}
          >
            {option.label}
          </button>
        ))}
      </div>
    </dialog>
  );
}
