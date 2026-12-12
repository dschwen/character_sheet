import { useCallback } from "react";
import type { CharacterDocument } from "@dnd/character-model";
import { z } from "zod";
import { ApiError, campaignRequest } from "./campaign-api";
import { targetedActionPresentation } from "../../../../packages/system-workflows/targeted-actions.mjs";
import { useCampaignUpdates } from "./campaign-updates";
import {
  characterRules,
  requireDnd,
  storedCharacterSchema,
  type GameSystemId,
} from "./stored-character";

export const campaignEffectsSchema = z.array(
  z.object({ castId: z.string(), statusId: z.string(), casterName: z.string() }),
);

const snapshotSchema = z.object({
  revision: z.number().int().positive(),
  bundleDigest: z.string(),
  viewerId: z.string(),
  character: storedCharacterSchema,
  effects: campaignEffectsSchema,
  teamEncounter: z.boolean().default(false),
  targetedActions: targetedActionPresentation.array().default([]),
  sheetFeatures: z.array(z.string()).default([]),
});

export type StoredSheetSnapshot = z.infer<typeof snapshotSchema> & { path: string };
export type CampaignSheetSnapshot = StoredSheetSnapshot & { character: CharacterDocument };
export type SheetBundleDigests = Partial<Record<GameSystemId, readonly string[]>>;

export async function loadStoredSheet(
  path: string,
  bundleDigest: string | SheetBundleDigests,
  signal?: AbortSignal,
): Promise<StoredSheetSnapshot> {
  const snapshot = snapshotSchema.parse(await campaignRequest(path, undefined, signal));
  const expected =
    typeof bundleDigest === "string"
      ? [bundleDigest]
      : bundleDigest[characterRules(snapshot.character).systemId];
  if (!expected?.includes(snapshot.bundleDigest))
    throw new ApiError(
      503,
      "This editor uses a different rules build. Reload the page or ask your GM to restore the matching build.",
    );
  return { ...snapshot, path };
}

export async function loadCampaignSheet(
  path: string,
  bundleDigest: string,
  signal?: AbortSignal,
): Promise<CampaignSheetSnapshot> {
  const snapshot = await loadStoredSheet(path, bundleDigest, signal);
  return { ...snapshot, character: requireDnd(snapshot.character) };
}

export function useCampaignSheetUpdates(
  { path, bundleDigest, revision, viewerId }: StoredSheetSnapshot,
  enabled = true,
) {
  const load = useCallback(
    async (signal: AbortSignal) => {
      const snapshot = await loadStoredSheet(path, bundleDigest, signal);
      if (snapshot.viewerId !== viewerId) throw new ApiError(401, "The signed-in account changed.");
      return snapshot;
    },
    [path, bundleDigest, viewerId],
  );
  return useCampaignUpdates(enabled ? path : undefined, revision, load);
}
