import { z } from "zod";
import { advanceTeamTurn, unassignedParty } from "./encounter.mjs";

const destination = z.enum(["party-turn", "after-opposition"]);
export const delayedInitiativeSchema = z
  .object({
    schemaVersion: z.literal(1),
    packageVersion: z.string().min(1),
    label: z.string().min(1),
    destinations: z
      .array(destination)
      .min(1)
      .max(2)
      .refine(
        (choices) => new Set(choices).size === choices.length,
        "Delay destinations must be unique.",
      ),
    visibilityConfirmation: z.string().min(1),
  })
  .strict();

export const delayedParticipantsSchema = z
  .object({
    encounterId: z.string().uuid(),
    ids: z.array(z.string().uuid()).max(60),
  })
  .strict();

/** @typedef {z.infer<typeof delayedInitiativeSchema>} DelayedInitiative */
/** @typedef {z.infer<typeof delayedParticipantsSchema>} DelayedParticipants */
/** @typedef {import("./encounter.mjs").TeamEncounterState} TeamEncounterState */
/** @typedef {{ slot: number, destination: z.infer<typeof destination> }} DelayOption */

/** @param {TeamEncounterState} state @param {DelayedParticipants | undefined} delayed */
export function delayedIds(state, delayed) {
  return delayed?.encounterId === state.id ? delayed.ids : [];
}

/** @param {TeamEncounterState} state @param {DelayedParticipants | undefined} delayed */
export function activeTurnNeedsParty(state, delayed) {
  const slot = state.turn === null ? undefined : state.slots[state.turn];
  if (state.phase !== "turns" || state.round !== 1 || slot?.side !== "party") return false;
  const moved = delayedIds(state, delayed);
  return slot.party.every((id) => moved.includes(id)) && unassignedParty(state).length > 0;
}

/** @param {DelayedInitiative | undefined} definition @param {TeamEncounterState} state
 * @param {string} actorId @param {DelayedParticipants | undefined} delayed @returns {DelayOption[]} */
export function delayOptions(definition, state, actorId, delayed) {
  const turn = state.turn;
  if (
    !definition ||
    state.phase !== "turns" ||
    turn === null ||
    !state.slots[turn]?.party.includes(actorId) ||
    activeTurnNeedsParty(state, delayed)
  )
    return [];
  const openPartyTurns = state.round === 1 && unassignedParty(state).length > 0;
  /** @type {DelayOption[]} */
  const options = [];
  for (const [slot, entry] of state.slots.entries()) {
    if (slot <= turn) continue;
    if (
      entry.side === "party" &&
      (entry.party.length > 0 || openPartyTurns) &&
      definition.destinations.includes("party-turn")
    )
      options.push({ slot, destination: "party-turn" });
    if (
      entry.side === "opposition" &&
      entry.label &&
      definition.destinations.includes("after-opposition")
    )
      options.push({ slot, destination: "after-opposition" });
  }
  return options;
}

/** @param {DelayedInitiative} definition @param {TeamEncounterState} state @param {string} actorId
 * @param {DelayOption} choice @param {boolean} canSeeEnemy @param {DelayedParticipants | undefined} delayed
 * @returns {{ state: TeamEncounterState, delayed: DelayedParticipants } | undefined} */
export function delayTeamTurn(definition, state, actorId, choice, canSeeEnemy, delayed) {
  const turn = state.turn;
  if (
    turn === null ||
    !state.id ||
    (choice.destination === "after-opposition" && !canSeeEnemy) ||
    !delayOptions(definition, state, actorId, delayed).some(
      ({ slot, destination }) => slot === choice.slot && destination === choice.destination,
    )
  )
    return undefined;
  const slots = state.slots.map((entry, index) =>
    index === turn ? { ...entry, party: entry.party.filter((id) => id !== actorId) } : entry,
  );
  const target = choice.slot + (choice.destination === "after-opposition" ? 1 : 0);
  const destination = slots[target];
  if (destination?.side === "party") {
    slots[target] = { ...destination, party: [...destination.party, actorId] };
  } else {
    slots.splice(target, 0, { side: "party", party: [actorId], label: "" });
  }
  const updated = { ...state, slots };
  return {
    state: slots[turn]?.party.length ? updated : advanceTeamTurn(updated),
    delayed: { encounterId: state.id, ids: [...new Set([...delayedIds(state, delayed), actorId])] },
  };
}
