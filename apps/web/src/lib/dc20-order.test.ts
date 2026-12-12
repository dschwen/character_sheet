import { describe, expect, it } from "vitest";
import { evaluateSheet, proposeSheetAction } from "../../../../packages/system-workflows/sheet.mjs";
import { dc20CreationPackage } from "./dc20.mjs";
import { dc20EquipmentKit, makeEquippedDc20Character } from "./dc20-equipment.mjs";
import {
  dc20OrderedSheetDefinition,
  dc20OrderedSheetInputs,
  makeOrderedDc20Character,
  orderedDc20CharacterSchema,
} from "./dc20-order.mjs";

const build = { ...dc20CreationPackage.creation.defaults, className: "Cleric" };
const kit = dc20EquipmentKit(build);
if (!kit) throw new Error("Expected Cleric starting equipment.");
const order = {
  divineDamage: "Radiant",
  first: { domain: "magic", tag: "Fire", spell: "dc20.spell.fireball" },
  second: { domain: "magic", tag: "Healing", spell: "dc20.spell.heal" },
};
const spells = ["mass-heal", "bless", "light", "fire-bolt"].map((id) => "dc20.spell." + id);

describe("DC20 Cleric Order", () => {
  it("learns two distinct tagged spells from repeatable Magic domains and preserves spent Mana", () => {
    const older = makeEquippedDc20Character("Aster", build);
    expect(orderedDc20CharacterSchema.parse(older)).toEqual(older);
    older.state.mana = 4;
    const character = makeOrderedDc20Character("Aster", { ...build, spells, order }, older);
    const inputs = dc20OrderedSheetInputs(character);
    const sheet = evaluateSheet(dc20OrderedSheetDefinition, inputs);
    expect(inputs.build.spells).toEqual([...spells, "dc20.spell.fireball", "dc20.spell.heal"]);
    expect(sheet.resources.mana?.max).toBe(8);
    expect(character.state.mana).toBe(6);
    const rest = dc20OrderedSheetDefinition.actions["finish-long-rest"];
    if (!rest) throw new Error("Expected Long Rest action.");
    expect(proposeSheetAction(sheet, rest)).toMatchObject({ changes: { mana: 8 } });
    for (const invalid of [
      { ...character.build, spells: [...spells.slice(0, 3), "dc20.spell.heal"] },
      {
        ...character.build,
        order: { ...order, second: { ...order.second, spell: "dc20.spell.light" } },
      },
      {
        ...character.build,
        order: { ...order, first: { domain: "life" }, second: { domain: "life" } },
      },
      { ...character.build, order: { ...order, divineDamage: "True" } },
    ])
      expect(orderedDc20CharacterSchema.safeParse({ ...character, build: invalid }).success).toBe(
        false,
      );
  });

  it("gives Peace the heavy gear options and validates maneuvers by domain", () => {
    const character = makeOrderedDc20Character("Aster", {
      ...build,
      equipment: {
        ...kit.defaults,
        armor: "deflecting-heavy",
        arsenal: { ...kit.defaults.arsenal, third: "tower-shield" },
        held: ["first", "third"],
      },
      order: {
        divineDamage: "Fire",
        first: { domain: "war", maneuver: "cleave" },
        second: { domain: "peace", maneuver: "parry" },
      },
    });
    const sheet = evaluateSheet(dc20OrderedSheetDefinition, dc20OrderedSheetInputs(character));
    expect(sheet.read("facts.precision")).toBe(15);
    expect(sheet.read("facts.area")).toBe(14);
    expect(sheet.read("facts.speed")).toBe(3);
    const previous = character.build.order;
    expect(
      orderedDc20CharacterSchema.safeParse({
        ...character,
        build: { ...character.build, order: { ...previous, second: { domain: "life" } } },
      }).success,
    ).toBe(false);
    expect(
      orderedDc20CharacterSchema.safeParse({
        ...character,
        build: {
          ...character.build,
          order: { ...previous, second: { domain: "peace", maneuver: "cleave" } },
        },
      }).success,
    ).toBe(false);
  });

  it("adds Knowledge skill points and removes the Adept limit cost for Knowledge Trades", () => {
    const choices = {
      ...build,
      skills: ["Athletics", "Awareness", "Insight", "Investigation", "Medicine", "Survival"],
      trades: [
        { name: "Arcana", rank: 2 },
        { name: "History", rank: 1 },
      ],
      order: {
        divineDamage: "Radiant",
        first: { domain: "knowledge" },
        second: { domain: "life" },
      },
    };
    const character = makeOrderedDc20Character("Aster", choices);
    expect(character.build.skills).toHaveLength(6);
    expect(
      orderedDc20CharacterSchema.safeParse({
        ...character,
        build: {
          ...character.build,
          trades: [
            { name: "Blacksmithing", rank: 2 },
            { name: "History", rank: 1 },
          ],
        },
      }).success,
    ).toBe(false);
  });
});
