"use client";

import React, { useState } from "react";
import type { CreationSession } from "../lib/creation-session";
import type { StoredCharacter } from "../lib/stored-character";
import { CreationForm } from "./creation-form";

export function CreationDialog({
  initial,
  onCancel,
  onComplete,
}: {
  initial: CreationSession;
  onCancel: () => void;
  onComplete: (character: StoredCharacter) => void;
}) {
  const [session, setSession] = useState(initial);
  return (
    <CreationForm
      model={session.describe(setSession)}
      onCancel={onCancel}
      onComplete={() => {
        onComplete(session.complete());
      }}
    />
  );
}
