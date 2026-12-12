"use client";

import { useCallback, useState } from "react";
import { z } from "zod";
import { submitCampaignCommand } from "../lib/campaign-command";
import { ApiError, campaignRequest } from "../lib/campaign-api";
import { useCampaignUpdates } from "../lib/campaign-updates";

import {
  descendingAnnouncement,
  descendingEncounterSchema as encounterSchema,
  describeDescendingEncounter,
  type DescendingOperation,
} from "../lib/descending-encounter-presentation";
import { GeneratedCombatAnnouncement, GeneratedEncounter } from "./generated-encounter";

export function useCampaignEncounter(path?: string) {
  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (!path) throw new Error("Open a campaign to use the initiative tracker.");
      return encounterSchema.parse(await campaignRequest(path, undefined, signal));
    },
    [path],
  );
  return { ...useCampaignUpdates(path, -1, load), load };
}

export function CampaignCombatBanner({
  encounter,
  characterId,
  onRoll,
  rollDisabled,
  onView,
}: {
  encounter: ReturnType<typeof useCampaignEncounter>["latest"];
  characterId?: string;
  onRoll?: (() => void) | undefined;
  rollDisabled?: boolean;
  onView?: () => void;
}) {
  return (
    <GeneratedCombatAnnouncement
      announcement={descendingAnnouncement(encounter, characterId, onRoll, rollDisabled, onView)}
    />
  );
}

export function LiveCampaignEncounter({ path }: { path: string }) {
  const tracker = useCampaignEncounter(path);
  return (
    <>
      <CampaignCombatBanner encounter={tracker.latest} />
      <CampaignEncounter path={path} tracker={tracker} />
    </>
  );
}

export function CampaignEncounter({
  path,
  tracker,
}: {
  path: string;
  tracker: ReturnType<typeof useCampaignEncounter>;
}) {
  const { latest, connection, load } = tracker;
  const [lastMutation, setLastMutation] = useState<z.infer<typeof encounterSchema>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [combatant, setCombatant] = useState("");
  const [addRevision, setAddRevision] = useState(0);
  const encounter =
    latest && (!lastMutation || latest.revision >= lastMutation.revision) ? latest : lastMutation;
  const locked =
    busy || !encounter?.rulesAvailable || connection === "offline" || connection === "unavailable";

  async function update(operation: DescendingOperation) {
    if (!encounter || locked) return;
    setBusy(true);
    setError("");
    try {
      const result = z
        .object({
          encounter: encounterSchema.omit({
            canManage: true,
            rulesAvailable: true,
            characters: true,
          }),
        })
        .parse(
          await submitCampaignCommand(path.replace(/\/encounter$/, ""), {
            actionId: "update-encounter",
            requestId: window.crypto.randomUUID(),
            encounterRevision: encounter.revision,
            inputs: { operation },
          }),
        );
      setLastMutation({ ...encounter, ...result.encounter });
      if (operation.action === "add" || operation.action === "add-npc") {
        setCombatant("");
        setAddRevision((revision) => revision + 1);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update initiative.");
      if (cause instanceof ApiError && cause.status === 409) {
        const current = await load().catch(() => undefined);
        if (current) setLastMutation(current);
      }
    } finally {
      setBusy(false);
    }
  }

  const presentation = describeDescendingEncounter({
    encounter,
    locked,
    error,
    connecting: connection === "connecting",
    combatant,
    setCombatant,
    addRevision,
    update,
  });
  return <GeneratedEncounter presentation={presentation} />;
}
