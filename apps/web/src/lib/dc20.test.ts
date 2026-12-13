import { describe, expect, it } from "vitest";
import { evaluateCreation } from "../../../../packages/system-workflows/creation.mjs";
import {
  evaluateSheet,
  proposeSheetAction,
  resolveSheetRoll,
} from "../../../../packages/system-workflows/sheet.mjs";
import { buildSchema } from "../../../../packages/system-workflows/document.mjs";
import { installedSystem } from "./system-packages.mjs";

const rules = installedSystem("dc20").rules("1");
const loadouts = installedSystem("dc20").rules("7");
const { sheetDefinition, sheetInputs, creation } = rules;
const builds = buildSchema(creation);

const build = {
  level: 1,
  className: "Champion",
  ancestries: ["Human"],
  method: "standard",
  attributes: { Might: 3, Agility: 1, Intelligence: 0, Charisma: 0 },
  skills: ["Athletics"],
  skillConversions: 1,
  tradeConversions: 1,
  bonuses: { health: 0, precision: 0, area: 0, speed: 0, stamina: 0, mana: 0 },
  notes: "",
} as const;

describe("DC20 Beta 0.10", () => {
  it("accepts four distinct Divine spells for a Cleric and preserves legacy builds", () => {
    const legacy = {
      ...creation.defaults,
      className: "Cleric",
    };
    const spells = ["heal", "mass-heal", "bless", "light"].map((id) => `dc20.spell.${id}`);
    const character = loadouts.makeCharacter("Aster", { ...legacy, spells });
    expect(character.build.spells).toEqual(spells);
    expect(
      loadouts.schema.safeParse({
        ...character,
        build: { ...character.build, spells: spells.slice(1) },
      }).success,
    ).toBe(false);
    for (const illegal of [spells[0], "dc20.spell.fireball"]) {
      expect(
        loadouts.schema.safeParse({
          ...character,
          build: { ...character.build, spells: [...spells.slice(0, 3), illegal] },
        }).success,
      ).toBe(false);
    }
    const older = loadouts.makeCharacter("Aster", legacy, character);
    expect(older.build).not.toHaveProperty("spells");
    expect(rules.schema.parse(older)).toEqual(older);
    expect(older.state).toEqual(character.state);
  });

  it("uses the class table and core formulas for a starting Champion", () => {
    const parsed = builds.parse(build);
    const view = evaluateSheet(sheetDefinition, sheetInputs({ build: parsed }));
    const expectedFacts = {
      prime: 3,
      combatMastery: 1,
      combatCheck: 4,
      maximumHealth: 11,
      precision: 10,
      area: 12,
      deathThreshold: -4,
      initiative: 2,
      saveDc: 14,
    };
    for (const [id, value] of Object.entries(expectedFacts)) {
      expect(view.read("facts." + id)).toBe(value);
    }
    expect(rules.makeCharacter("Rook", build).state).toEqual({
      health: 11,
      action: 4,
      stamina: 2,
      mana: 0,
      grit: 2,
      rest: 11,
    });
  });

  it("rejects invalid allocations and resource values", () => {
    expect(
      builds.safeParse({ ...build, attributes: { ...build.attributes, Might: 2 } }).success,
    ).toBe(false);
    expect(builds.safeParse({ ...build, skills: ["Athletics", "Athletics"] }).success).toBe(false);
    const { state } = rules.makeCharacter("Rook", build);
    const document = {
      id: "rook",
      name: "Rook",
      system: "dc20",
      edition: "0.10",
      schemaVersion: "0.1.0",
      build,
      state,
    };
    expect(rules.schema.safeParse(document).success).toBe(true);
    expect(rules.schema.safeParse({ ...document, state: { ...state, stamina: 3 } }).success).toBe(
      false,
    );
    expect(
      rules.schema.safeParse({
        ...document,
        build: { ...build, attributes: { ...build.attributes, Might: 2.5 } },
      }).success,
    ).toBe(false);
  });

  it("keeps the appropriate d20 with stacked advantage or disadvantage", () => {
    const parsed = builds.parse(build);
    const view = evaluateSheet(sheetDefinition, sheetInputs({ build: parsed }));
    const attack = sheetDefinition.actions.attack;
    if (!attack) throw new Error("DC20 needs an Attack check.");
    const advantage = proposeSheetAction(view, attack, 2);
    const disadvantage = proposeSheetAction(view, attack, -2);
    if (advantage?.type !== "roll" || disadvantage?.type !== "roll")
      throw new Error("Expected dice rolls.");
    expect(resolveSheetRoll(advantage, [3, 20, 4])).toEqual({
      kept: 20,
      total: 24,
      critical: "success",
    });
    expect(resolveSheetRoll(disadvantage, [1, 20, 4])).toEqual({
      kept: 1,
      total: 5,
      critical: "failure",
    });
    expect(proposeSheetAction(view, attack, 11)).toBeUndefined();
  });

  it("charges three points for Adept trades and one per language rank", () => {
    const trained = builds.parse({
      ...build,
      trades: [{ name: "Blacksmithing", rank: 2 }],
      languages: [{ name: "Draconic", rank: 2 }],
    });
    expect(evaluateCreation(creation, trained).remaining).toMatchObject({
      trades: 1,
      languages: 2,
    });
    expect(builds.safeParse({ ...trained, tradeConversions: 3 }).success).toBe(false);
  });

  it("spends a Rest Point and heals together within the package limits", () => {
    const parsed = builds.parse(build);
    const { state } = rules.makeCharacter("Rook", build);
    const heal = sheetDefinition.actions["heal-from-rest"];
    if (!heal) throw new Error("DC20 needs a Rest Point healing action.");
    const propose = (health: number, rest: number) =>
      proposeSheetAction(
        evaluateSheet(
          sheetDefinition,
          sheetInputs({ build: parsed, state: { ...state, health, rest } }),
        ),
        heal,
      );
    expect(propose(8, 1)).toEqual({ type: "update", changes: { health: 9, rest: 0 } });
    expect(propose(11, 1)).toBeUndefined();
    expect(propose(8, 0)).toBeUndefined();
    expect(propose(-4, 1)).toBeUndefined();
  });
});
