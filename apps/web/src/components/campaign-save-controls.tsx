"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RulesPackages } from "../lib/server-data";
import { readStoredCharacter, sameSystem, type StoredCharacter } from "../lib/stored-character";
import { z } from "zod";
import { ApiError, campaignRequest } from "../lib/campaign-api";
import {
  acknowledgeCharacterDraft,
  clearCharacterDraft,
  holdCharacterDraft,
  type CharacterDraft,
  readCharacterDraft,
  sameDocument,
  writeCharacterDraft,
} from "../lib/character-drafts";
import { characterLibraryChanged } from "../lib/character-library";
import {
  campaignEffectsSchema,
  loadStoredSheet,
  useCampaignSheetUpdates,
  type StoredSheetSnapshot,
} from "../lib/campaign-sheet-updates";

const connectionMessages = {
  connecting: "Connecting for live updates…",
  live: "Live updates",
  polling: "Checking for updates periodically",
  offline: "Connection lost. Showing the last available sheet.",
  unavailable:
    "Live access is unavailable. Sign in again or ask your GM to check the campaign server.",
};

export function CampaignSaveControls({
  initial,
  rulesPackages,
  character,
  onEffectsChanged,
  onSheetChanged,
  onReadyRevisionChange,
  paused,
}: {
  rulesPackages: RulesPackages;
  initial: StoredSheetSnapshot;
  character: StoredCharacter;
  onEffectsChanged: (effects: StoredSheetSnapshot["effects"]) => void;
  onSheetChanged: (character: StoredCharacter) => void;
  onReadyRevisionChange: (revision: number | undefined) => void;
  paused: boolean;
}) {
  const [saved, setSaved] = useState(initial);
  const [draftReady, setDraftReady] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [staleDraft, setStaleDraft] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [retry, setRetry] = useState(0);
  const [blockedDocument, setBlockedDocument] = useState<StoredCharacter>();
  const [error, setError] = useState("");
  const dirty = !sameDocument(saved.character, character);
  const inCampaign = saved.path.startsWith("/api/campaigns/");
  const currentCharacter = useRef(character);
  const saving = useRef(false);
  const cachedDraft = useRef<CharacterDraft | undefined>(undefined);
  const { latest, connection } = useCampaignSheetUpdates(initial, !paused);
  const newer = latest && latest.revision > saved.revision ? latest : undefined;
  const online = connection !== "offline" && connection !== "unavailable";
  const readyRevision =
    draftReady && !dirty && !busy && !newer && !paused && online ? saved.revision : undefined;

  useEffect(() => {
    onReadyRevisionChange(readyRevision);
  }, [onReadyRevisionChange, readyRevision]);

  useEffect(() => {
    currentCharacter.current = character;
  }, [character]);

  useEffect(() => {
    const lifetime = new AbortController();
    holdCharacterDraft(initial, lifetime.signal);
    try {
      const draft = readCharacterDraft(initial);
      cachedDraft.current = draft;
      if (
        draft &&
        sameSystem(initial.character, draft.character) &&
        draft.character.id === initial.character.id
      ) {
        if (sameDocument(initial.character, draft.character)) clearCharacterDraft(initial);
        else {
          if (draft.expectedRevision !== initial.revision) setStaleDraft(draft.expectedRevision);
          onSheetChanged(readStoredCharacter(draft.character, rulesPackages));
        }
      }
    } catch {
      setStorageError(true);
    } finally {
      setDraftReady(true);
    }
    return () => {
      lifetime.abort();
    };
  }, [initial, onSheetChanged, rulesPackages]);

  useEffect(() => {
    if (!newer || busy || (dirty && !sameDocument(newer.character, character))) return;
    setSaved(newer);
    if (!dirty) onSheetChanged(newer.character);
    onEffectsChanged(newer.effects);
    setConflict(false);
    setStaleDraft(undefined);
    setError("");
  }, [newer, character, dirty, busy, onSheetChanged, onEffectsChanged]);

  useEffect(() => {
    if (!draftReady || paused) return;
    try {
      if (dirty) {
        const draft = {
          expectedRevision: staleDraft ?? saved.revision,
          character,
        };
        writeCharacterDraft(initial, draft);
        cachedDraft.current = draft;
      } else if (!busy && cachedDraft.current) {
        acknowledgeCharacterDraft(initial, cachedDraft.current);
        cachedDraft.current = undefined;
      }
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }, [busy, character, dirty, draftReady, initial, paused, saved.revision, staleDraft]);

  useEffect(() => {
    if (!dirty || !storageError) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", guard);
    return () => {
      window.removeEventListener("beforeunload", guard);
    };
  }, [dirty, storageError]);

  const canSave =
    draftReady &&
    dirty &&
    !busy &&
    !conflict &&
    !newer &&
    staleDraft === undefined &&
    !paused &&
    online;

  const save = useCallback(async () => {
    if (!canSave || saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    const sent = { expectedRevision: saved.revision, character };
    try {
      const result = z
        .object({ revision: z.number().int().positive(), effects: campaignEffectsSchema })
        .parse(
          await campaignRequest(
            saved.path,
            { ...sent, expectedViewer: saved.viewerId },
            AbortSignal.timeout(8000),
          ),
        );
      setSaved({ ...saved, character, ...result });
      onEffectsChanged(result.effects);
      setRetry(0);
      try {
        acknowledgeCharacterDraft(saved, sent);
      } catch {
        setStorageError(true);
      }
      if (saved.character.name !== character.name) characterLibraryChanged();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) {
        const remote = await loadStoredSheet(
          saved.path,
          saved.bundleDigest,
          AbortSignal.timeout(5000),
        ).catch(() => undefined);
        if (remote?.viewerId === saved.viewerId && sameDocument(remote.character, character)) {
          setSaved(remote);
          onEffectsChanged(remote.effects);
          return;
        }
        setConflict(true);
      } else if (cause instanceof ApiError && cause.status < 500) {
        setBlockedDocument(character);
      } else {
        setRetry((count) => count + 1);
      }
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Connection lost while saving. Retrying automatically.",
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }, [canSave, character, onEffectsChanged, saved]);

  useEffect(() => {
    if (!canSave || blockedDocument === character) return;
    const timer = window.setTimeout(() => void save(), retry ? 5000 : 900);
    return () => {
      window.clearTimeout(timer);
    };
  }, [blockedDocument, canSave, character, retry, save]);

  async function reload() {
    if (dirty && !window.confirm("Discard your unsaved edits and load the saved sheet?")) return;
    if (saving.current) return;
    setBusy(true);
    setError("");
    try {
      const snapshot = await loadStoredSheet(saved.path, saved.bundleDigest);
      if (snapshot.viewerId !== saved.viewerId)
        throw new ApiError(401, "The signed-in account changed.");
      if (currentCharacter.current !== character) {
        setError("The draft changed while loading. Reload again to discard it.");
        return;
      }
      setSaved(snapshot);
      onSheetChanged(snapshot.character);
      onEffectsChanged(snapshot.effects);
      setConflict(false);
      setStaleDraft(undefined);
      setRetry(0);
      setBlockedDocument(undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the saved sheet.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <span role="status">
        {(dirty && (newer || staleDraft !== undefined)
          ? `The server has revision ${String(newer?.revision ?? saved.revision)}. Export your draft or reload the saved sheet.`
          : error) ||
          `Revision ${String(saved.revision)} · ${dirty ? "Waiting to sync" : inCampaign ? "Saved to campaign" : "Saved to My characters"}`}
      </span>
      {dirty && storageError && (
        <small role="alert">This browser could not store the pending edits.</small>
      )}
      <small role="status">{connectionMessages[connection]}</small>
      <button
        className="button primary"
        type="button"
        disabled={!canSave}
        onClick={() => void save()}
      >
        {busy ? "Saving…" : inCampaign ? "Save to campaign" : "Save character"}
      </button>
      <button
        className="button secondary"
        type="button"
        disabled={busy || paused}
        onClick={() => void reload()}
      >
        Reload saved sheet
      </button>
    </>
  );
}
