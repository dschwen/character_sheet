import { isDeepStrictEqual } from "node:util";
import { applyStateChanges } from "../src/lib/system-packages.mjs";
import { randomInt, randomUUID } from "node:crypto";
import { z } from "zod";
import {
  advanceTeamTurn,
  beginTeamTurns,
  emptyTeamEncounter,
  initiativeOutcome,
  unassignedParty,
} from "../../../packages/system-workflows/encounter.mjs";
import {
  activeTurnNeedsParty,
  delayedIds,
  delayTeamTurn,
} from "../../../packages/system-workflows/delayed-initiative.mjs";
import { resolveCheckRoll } from "../../../packages/system-workflows/check-roll.mjs";
import { updateStatusTimers } from "./campaign-status-timers.mjs";
import {
  advanceEffectClock,
  initiativeScore,
  loadEncounter,
  saveEncounter,
} from "./campaign-encounters.mjs";
import { RequestError } from "./campaign-errors.mjs";
import { appendCampaignRoll } from "./campaign-rolls.mjs";
import {
  readCharacterRule,
  parseRulesCharacter,
  proposeCheck,
  proposeUpdate,
} from "./campaign-rules.mjs";

const id = z.uuid();
const characterIds = z
  .array(id)
  .min(1)
  .max(60)
  .refine((ids) => new Set(ids).size === ids.length, "Choose distinct characters.");
const controls = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("start"), difficulty: z.number().int(), characterIds }).strict(),
  z.object({ operation: z.literal("begin") }).strict(),
  z.object({ operation: z.literal("party"), characterIds }).strict(),
  z
    .object({
      operation: z.literal("opposition"),
      slot: z.number().int().nonnegative(),
      label: z.string().trim().max(80),
    })
    .strict(),
  z.object({ operation: z.literal("next") }).strict(),
  z.object({ operation: z.literal("end") }).strict(),
  z.object({ operation: z.literal("set-expiry"), enabled: z.boolean() }).strict(),
  z.object({ operation: z.literal("pass-round") }).strict(),
]);

function requirePhase(state, phase, message) {
  if (state.phase !== phase) throw new RequestError(409, message);
}

function refreshParty({ db, rules, campaignId }, ids, actionId, turnEndRule) {
  if (!ids.length) return;
  const find = db.prepare("SELECT document FROM characters WHERE campaign_id=? AND id=?");
  const save = db.prepare(
    "UPDATE characters SET document=?,revision=revision+1 WHERE campaign_id=? AND id=?",
  );
  for (const id of ids) {
    const row = find.get(campaignId, id);
    if (!row) continue;
    const { character } = parseRulesCharacter(rules, JSON.parse(row.document));
    const current = turnEndRule
      ? { ...character, state: readCharacterRule(rules, turnEndRule, [], character) }
      : character;
    const changes = proposeUpdate(rules, current, actionId);
    if (!changes)
      throw new RequestError(422, "The encounter could not refresh this character’s resources.");
    const next = parseRulesCharacter(
      rules,
      applyStateChanges(rules.rulesPackage, current, changes),
    ).character;
    if (isDeepStrictEqual(character.state, next.state)) continue;
    save.run(JSON.stringify(next), campaignId, id);
  }
}

