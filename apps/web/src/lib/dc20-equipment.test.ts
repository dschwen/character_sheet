import { describe, expect, it } from "vitest";
import { evaluateSheet, proposeSheetAction } from "../../../../packages/system-workflows/sheet.mjs";
import { dc20CreationPackage, makeDc20Character } from "./dc20.mjs";
import {
  dc20EquipmentKit,
  equippedDc20CharacterSchema,
  equippedDc20SheetDefinition,
  equippedDc20SheetInputs,
  makeEquippedDc20Character,
  proposeDc20WeaponAttack,
  resolveDc20WeaponAttack,
} from "./dc20-equipment.mjs";

const build = { ...dc20CreationPackage.creation.defaults, className: "Cleric" };
const kit = dc20EquipmentKit(build);
if (!kit) throw new Error("Missing Cleric equipment.");
const character = makeEquippedDc20Character("Aster", { ...build, equipment: kit.defaults });

describe("DC20 equipment", () => {
  it("derives defenses and Spell Checks from armor and the held slots", () => {
    const evaluate = (document: typeof character) =>
      evaluateSheet(equippedDc20SheetDefinition, equippedDc20SheetInputs(document));
    const original = evaluate(character);
    expect(original.read("facts.precision")).toBe(12);
    expect(original.read("facts.area")).toBe(13);
    const spell = equippedDc20SheetDefinition.actions.spell;
    if (!spell) throw new Error("Missing Spell Check.");
    expect(proposeSheetAction(original, spell)).toMatchObject({ modifier: 5 });
    const switchHands = makeEquippedDc20Character(
      "Aster",
      {
        ...build,
        equipment: { ...kit.defaults, held: ["first", "third"] },
      },
      character,
    );
    expect(evaluate(switchHands).read("facts.precision")).toBe(13);
    expect(proposeSheetAction(evaluate(switchHands), spell)).toMatchObject({ modifier: 4 });
    const old = makeDc20Character("Legacy", build);
    expect(equippedDc20CharacterSchema.parse(old)).toEqual(old);
  });

  it("rejects invalid gear and duplicate held slots", () => {
    for (const equipment of [
      { ...kit.defaults, armor: "orb" },
      { ...kit.defaults, held: ["first", "first"] },
      { ...kit.defaults, arsenal: { ...kit.defaults.arsenal, third: "tower-shield" } },
    ]) {
      expect(
        equippedDc20CharacterSchema.safeParse({
          ...character,
          build: { ...character.build, equipment },
        }).success,
      ).toBe(false);
    }
  });

  it("spends one AP and computes Impact, critical hits, and critical misses", () => {
    const input = { slot: "first", defense: 13, advantage: 1 } as const;
    const proposal = proposeDc20WeaponAttack(character, input);
    if (!proposal) throw new Error("The held sword should be usable.");
    expect(proposal.changes).toEqual({ action: 3 });
    expect(resolveDc20WeaponAttack(proposal, [8, 9]).detail).toContain("Hit · 1 slashing damage");
    expect(resolveDc20WeaponAttack(proposal, [8, 14]).detail).toContain(
      "Heavy hit · 3 slashing damage",
    );
    expect(resolveDc20WeaponAttack(proposal, [8, 20]).detail).toContain(
      "Critical hit · 6 slashing damage",
    );
    expect(resolveDc20WeaponAttack({ ...proposal, defense: 99 }, [8, 20]).detail).toContain(
      "Critical hit · 3 slashing damage",
    );
    expect(resolveDc20WeaponAttack({ ...proposal, defense: 1 }, [1, 1]).detail).toContain(
      "Critical miss",
    );
    expect(proposeDc20WeaponAttack(character, { ...input, slot: "third" })).toBeUndefined();
    expect(
      proposeDc20WeaponAttack({ ...character, state: { ...character.state, action: 0 } }, input),
    ).toBeUndefined();
  });
});
