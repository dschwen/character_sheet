import { describe, expect, it } from "vitest";
import content from "../../../../packages/content-dc20-0.10/delayed-initiative.json";
import {
  activeTurnNeedsParty,
  delayOptions,
  delayedInitiativeSchema,
  delayTeamTurn,
} from "../../../../packages/system-workflows/delayed-initiative.mjs";
import {
  emptyTeamEncounter,
  type TeamEncounterState,
} from "../../../../packages/system-workflows/encounter.mjs";

const definition = delayedInitiativeSchema.parse(content.delayedInitiative);
const actor = "00000000-0000-4000-8000-000000000001";
const ally = "00000000-0000-4000-8000-000000000002";
const encounter: TeamEncounterState = {
  ...emptyTeamEncounter(),
  id: "00000000-0000-4000-8000-000000000003",
  phase: "turns",
  round: 2,
  turn: 0,
  slots: [
    { side: "party", party: [actor], label: "" },
    { side: "opposition", party: [], label: "Scouts" },
    { side: "party", party: [ally], label: "" },
    { side: "opposition", party: [], label: "Captain" },
  ],
  participants: [
    { id: actor, name: "Rook", result: { success: true, total: 18 } },
    { id: ally, name: "Bramble", result: { success: true, total: 15 } },
  ],
};

describe("delayed team initiative", () => {
  it("permanently moves a party member into a later party turn", () => {
    const moved = delayTeamTurn(
      definition,
      encounter,
      actor,
      { slot: 2, destination: "party-turn" },
      false,
      undefined,
    );
    expect(moved?.state).toMatchObject({ turn: 1, round: 2 });
    expect(moved?.state.slots[0]?.party).toEqual([]);
    expect(moved?.state.slots[2]?.party).toEqual([ally, actor]);
    expect(encounter.slots[0]?.party).toEqual([actor]);
  });

  it("adds a party turn after the final enemy while keeping an ally's current shared turn active", () => {
    const state = {
      ...encounter,
      slots: encounter.slots.map((slot, index) =>
        index === 0
          ? { ...slot, party: [actor, ally] }
          : index === 2
            ? { ...slot, party: [] }
            : slot,
      ),
    };
    expect(
      delayTeamTurn(
        definition,
        state,
        actor,
        { slot: 3, destination: "after-opposition" },
        false,
        undefined,
      ),
    ).toBeUndefined();
    const moved = delayTeamTurn(
      definition,
      state,
      actor,
      { slot: 3, destination: "after-opposition" },
      true,
      undefined,
    );
    expect(moved?.state.turn).toBe(0);
    expect(moved?.state.slots[0]?.party).toEqual([ally]);
    expect(moved?.state.slots[4]).toMatchObject({ side: "party", party: [actor] });
    expect(delayOptions(definition, state, "unknown", undefined)).toEqual([]);
  });

  it("reserves a delayed arrival without using up a first-round turn for an unassigned PC", () => {
    const state = {
      ...encounter,
      round: 1,
      slots: encounter.slots.map((slot, index) => (index === 2 ? { ...slot, party: [] } : slot)),
    };
    const moved = delayTeamTurn(
      definition,
      state,
      actor,
      { slot: 2, destination: "party-turn" },
      false,
      undefined,
    );
    if (!moved) throw new Error("Expected a delayed party turn");
    const arrival = { ...moved.state, turn: 2 };
    expect(activeTurnNeedsParty(arrival, moved.delayed)).toBe(true);
    expect(delayOptions(definition, arrival, actor, moved.delayed)).toEqual([]);
  });
});