function controlEncounter(context) {
  const { db, rules, campaignId, encounter, inputs } = context;
  const definition = rules.encounter;
  const state = encounter.teamEncounter ?? emptyTeamEncounter();
  let next;
  switch (inputs.operation) {
    case "start": {
      requirePhase(state, "idle", "End the current encounter first.");
      if (
        inputs.difficulty < definition.difficulty.min ||
        inputs.difficulty > definition.difficulty.max
      )
        throw new RequestError(422, "Enter an Encounter DC within the allowed range.");
      const roster = new Map(
        db
          .prepare(
            `SELECT c.id,c.name FROM characters c JOIN active_campaign_members m
         ON m.campaign_id=c.campaign_id AND m.user_id=c.owner_id WHERE c.campaign_id=?`,
          )
          .all(campaignId)
          .map(({ id, name }) => [id, name]),
      );
      if (inputs.characterIds.some((id) => !roster.has(id)))
        throw new RequestError(404, "Choose characters from the active campaign roster.");
      next = {
        ...emptyTeamEncounter(state.elapsedRounds),
        id: randomUUID(),
        phase: "initiative",
        difficulty: inputs.difficulty,
        participants: inputs.characterIds.map((id) => ({ id, name: roster.get(id) })),
      };
      break;
    }
    case "begin":
      requirePhase(state, "initiative", "Start initiative before beginning turns.");
      if (state.participants.some(({ result }) => !result))
        throw new RequestError(422, "Record initiative for each participating character first.");
      next = beginTeamTurns(definition, state);
      refreshParty(
        context,
        state.participants.map(({ id }) => id),
        definition.resources.combatStart,
      );
      break;
    case "party": {
      const slot = state.slots[state.turn];
      if (state.phase !== "turns" || state.round !== 1 || slot?.side !== "party")
        throw new RequestError(409, "Assign party members on a party turn in round 1.");
      const locked = slot.party.filter((id) =>
        delayedIds(state, encounter.delayedParticipants).includes(id),
      );
      const available = [
        ...unassignedParty(state),
        ...state.participants.filter(({ id }) => slot.party.includes(id) && !locked.includes(id)),
      ];
      const selected = available.filter(({ id }) => inputs.characterIds.includes(id));
      if (selected.length !== inputs.characterIds.length)
        throw new RequestError(422, "Choose party members without another turn.");
      if (
        selected.length > 1 &&
        (definition.sharedPartyTurns !== "matching-initiative" ||
          new Set(selected.map(({ result }) => result.total)).size !== 1)
      )
        throw new RequestError(
          422,
          "Only party members with matching initiative can share this turn.",
        );
      next = {
        ...state,
        slots: state.slots.map((slot, index) =>
          index === state.turn ? { ...slot, party: [...inputs.characterIds, ...locked] } : slot,
        ),
      };
      break;
    }
    case "opposition":
      requirePhase(state, "turns", "Begin turns before assigning the opposition.");
      if (state.slots[inputs.slot]?.side !== "opposition")
        throw new RequestError(422, "Choose an opposition turn.");
      next = {
        ...state,
        slots: state.slots.map((slot, index) =>
          index === inputs.slot ? { ...slot, label: inputs.label } : slot,
        ),
      };
      break;
    case "next": {
      requirePhase(state, "turns", "Begin turns first.");
      const slot = state.slots[state.turn];
      if (activeTurnNeedsParty(state, encounter.delayedParticipants))
        throw new RequestError(422, "Choose party members for this turn first.");
      if (slot?.side === "party")
        refreshParty(
          context,
          slot.party,
          definition.resources.partyTurnEnd,
          encounter.expireStatuses ? rules.campaign.effectTimers?.turnEnd : undefined,
        );
      next = advanceTeamTurn(state);
      break;
    }
    case "set-expiry":
      if (!rules.campaign.effectTimers)
        throw new RequestError(422, "This encounter has no effect timers.");
      next = state;
      break;
    case "pass-round":
      requirePhase(state, "idle", "Advance the turn order while combat is active.");
      next = { ...state, elapsedRounds: state.elapsedRounds + 1 };
      break;
    case "end":
      if (state.phase === "idle") throw new RequestError(409, "There is no active encounter.");
      if (state.phase === "turns" && definition.resources.combatEnd)
        refreshParty(
          context,
          state.participants.map(({ id }) => id),
          definition.resources.combatEnd,
        );
      next = emptyTeamEncounter(state.elapsedRounds);
      break;
  }
  const updated = { ...encounter, teamEncounter: next };
  if (rules.campaign.effectTimers)
    advanceEffectClock(
      updated,
      next.elapsedRounds > state.elapsedRounds,
      inputs.enabled,
      (round, initial) => updateStatusTimers(db, rules, campaignId, round, initial),
    );
  if (state.id !== next.id) {
    delete updated.delayedParticipants;
    if (next.id && rules.initiativeBenefits)
      updated.initiativeBenefitUses = { encounterId: next.id, byParticipant: {} };
    else delete updated.initiativeBenefitUses;
  }
  return { encounter: saveEncounter(db, campaignId, updated) };
}

