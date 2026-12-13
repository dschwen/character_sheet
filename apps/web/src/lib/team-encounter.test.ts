import { describe, expect, it } from "vitest";
import encounterData from "../../../../packages/content-dc20-0.10/encounter.json";
import {
  advanceTeamTurn,
  beginTeamTurns,
  emptyTeamEncounter,
  initiativeOutcome,
  removeTeamParticipant,
  teamEncounterDefinitionSchema,
  type TeamEncounterState,
} from "../../../../packages/system-workflows/encounter.mjs";

const definition = teamEncounterDefinitionSchema.parse(encounterData.encounter);
const first = "00000000-0000-4000-8000-000000000001";
const second = "00000000-0000-4000-8000-000000000002";

function withResults(totals: [number, number]): TeamEncounterState {
  const start: TeamEncounterState = {
    ...emptyTeamEncounter(),
    phase: "initiative",
    difficulty: 13,
  };
  return {
    ...start,
    participants: [
      { id: first, name: "Rook", result: initiativeOutcome(definition, start, totals[0]) },
      { id: second, name: "Bramble", result: initiativeOutcome(definition, start, totals[1]) },
    ],
  };
}

describe("alternating team encounters", () => {
  it("starts with the party when exactly half meet the DC and the opposition otherwise", () => {
    for (const [totals, expected] of [
      [
        [13, 12],
        ["party", "opposition", "party", "opposition"],
      ],
      [
        [12, 11],
        ["opposition", "party", "opposition", "party"],
      ],
    ] as const) {
      const turns = beginTeamTurns(definition, withResults([...totals]));
      expect(turns.slots.map(({ side }) => side)).toEqual(expected);
      expect(turns.firstSide).toBe(expected[0]);
    }
  });

  it("skips an unused slot in later rounds and preserves assigned party order", () => {
    const turns = beginTeamTurns(definition, withResults([14, 13]));
    turns.slots[0]?.party.push(second);
    turns.slots[2]?.party.push(first);
    const next = advanceTeamTurn({ ...turns, turn: 3 });
    expect(next).toMatchObject({ round: 2, elapsedRounds: 1, turn: 0 });
    expect(advanceTeamTurn(next)).toMatchObject({ round: 2, turn: 2 });
  });

  it("removes a departing character from saved slots and closes an empty encounter", () => {
    const turns = beginTeamTurns(definition, withResults([14, 14]));
    turns.slots[0]?.party.push(first, second);
    const remaining = removeTeamParticipant(turns, first);
    expect(remaining.slots[0]?.party).toEqual([second]);
    expect(remaining.participants.map(({ id }) => id)).toEqual([second]);
    expect(removeTeamParticipant(remaining, second)).toEqual(emptyTeamEncounter());
  });
});
