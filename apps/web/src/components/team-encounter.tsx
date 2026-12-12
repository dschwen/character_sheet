"use client";

import { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import { teamEncounterStateSchema } from "../../../../packages/system-workflows/encounter.mjs";
import {
  delayedIds,
  delayedParticipantsSchema,
} from "../../../../packages/system-workflows/delayed-initiative.mjs";
import { initiativeBenefitUsesSchema } from "../../../../packages/system-workflows/initiative-benefits.mjs";
import { ApiError, campaignRequest } from "../lib/campaign-api";
import { submitCampaignCommand } from "../lib/campaign-command";
import { useCampaignUpdates } from "../lib/campaign-updates";
import {
  describeTeamEncounter,
  teamTrackerAnnouncement,
  teamTrackerSchema,
  type TeamActor,
  type TeamCommand,
  type TeamTracker,
} from "../lib/team-encounter-presentation";
import { GeneratedCombatAnnouncement, GeneratedEncounter } from "./generated-encounter";

export function useTeamEncounter(path: string | undefined) {
  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (!path) throw new Error("Open a campaign to use the encounter tracker.");
      return teamTrackerSchema.parse(await campaignRequest(path, undefined, signal));
    },
    [path],
  );
  return { ...useCampaignUpdates(path, -1, load), load };
}

export function TeamEncounterBanner({
  snapshot,
  characterId,
}: {
  snapshot?: TeamTracker | undefined;
  characterId?: string | undefined;
}) {
  return (
    <GeneratedCombatAnnouncement announcement={teamTrackerAnnouncement(snapshot, characterId)} />
  );
}

export function LiveTeamEncounter({ path }: { path: string }) {
  const tracker = useTeamEncounter(path);
  return (
    <>
      <TeamEncounterBanner snapshot={tracker.latest} />
      <TeamEncounter path={path} tracker={tracker} />
    </>
  );
}

export function TeamEncounter({
  path,
  tracker,
  actor,
}: {
  path: string;
  tracker: ReturnType<typeof useTeamEncounter>;
  actor?: TeamActor;
}) {
  const { latest, connection, load } = tracker;
  const [response, setResponse] = useState<TeamTracker>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [excluded, setExcluded] = useState<string[]>([]);
  const [party, setParty] = useState<string[]>([]);
  const [delays, setDelays] = useState<Readonly<Record<string, string>>>({});
  const encounter =
    latest && (!response || latest.revision >= response.revision) ? latest : response;
  const state = encounter?.teamEncounter;
  const activeSlot =
    state?.turn === null || state?.turn === undefined ? undefined : state.slots[state.turn];
  const moved = state ? delayedIds(state, encounter.delayedParticipants) : [];
  const assigned = activeSlot?.party.filter((id) => !moved.includes(id)).join(",") ?? "";

  useEffect(() => {
    setParty(assigned ? assigned.split(",") : []);
  }, [assigned, state?.turn]);

  const locked =
    busy || connection === "offline" || connection === "unavailable" || !encounter?.rulesAvailable;
  const campaignPath = path.replace(/\/encounter$/, "");

  async function send(command: TeamCommand) {
    if (!encounter || locked) return;
    setBusy(true);
    setError("");
    try {
      const result = z
        .object({
          encounter: z.object({
            revision: teamTrackerSchema.shape.revision,
            teamEncounter: teamEncounterStateSchema,
            delayedParticipants: delayedParticipantsSchema.optional(),
            initiativeBenefitUses: initiativeBenefitUsesSchema.optional(),
          }),
        })
        .parse(
          await submitCampaignCommand(campaignPath, {
            ...command,
            requestId: window.crypto.randomUUID(),
          }),
        );
      setResponse({
        ...encounter,
        ...result.encounter,
        initiativeBenefitUses: result.encounter.initiativeBenefitUses,
        delayedParticipants: result.encounter.delayedParticipants,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update the encounter.");
      if (cause instanceof ApiError && cause.status === 409) {
        const current = await load().catch(() => undefined);
        if (current) setResponse(current);
      }
    } finally {
      setBusy(false);
    }
  }

  const presentation = describeTeamEncounter({
    encounter,
    actor,
    locked,
    error,
    connecting: connection === "connecting",
    excluded,
    setExcluded,
    party,
    setParty,
    delays,
    setDelay: (key, value) => {
      setDelays((previous) => ({ ...previous, [key]: value }));
    },
    send,
  });
  return <GeneratedEncounter presentation={presentation} />;
}
