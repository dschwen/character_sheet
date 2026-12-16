import {
  evaluateCharacter,
  proposeSharedCast,
  proposeSpellCast,
  sharedCastChoices,
  sustainsCast,
} from "../../../../packages/rules-core/src/test/dnd/index.js";
import { describe, expect, it } from "vitest";

import { loadDndData } from "./dnd-test-data";

const { rulesPackage, fixtures } = loadDndData();
const packages = [rulesPackage];
const bless = "srd521.spell.bless";
const blessed = "srd521.status.spell.bless";
const now = new Date("2026-12-13T12:00:00Z");
const load = (classId: string) => {
  const found = fixtures.find(
    ({ character: { build } }) => build.levels.length === 5 && build.levels[0]?.classId === classId,
  );
  if (!found) throw new Error(`Missing fixture for ${classId}`);
  const character = structuredClone(found.character);
  character.state.expendedSpellSlots = {};
  return character;
};

describe("casting on other characters", () => {
  it("offers each slot with one more target for each higher level", () => {
    const character = load("srd521.class.cleric");
    expect(sharedCastChoices({ character, packages }, bless)).toEqual([
      { value: 1, maximumTargets: 3 },
      { value: 2, maximumTargets: 4 },
      { value: 3, maximumTargets: 5 },
    ]);
    character.state.expendedSpellSlots = { "1": 4 };
    expect(sharedCastChoices({ character, packages }, bless).map(({ value }) => value)).toEqual([
      2, 3,
    ]);
    character.state.conditionIds = ["srd521.condition.unconscious"];
    expect(sharedCastChoices({ character, packages }, bless)).toEqual([]);
    expect(sharedCastChoices({ character: load("srd521.class.wizard"), packages }, bless)).toEqual(
      [],
    );
  });

  it("spends the slot, replaces Concentration and names the status of the targets", () => {
    const character = load("srd521.class.cleric");
    const other = rulesPackage.entities.find(
      ({ kind, body }) =>
        kind === "status" &&
        (body as { concentration?: boolean; sourceSpellId?: string }).concentration === true &&
        (body as { sourceSpellId?: string }).sourceSpellId !== bless,
    );
    if (!other) throw new Error("Missing a Concentration status");
    character.state.concentrationSpellId = (other.body as { sourceSpellId: string }).sourceSpellId;
    character.state.activeEffectIds = [other.id, "srd521.status.spell.aid"];
    const spell = { spellId: bless, slotLevel: 2 };
    const result = proposeSharedCast({ character, packages }, { ...spell, targetCount: 4 }, now);
    if ("error" in result) throw new Error(result.error);
    expect(result.statusId).toBe(blessed);
    expect(result.caster.state).toMatchObject({
      expendedSpellSlots: { "2": 1 },
      concentrationSpellId: bless,
      activeEffectIds: ["srd521.status.spell.aid"],
    });
    expect(result.caster.metadata.revision).toBe(character.metadata.revision + 1);
  });

  it("refuses too many targets and casts the rules do not allow", () => {
    const character = load("srd521.class.cleric");
    const cast = (targetCount: number, slotLevel = 1) =>
      proposeSharedCast({ character, packages }, { spellId: bless, slotLevel, targetCount }, now);
    const limit = { error: "Choose up to 3 targets for Bless." };
    expect(cast(4)).toEqual(limit);
    expect(cast(0)).toEqual(limit);
    character.state.expendedSpellSlots = { "1": 4 };
    const refusal = proposeSpellCast({ character, packages }, { spellId: bless, slotLevel: 1 });
    expect(cast(1)).toEqual({
      error: refusal.validations.map(({ message }) => message.en).join(" "),
    });
  });

  it("lasts while the caster concentrates on the spell", () => {
    const character = load("srd521.class.cleric");
    character.state.concentrationSpellId = bless;
    const lasts = () =>
      sustainsCast(
        character,
        { packages, sheet: evaluateCharacter({ character, packages }) },
        blessed,
      );
    expect(lasts()).toBe(true);
    character.state.conditionIds = ["srd521.condition.stunned"];
    expect(lasts()).toBe(false);
    character.state.conditionIds = [];
    delete character.state.concentrationSpellId;
    expect(lasts()).toBe(false);
  });
});
