import { z } from "zod";
import { loadEncounter } from "./campaign-encounters.mjs";
import { RequestError } from "./campaign-errors.mjs";

/** @param {import("../../../packages/system-workflows/targeted-actions.mjs").ActionTiming} [timing] */
export function timingInput(timing) {
  if (!timing) return {};
  const ids = timing.options.map(({ id }) => id);
  return { [timing.input]: z.enum(ids).default(ids[0]) };
}

export function requireActiveTurn({ db, campaignId, actor }, message) {
  const encounter = loadEncounter(db, campaignId).teamEncounter;
  if (encounter?.phase !== "turns" || !encounter.participants.some(({ id }) => id === actor.id))
    return;
  const slot = encounter.slots[encounter.turn];
  if (slot?.side !== "party" || !slot.party.includes(actor.id))
    throw new RequestError(409, message);
}

/** Actions limited to downtime are unavailable from initiative through the last turn. */
export function requireOutsideCombat({ db, campaignId, actor }) {
  const state = loadEncounter(db, campaignId);
  const team = state.teamEncounter;
  if (
    state.round !== null ||
    (team && team.phase !== "idle" && team.participants.some((entry) => entry.id === actor.id))
  )
    throw new RequestError(409, "Finish combat before using this action.");
}

/** Checks the chosen timing and returns the resources it already paid for. */
export function resolveTiming(context, timing) {
  const option = timing?.options.find(({ id }) => id === context.inputs[timing.input]);
  if (option?.activeTurn)
    requireActiveTurn(
      context,
      "Wait for this character’s turn, or choose a Reaction or Held Action.",
    );
  return option?.prepaid ?? [];
}
