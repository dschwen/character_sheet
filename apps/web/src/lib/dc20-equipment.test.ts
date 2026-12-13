import { describe, expect, it } from "vitest";
import { evaluateSheet, proposeSheetAction } from "../../../../packages/system-workflows/sheet.mjs";
import { proposeAttack, resolveAttack } from "../../../../packages/system-workflows/attacks.mjs";
import { installedSystem, type SystemCharacter } from "./system-packages.mjs";

const rules = installedSystem("dc20").rules("8");
const { sheetDefinition, attack } = rules;
if (!attack) throw new Error("Missing the weapon attack.");
const build = { ...rules.creation.defaults, className: "Cleric" };
const kit = {
  arsenal: { first: "short-sword", second: "orb", third: "buckler" },
  armor: "defensive",
  tools: "herbalist",
  held: ["first", "second"],
};
const propose = (
  document: SystemCharacter,
  input: { slot: string; defense: number; advantage: number },
) => proposeAttack(attack, sheetDefinition, rules.sheetInputs(document), input);
const character = rules.makeCharacter("Aster", { ...build, equipment: kit });

describe("DC20 equipment", () => {
  it("derives defenses and Spell Checks from armor and the held slots", () => {
    const evaluate = (document: typeof character) =>
      evaluateSheet(sheetDefinition, rules.sheetInputs(document));
    const original = evaluate(character);
    expect(original.read("facts.precision")).toBe(12);
    expect(original.read("facts.area")).toBe(13);
    const spell = sheetDefinition.actions.spell;
    if (!spell) throw new Error("Missing Spell Check.");
    expect(proposeSheetAction(original, spell)).toMatchObject({ modifier: 5 });
    const switchHands = rules.makeCharacter(
      "Aster",
      {
        ...build,
        equipment: { ...kit, held: ["first", "third"] },
      },
      character,
    );
    expect(evaluate(switchHands).read("facts.precision")).toBe(13);
    expect(proposeSheetAction(evaluate(switchHands), spell)).toMatchObject({ modifier: 4 });
    const old = installedSystem("dc20").rules("1").makeCharacter("Legacy", build);
    expect(rules.schema.parse(old)).toEqual(old);
  });

  it("rejects invalid gear and duplicate held slots", () => {
    for (const equipment of [
      { ...kit, armor: "orb" },
      { ...kit, held: ["first", "first"] },
      { ...kit, arsenal: { ...kit.arsenal, third: "tower-shield" } },
    ]) {
      expect(
        rules.schema.safeParse({
          ...character,
          build: { ...character.build, equipment },
        }).success,
      ).toBe(false);
    }
  });

  it("spends one AP and computes Impact, critical hits, and critical misses", () => {
    const input = { slot: "first", defense: 13, advantage: 1 };
    const proposal = propose(character, input);
    if (!proposal) throw new Error("The held sword should be usable.");
    expect(proposal.changes).toEqual({ action: 3 });
    expect(resolveAttack(proposal, [8, 9]).detail).toContain("Hit · 1 slashing damage");
    expect(resolveAttack(proposal, [8, 14]).detail).toContain("Heavy hit · 3 slashing damage");
    expect(resolveAttack(proposal, [8, 20]).detail).toContain("Critical hit · 6 slashing damage");
    expect(resolveAttack({ ...proposal, defense: 99 }, [8, 20]).detail).toContain(
      "Critical hit · 3 slashing damage",
    );
    expect(resolveAttack({ ...proposal, defense: 1 }, [1, 1]).detail).toContain("Critical miss");
    expect(propose(character, { ...input, slot: "third" })).toBeUndefined();
    expect(
      propose({ ...character, state: { ...character.state, action: 0 } }, input),
    ).toBeUndefined();
  });
});
