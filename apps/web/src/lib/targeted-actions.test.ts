import { describe, expect, it } from "vitest";
import data from "../../../../packages/content-dc20-0.10/targeted-actions.json";
import massHealData from "../../../../packages/content-dc20-0.10/mass-heal.json";
import {
  loadSheetTargetedActions,
  proposeSheetTargetedAction,
} from "../../../../packages/system-workflows/targeted-actions.mjs";
import {
  dc20CreationPackage,
  dc20SheetDefinition,
  dc20SheetInputs,
  makeDc20Character,
} from "./dc20.mjs";

const definition = dc20SheetDefinition;
const heal = loadSheetTargetedActions(data, definition).actions[0];
const defaults = dc20CreationPackage.creation.defaults;
const caster = makeDc20Character("Angel", { ...defaults, className: "Cleric" });
const patient = makeDc20Character("River", defaults);

function propose(die: number, action = 4, health = 0) {
  if (!heal) throw new Error("Missing Heal definition.");
  return proposeSheetTargetedAction(
    heal,
    definition,
    dc20SheetInputs({ ...caster, state: { ...caster.state, action } }),
    [dc20SheetInputs({ ...patient, state: { ...patient.state, health } })],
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
    expect(propose(20, 4, patient.state.health - 1)?.healing).toEqual([1]);
    expect(propose(20, 0)).toBeUndefined();
    expect(propose(20, 4, patient.state.health)).toBeUndefined();
  });

  it("rolls Mass Heal once for all targets and caps each target independently", () => {
    const [massHeal] = loadSheetTargetedActions(massHealData, definition).actions;
    if (!massHeal) throw new Error("Missing Mass Heal definition.");
    const wounded = dc20SheetInputs({ ...patient, state: { ...patient.state, health: 1 } });
    const grazed = dc20SheetInputs({
      ...patient,
      state: { ...patient.state, health: patient.state.health - 1 },
    });
    let throws = 0;
    const result = proposeSheetTargetedAction(
      massHeal,
      definition,
      dc20SheetInputs(caster),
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
      proposeSheetTargetedAction(massHeal, definition, dc20SheetInputs(caster), [wounded], () => 1),
    ).toMatchObject({ healing: [1] });
  });
});
