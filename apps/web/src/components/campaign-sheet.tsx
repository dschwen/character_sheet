"use client";

import { useEffect, useState } from "react";
import type { LoadedRulesPackage } from "@dnd/rules-api";
import { WorkspaceHeader } from "./workspace-header";
import { ApiError } from "../lib/campaign-api";
import {
  loadStoredSheet,
  type SheetBundleDigests,
  type StoredSheetSnapshot,
} from "../lib/campaign-sheet-updates";
import { GeneratedCharacterSheet } from "./generated-character-sheet";

export function CampaignSheet({
  rulesPackage,
  bundleDigests,
}: {
  rulesPackage: LoadedRulesPackage;
  bundleDigests: SheetBundleDigests;
}) {
  const [snapshot, setSnapshot] = useState<StoredSheetSnapshot>();
  const [message, setMessage] = useState("Opening campaign sheet…");
  const [needsSignIn, setNeedsSignIn] = useState(false);
  useEffect(() => {
    let active = true;
    async function load() {
      const query = new URLSearchParams(window.location.search);
      const campaign = query.get("campaign");
      const character = query.get("character");
      if (!character)
        throw new Error("Choose a character from My characters or a campaign roster.");
      const base = campaign ? `/api/campaigns/${encodeURIComponent(campaign)}` : "/api";
      const path = `${base}/characters/${encodeURIComponent(character)}/edit`;
      const saved = await loadStoredSheet(path, bundleDigests);
      if (active) setSnapshot(saved);
    }
    void load().catch((error: unknown) => {
      if (active) {
        setNeedsSignIn(error instanceof ApiError && error.status === 401);
        setMessage(error instanceof Error ? error.message : "Unable to open the campaign sheet.");
      }
    });
    return () => {
      active = false;
    };
  }, [bundleDigests]);
  if (!snapshot)
    return (
      <main>
        {needsSignIn && (
          <WorkspaceHeader
            storage="Server storage"
            onSignedIn={() => {
              window.location.reload();
            }}
          />
        )}
        <div id="top" className="workspace">
          <p role="status">{message}</p>
          <a href="/">Open character manager</a>
        </div>
      </main>
    );
  return <GeneratedCharacterSheet rulesPackage={rulesPackage} snapshot={snapshot} />;
}
