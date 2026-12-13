import { describe, expect, it } from "vitest";
import data from "../../../../packages/content-dc20-0.10/initiative-benefits.json";
import {
  emptyTeamEncounter,
  type TeamEncounterState,
} from "../../../../packages/system-workflows/encounter.mjs";
import {
  availableInitiativeGrants,
  initiativeBenefitsSchema,
  initiativeRollModifiers,
  spendInitiativeGrants,
} from "../../../../packages/system-workflows/initiative-benefits.mjs";

const definition = initiativeBenefitsSchema.parse(data.initiativeBenefits);
const id = "00000000-0000-4000-8000-000000000001";
const pc = "00000000-0000-4000-8000-000000000002";
const target = "00000000-0000-4000-8000-000000000003";
const encounter: TeamEncounterState = {
  ...emptyTeamEncounter(),
  id,
  phase: "turns",
  round: 1,
  participants: [
    { id: pc, name: "Rook", result: { success: true, total: 22, critical: "success" } },
    { id: target, name: "Bramble", result: { success: false, total: 3, critical: "failure" } },
  ],
};

describe("DC20 initiative benefits", () => {
  it("combines the bonus die and advantage with the original roll", () => {
    const grants = availableInitiativeGrants(definition, encounter, undefined, pc);
    expect(grants.map(({ id }) => id)).toEqual(["inspiration", "first-round-advantage"]);
    expect(initiativeRollModifiers(grants, -1)).toEqual({ bonusDice: [6], netAdvantage: 0 });
    expect(initiativeRollModifiers(grants, 1)).toEqual({ bonusDice: [6], netAdvantage: 2 });
  });

  it("spends each grant independently, for only its owner and encounter", () => {
    const inspiration = availableInitiativeGrants(definition, encounter, undefined, pc).slice(0, 1);
    const uses = spendInitiativeGrants(id, undefined, pc, inspiration);
    expect(availableInitiativeGrants(definition, encounter, uses, pc).map(({ id }) => id)).toEqual([
      "first-round-advantage",
    ]);
    const exposure = availableInitiativeGrants(definition, encounter, uses, target);
    expect(exposure.map(({ id }) => id)).toEqual(["first-incoming-attack"]);
    const both = spendInitiativeGrants(id, uses, target, exposure);
    expect(availableInitiativeGrants(definition, encounter, both, target)).toHaveLength(0);
    expect(
      availableInitiativeGrants(definition, { ...encounter, id: target }, both, pc),
    ).toHaveLength(2);
  });

  it("expires first-round grants before later turns and inspiration when combat ends", () => {
    const secondRound = { ...encounter, round: 2 };
    expect(
      availableInitiativeGrants(definition, secondRound, undefined, pc).map(({ id }) => id),
    ).toEqual(["inspiration"]);
    expect(availableInitiativeGrants(definition, secondRound, undefined, target)).toHaveLength(0);
    expect(availableInitiativeGrants(definition, emptyTeamEncounter(), undefined, pc)).toHaveLength(
      0,
    );
  });
});
