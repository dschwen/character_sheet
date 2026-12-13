import { describe, expect, it } from "vitest";
import { proposeSheetTargetedAction } from "../../../../packages/system-workflows/targeted-actions.mjs";
import { installedSystem } from "./system-packages.mjs";

const rules = installedSystem("dc20").rules();
const { sheetDefinition: definition, sheetInputs } = rules;
const { defaults } = rules.creation;
const [heal, massHeal] = rules.sheetTargetedActions ?? [];
const caster = rules.makeCharacter("Angel", {
  ...defaults,
  className: "Cleric",
  spells: ["heal", "mass-heal", "bless", "light"].map((id) => "dc20.spell." + id),
});
const patient = rules.makeCharacter("River", defaults);

function propose(die: number, action = 4, health = 0) {
  if (!heal) throw new Error("Missing Heal definition.");
  return proposeSheetTargetedAction(
    heal,
    definition,
    sheetInputs({ ...caster, state: { ...caster.state, action } }),
    [sheetInputs({ ...patient, state: { ...patient.state, health } })],
    () => die,
  );
}

describe("DC20 targeted healing", () => {
  it("spends AP and MP using the base cast and resolves the Spell Check outcomes", () => {
    expect(propose(1)).toMatchObject({ cost: { action: 3, mana: 5 }, healing: [2] });
    expect(propose(11)).toMatchObject({ result: { total: 15 }, healing: [3] });
    expect(propose(16)).toMatchObject({ result: { total: 20 }, healing: [4] });
    expect(propose(20)).toMatchObject({ result: { critical: "success" }, healing: [6] });
  });

  it("caps healing and rejects insufficient points or a target already at full HP", () => {
    expect(propose(20, 4, (patient.state.health ?? 0) - 1)?.healing).toEqual([1]);
    expect(propose(20, 0)).toBeUndefined();
    expect(propose(20, 4, patient.state.health ?? 0)).toBeUndefined();
  });

  it("rolls Mass Heal once for all targets and caps each target independently", () => {
    if (!massHeal) throw new Error("Missing Mass Heal definition.");
    const wounded = sheetInputs({ ...patient, state: { ...patient.state, health: 1 } });
    const grazed = sheetInputs({
      ...patient,
      state: { ...patient.state, health: (patient.state.health ?? 0) - 1 },
    });
    let throws = 0;
    const result = proposeSheetTargetedAction(
      massHeal,
      definition,
      sheetInputs(caster),
      [wounded, grazed],
      () => {
        throws += 1;
        return 20;
      },
    );
    expect(throws).toBe(1);
    expect(result).toMatchObject({
      cost: { action: 2, mana: 5 },
      healing: [3, 1],
      result: { total: 24, critical: "success" },
    });
    expect(
      proposeSheetTargetedAction(massHeal, definition, sheetInputs(caster), [wounded], () => 1),
    ).toMatchObject({ healing: [1] });
  });
});
