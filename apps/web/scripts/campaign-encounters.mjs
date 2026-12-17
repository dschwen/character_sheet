import { randomUUID } from "node:crypto";
import { z } from "zod";
import { RequestError } from "./campaign-errors.mjs";
import { removeTeamParticipant } from "../../../packages/system-workflows/encounter.mjs";

export const initiativeScore = z.number().int().min(-99).max(999);
const entryId = z.uuid();
export const encounterOperationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), characterId: entryId, initiative: initiativeScore }),
  z.object({
    action: z.literal("add-npc"),
    name: z.string().trim().min(1).max(80),
    initiative: initiativeScore,
  }),
  z.object({ action: z.literal("initiative"), id: entryId, initiative: initiativeScore }),
  z.object({ action: z.literal("remove"), id: entryId }),
  z.object({ action: z.literal("clear") }),
  z.object({ action: z.literal("start") }),
  z.object({ action: z.literal("next-turn") }),
  z.object({ action: z.literal("end") }),
  z.object({ action: z.literal("pass-round") }),
  z.object({ action: z.literal("set-expiry"), enabled: z.boolean() }),
]);

/** Both initiative policies advance the same opt-in clock on completed rounds. */
export function advanceEffectClock(state, passesRound, enabled, onTick) {
  if (enabled !== undefined) {
    if (enabled && !state.expireStatuses) onTick(state.timedRounds, true);
    state.expireStatuses = enabled;
  }
  if (passesRound && state.expireStatuses) {
    state.timedRounds += 1;
    onTick(state.timedRounds, false);
  }
}

export function loadEncounter(db, id) {
  const row = db
    .prepare("SELECT revision, state FROM campaign_encounters WHERE campaign_id=?")
    .get(id);
  if (!row)
    return {
      revision: 0,
      elapsedRounds: 0,
      timedRounds: 0,
      round: null,
      turn: null,
      expireStatuses: false,
      entries: [],
      actedIds: [],
    };
  const state = JSON.parse(row.state);
  return {
    ...state,
    revision: row.revision,
    entries: state.entries.map((entry, index) => ({ ...entry, order: entry.order ?? index })),
    actedIds:
      state.actedIds ??
      (state.turn === null ? [] : state.entries.slice(0, state.turn).map(({ id }) => id)),
  };
}

export function saveEncounter(db, campaignId, { revision, ...state }) {
  db.prepare(
    `INSERT INTO campaign_encounters VALUES (?,?,?)
    ON CONFLICT(campaign_id) DO UPDATE SET revision=excluded.revision,state=excluded.state`,
  ).run(campaignId, revision + 1, JSON.stringify(state));
  return { ...state, revision: revision + 1 };
}

export function touchEncounter(db, campaignId) {
  const state = loadEncounter(db, campaignId);
  if (state.teamEncounter?.participants.length) {
    const active = new Map(
      db
        .prepare(
          `SELECT c.id,c.name FROM characters c JOIN active_campaign_members m
       ON m.campaign_id=c.campaign_id AND m.user_id=c.owner_id WHERE c.campaign_id=?`,
        )
        .all(campaignId)
        .map(({ id, name }) => [id, name]),
    );
    let team = state.teamEncounter;
    for (const participant of team.participants) {
      if (!active.has(participant.id)) team = removeTeamParticipant(team, participant.id);
    }
    state.teamEncounter = {
      ...team,
      participants: team.participants.map((participant) => ({
        ...participant,
        name: active.get(participant.id) ?? participant.name,
      })),
    };
  }
  saveEncounter(db, campaignId, state);
}

export function removeCharacterFromEncounter(db, campaignId, characterId) {
  const state = loadEncounter(db, campaignId);
  if (state.teamEncounter) {
    const next = removeTeamParticipant(state.teamEncounter, characterId);
    if (next !== state.teamEncounter)
      saveEncounter(db, campaignId, { ...state, teamEncounter: next });
    return;
  }
  const removed = state.entries.find((entry) => entry.characterId === characterId);
  if (!removed) return;
  const current = state.turn === null ? undefined : state.entries[state.turn]?.id;
  state.entries = state.entries.filter(({ id }) => id !== removed.id);
  state.actedIds = state.actedIds.filter((id) => id !== removed.id);
  if (current) {
    const next =
      current === removed.id
        ? state.entries.findIndex(({ id }) => !state.actedIds.includes(id))
        : state.entries.findIndex(({ id }) => id === current);
    state.turn = next < 0 ? null : next;
  }
  saveEncounter(db, campaignId, state);
}