function delayTurn({ db, rules, campaignId, encounter, actor, inputs }) {
  const state = encounter.teamEncounter;
  if (!state || state.id !== inputs.encounterId)
    throw new RequestError(409, "This encounter is no longer active.");
  const delayed = delayTeamTurn(
    rules.delayedInitiative,
    state,
    actor.id,
    { slot: inputs.slot, destination: inputs.destination },
    inputs.canSeeEnemy,
    encounter.delayedParticipants,
  );
  if (!delayed) throw new RequestError(422, "Choose a valid later turn during your current turn.");
  return {
    encounter: saveEncounter(db, campaignId, {
      ...encounter,
      teamEncounter: delayed.state,
      delayedParticipants: delayed.delayed,
    }),
  };
}

function applyInitiative(context, roll) {
  const { db, rules, campaignId, actor, inputs, user, command } = context;
  // A roll belongs to the encounter ID. Other players' rolls may advance the revision independently.
  const encounter = context.encounter ?? loadEncounter(db, campaignId);
  const state = encounter.teamEncounter;
  if (!state || state.phase !== "initiative" || (roll && inputs.encounterId !== state.id))
    throw new RequestError(409, "Initiative for this encounter is closed.");
  const participant = state.participants.find(({ id }) => id === actor.id);
  if (!participant) throw new RequestError(404, "This character is outside the encounter.");
  if (roll && participant.result) throw new RequestError(409, "Initiative is already recorded.");
  const definition = rules.encounter;
  let total = inputs.total;
  let critical = inputs.critical;
  if (!roll && critical && !rules.initiativeBenefits)
    throw new RequestError(400, "Natural die overrides require the initiative benefits rules.");
  if (roll) {
    const { character } = parseRulesCharacter(rules, JSON.parse(actor.document));
    const proposal = proposeCheck(rules, character, definition.initiative.action, inputs.advantage);
    if (proposal?.type !== "roll")
      throw new RequestError(422, "This character cannot roll initiative.");
    const { request } = proposal;
    const dice = Array.from({ length: request.diceCount }, () =>
      randomInt(1, request.diceSize + 1),
    );
    const result = resolveCheckRoll(proposal, dice);
    total = result.total;
    critical = result.critical;
    const receipt = appendCampaignRoll(db, campaignId, user, command.requestId, actor.name, {
      label: request.label,
      total,
      expression: `${request.diceCount}d${request.diceSize}`,
      detail: `Kept ${result.kept} from ${dice.join(", ")} · modifier ${proposal.modifier} · DC ${state.difficulty}`,
      dice: [{ size: request.diceSize, values: dice }],
    });
    if (!receipt) throw new RequestError(409, "This request ID was already used for a roll.");
  }
  const result = initiativeOutcome(definition, state, total, critical);
  const teamEncounter = {
    ...state,
    participants: state.participants.map((participant) =>
      participant.id === actor.id ? { ...participant, result } : participant,
    ),
  };
  return { encounter: saveEncounter(db, campaignId, { ...encounter, teamEncounter }) };
}

export const teamEncounterCommands = [
  ["team.control", { gmOnly: true, encounter: true, inputs: controls, apply: controlEncounter }],
  [
    "team.initiative",
    {
      actor: "revision",
      inputs: z
        .object({
          encounterId: id,
          advantage: z.number().int().min(-10).max(10).default(0),
        })
        .strict(),
      apply: (context) => applyInitiative(context, true),
    },
  ],
  [
    "team.set-initiative",
    {
      gmOnly: true,
      actor: "character",
      encounter: true,
      inputs: z
        .object({ total: initiativeScore, critical: z.enum(["success", "failure"]).optional() })
        .strict(),
      apply: (context) => applyInitiative(context, false),
    },
  ],
];

export const delayedTurnCommand = {
  actor: "character",
  encounter: true,
  inputs: z
    .object({
      encounterId: id,
      slot: z.number().int().nonnegative(),
      destination: z.enum(["party-turn", "after-opposition"]),
      canSeeEnemy: z.boolean().default(false),
    })
    .strict(),
  apply: delayTurn,
};
