import { z } from "zod";

const name = z.string().trim().min(1).max(80);
const id = z.string().uuid();
const count = z.number().int().nonnegative().safe();
const score = z.number().int().min(-99).max(999);
const sideSchema = z.enum(["party", "opposition"]);
const fieldSchema = z.object({ label: name, default: count, min: count, max: count }).strict();
export const teamEncounterDefinitionSchema = z
  .object({
    schemaVersion: z.literal(1),
    type: z.literal("alternating-teams"),
    packageVersion: name,
    title: name,
    difficulty: fieldSchema,
    teams: z.object({ party: name, opposition: name }).strict(),
    initiative: z
      .object({
        action: name,
        success: z.enum(["meet-or-exceed", "exceed"]),
        partyThreshold: z
          .object({ numerator: count.positive(), denominator: count.positive() })
          .strict(),
        benefits: z
          .object({
            success: z.string(),
            criticalSuccess: z.string(),
            criticalFailure: z.string(),
          })
          .strict(),
      })
      .strict(),
    sharedPartyTurns: z.enum(["matching-initiative", "none"]),
    resources: z
      .object({ combatStart: name, partyTurnEnd: name, combatEnd: name.optional() })
      .strict(),
  })
  .strict()
  .superRefine(({ difficulty, initiative }, context) => {
    if (difficulty.default < difficulty.min || difficulty.default > difficulty.max)
      context.addIssue({
        code: "custom",
        path: ["difficulty"],
        message: "Default DC is outside its bounds.",
      });
    if (initiative.partyThreshold.numerator > initiative.partyThreshold.denominator)
      context.addIssue({
        code: "custom",
        path: ["initiative", "partyThreshold"],
        message: "Invalid party threshold.",
      });
  });

const resultSchema = z
  .object({
    total: score,
    success: z.boolean(),
    critical: z.enum(["success", "failure"]).optional(),
  })
  .strict();
const participantSchema = z
  .object({
    id,
    name,
    result: resultSchema.optional(),
  })
  .strict();
const slotSchema = z
  .object({
    side: sideSchema,
    party: z.array(id),
    label: z.string().max(80),
  })
  .strict();
export const teamEncounterStateSchema = z
  .object({
    id: id.nullable(),
    phase: z.enum(["idle", "initiative", "turns"]),
    difficulty: count.nullable(),
    participants: z.array(participantSchema),
    firstSide: sideSchema.nullable(),
    slots: z.array(slotSchema),
    turn: count.nullable(),
    round: count.positive().nullable(),
    elapsedRounds: count,
  })
  .strict();

/** @typedef {z.infer<typeof teamEncounterDefinitionSchema>} TeamEncounterDefinition */
/** @typedef {z.infer<typeof teamEncounterStateSchema>} TeamEncounterState */

/** @param {number} [elapsedRounds] @returns {TeamEncounterState} */
export function emptyTeamEncounter(elapsedRounds = 0) {
  return {
    id: null,
    phase: "idle",
    difficulty: null,
    participants: [],
    firstSide: null,
    slots: [],
    turn: null,
    round: null,
    elapsedRounds,
  };
}

/** @param {TeamEncounterDefinition} definition @param {TeamEncounterState} state
 * @param {number} total @param {"success" | "failure" | undefined} [critical] */
export function initiativeOutcome(definition, state, total, critical) {
  if (state.difficulty === null) throw new Error("Set the encounter difficulty first.");
  const success =
    definition.initiative.success === "meet-or-exceed"
      ? total >= state.difficulty
      : total > state.difficulty;
  return { total, success, ...(critical === undefined ? {} : { critical }) };
}

/** @param {TeamEncounterDefinition} definition @param {TeamEncounterState} state @returns {TeamEncounterState} */
export function beginTeamTurns(definition, state) {
  const { numerator, denominator } = definition.initiative.partyThreshold;
  const successful = state.participants.filter(({ result }) => result?.success).length;
  const partyFirst = successful * denominator >= state.participants.length * numerator;
  const firstSide = partyFirst ? "party" : "opposition";
  const otherSide = partyFirst ? "opposition" : "party";
  return {
    ...state,
    phase: "turns",
    firstSide,
    slots: state.participants.flatMap(() => [
      { side: firstSide, party: [], label: "" },
      { side: otherSide, party: [], label: "" },
    ]),
    turn: 0,
    round: 1,
  };
}

/** @param {TeamEncounterState} state */
export function unassignedParty(state) {
  const assigned = new Set(state.slots.flatMap(({ party }) => party));
  return state.participants.filter(({ id }) => !assigned.has(id));
}

/** @param {TeamEncounterState} state @returns {TeamEncounterState} */
export function advanceTeamTurn(state) {
  const start = state.turn ?? -1;
  const round = state.round ?? 1;
  const unassigned = unassignedParty(state).length > 0;
  /** @param {number} round @param {number} from */
  const next = (round, from) =>
    state.slots.findIndex(
      (slot, index) =>
        index > from &&
        (slot.side === "party"
          ? slot.party.length > 0 || (round === 1 && unassigned)
          : !!slot.label || round === 1),
    );
  const turn = next(round, start);
  if (turn >= 0) return { ...state, turn };
  const wrapped = next(round + 1, -1);
  return wrapped < 0
    ? emptyTeamEncounter(state.elapsedRounds + 1)
    : {
        ...state,
        turn: wrapped,
        round: round + 1,
        elapsedRounds: state.elapsedRounds + 1,
      };
}

/** @param {TeamEncounterState} state @param {string} id @returns {TeamEncounterState} */
export function removeTeamParticipant(state, id) {
  if (!state.participants.some((participant) => participant.id === id)) return state;
  const participants = state.participants.filter((participant) => participant.id !== id);
  return participants.length === 0
    ? emptyTeamEncounter(state.elapsedRounds)
    : {
        ...state,
        participants,
        slots: state.slots.map((slot) => ({
          ...slot,
          party: slot.party.filter((member) => member !== id),
        })),
      };
}