function sortInitiative(state) {
  const currentId = state.turn === null ? undefined : state.entries[state.turn]?.id;
  state.entries.sort((a, b) => b.initiative - a.initiative || a.order - b.order);
  if (currentId) state.turn = state.entries.findIndex(({ id }) => id === currentId);
}

function addEntry(state, characterId, name, initiative) {
  if (state.entries.length >= 60)
    throw new RequestError(422, "The initiative tracker holds up to 60 entries.");
  const order = Math.max(-1, ...state.entries.map((entry) => entry.order)) + 1;
  state.entries.push({ id: randomUUID(), characterId, name, initiative, order });
  sortInitiative(state);
}

export function recordInitiative(db, campaignId, characterId, name, score) {
  const state = loadEncounter(db, campaignId);
  const existing = state.entries.find((entry) => entry.characterId === characterId);
  if (existing) return { recorded: false, score: existing.initiative };
  addEntry(state, characterId, name, score);
  saveEncounter(db, campaignId, state);
  return { recorded: true, score };
}

export function updateEncounter(db, campaignId, current, operation, onTick) {
  const state = { ...current };
  const combat = state.round !== null;
  const requiresCombat = operation.action === "next-turn" || operation.action === "end";
  if (requiresCombat && !combat) throw new RequestError(409, "Start combat first.");
  if (combat && ["start", "pass-round", "clear"].includes(operation.action))
    throw new RequestError(409, "End combat before using that control.");
  if (state.turn !== null && ["add", "add-npc", "remove"].includes(operation.action))
    throw new RequestError(
      409,
      "Make manual roster changes before turns begin or after combat ends.",
    );
  let passesRound = false;
  switch (operation.action) {
    case "add":
    case "add-npc": {
      const characterId = operation.action === "add" ? operation.characterId : null;
      const character =
        characterId &&
        db
          .prepare("SELECT name FROM characters WHERE campaign_id=? AND id=?")
          .get(campaignId, characterId);
      if (operation.action === "add" && !character)
        throw new RequestError(404, "Campaign character not found.");
      if (characterId && state.entries.some((entry) => entry.characterId === characterId))
        throw new RequestError(409, "That character is already in initiative.");
      addEntry(
        state,
        characterId,
        operation.action === "add-npc" ? operation.name : character.name,
        operation.initiative,
      );
      break;
    }
    case "initiative":
    case "remove": {
      const entry = state.entries.find(({ id }) => id === operation.id);
      if (!entry) throw new RequestError(404, "Initiative entry not found.");
      if (operation.action === "remove")
        state.entries = state.entries.filter(({ id }) => id !== entry.id);
      else {
        entry.initiative = operation.initiative;
        sortInitiative(state);
      }
      break;
    }
    case "clear": {
      state.entries = [];
      break;
    }
    case "start":
      state.entries = [];
      state.round = 1;
      state.turn = null;
      state.actedIds = [];
      break;
    case "next-turn":
      if (state.turn === null) {
        if (state.entries.length === 0)
          throw new RequestError(422, "Add a combatant before beginning turns.");
        const next = state.entries.findIndex(({ id }) => !state.actedIds.includes(id));
        if (next >= 0) {
          state.turn = next;
          break;
        }
      } else {
        state.actedIds.push(state.entries[state.turn].id);
      }
      state.turn = state.entries.findIndex(({ id }) => !state.actedIds.includes(id));
      if (state.turn === -1) {
        state.turn = 0;
        state.actedIds = [];
        state.round += 1;
        passesRound = true;
      }
      break;
    case "end":
      state.round = null;
      state.turn = null;
      state.actedIds = [];
      break;
    case "pass-round":
      passesRound = true;
      break;
    case "set-expiry":
      // Applied with the shared clock below.
      break;
  }
  if (passesRound) state.elapsedRounds += 1;
  advanceEffectClock(
    state,
    passesRound,
    operation.action === "set-expiry" ? operation.enabled : undefined,
    onTick,
  );
  return saveEncounter(db, campaignId, state);
}
