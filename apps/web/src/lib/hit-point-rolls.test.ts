import { describe, expect, it } from "vitest";
import { evaluateCharacter } from "../../../../packages/rules-core/src/test/dnd/index.js";
import type { CharacterDocument } from "../../../../packages/rules-core/src/test/dnd/character.js";
import {
  buildCharacter,
  characterBuilderCatalog,
  createLevelUpDraft,
  defaultBuilderDraft,
  fighterId,
  formField,
  levelUpCharacter,
  previewLevelUp,
  validateBuilderDraft,
  wizardId,
} from "../test/dnd-forms";
import { loadDndData } from "../test/dnd-test-data";

const { rulesPackage } = loadDndData();
const catalog = characterBuilderCatalog(rulesPackage);
const options = { id: "hit-points", now: new Date("2026-12-13T18:00:00Z") };
const evaluate = (character: CharacterDocument) =>
  evaluateCharacter({ character, packages: [rulesPackage] });
const maximum = (character: CharacterDocument) => evaluate(character).facts["hitPoints.maximum"];

describe("recorded Hit Point rolls", () => {
  it("mixes fixed and rolled levels at creation", () => {
    const draft = defaultBuilderDraft(fighterId, catalog, 4, "Rolls");
    const fixed = buildCharacter(draft, rulesPackage, options);
    const rolled = buildCharacter(
      { ...draft, hitPointRolls: { 2: 10, 4: 1 } },
      rulesPackage,
      options,
    );
    expect(rolled.build.levels.map((level) => level.hitPointRoll)).toEqual([
      undefined,
      10,
      undefined,
      1,
    ]);
    expect(rolled.build.levels.map((level) => level.hitPointChoice)).toEqual([
      "fixed",
      "rolled",
      "fixed",
      "rolled",
    ]);
    expect(maximum(rolled)).toBe(Number(maximum(fixed)) + 4 - 5);
    expect(rolled.state.currentHitPoints).toBe(maximum(rolled));
  });

  it("offers one value per die face and keeps the first level at its maximum", () => {
    const draft = defaultBuilderDraft(wizardId, catalog, 2, "Rolls");
    const field = formField(draft, catalog, "hit-points-2");
    expect(field).toMatchObject({ type: "select", value: "fixed" });
    expect(field && "options" in field ? field.options.map(({ id }) => id) : []).toEqual([
      "fixed",
      ...["1", "2", "3", "4", "5", "6"],
    ]);
    expect(formField(draft, catalog, "hit-points-1")).toBeUndefined();
    const character = buildCharacter({ ...draft, hitPointRolls: { 1: 1 } }, rulesPackage, options);
    expect(character.build.levels[0]?.hitPointChoice).toBe("fixed");
  });

  it.each([0, 7, 2.5])("rejects a d6 roll of %s", (roll) => {
    const draft = {
      ...defaultBuilderDraft(wizardId, catalog, 2, "Rolls"),
      hitPointRolls: { 2: roll },
    };
    expect(validateBuilderDraft(draft, catalog)).toContain(
      "The level 2 Hit Point roll must be from 1 through 6.",
    );
  });

  it("records the roll of the new level and leaves earlier rolls alone", () => {
    const start = buildCharacter(
      { ...defaultBuilderDraft(fighterId, catalog, 2, "Rolls"), hitPointRolls: { 2: 3 } },
      rulesPackage,
      options,
    );
    const draft = createLevelUpDraft(start, catalog);
    const advanced = levelUpCharacter(
      start,
      { ...draft, hitPointRolls: { 2: 9, 3: 8 } },
      rulesPackage,
      options,
    );
    expect(advanced.build.levels.map((level) => level.hitPointRoll)).toEqual([undefined, 3, 8]);
    expect(advanced.build.levels.slice(0, 2)).toEqual(start.build.levels);
    expect(
      previewLevelUp(start, { ...draft, hitPointRolls: { 3: 11 } }, rulesPackage, options).issues,
    ).toContain("The level 3 Hit Point roll must be from 1 through 10.");
  });

  it("rolls the first level of a second class", () => {
    const start = buildCharacter(
      {
        ...defaultBuilderDraft(fighterId, catalog, 1, "Rolls"),
        abilityScores: {
          strength: 15,
          dexterity: 10,
          constitution: 13,
          intelligence: 14,
          wisdom: 12,
          charisma: 8,
        },
      },
      rulesPackage,
      options,
    );
    const draft = createLevelUpDraft(start, catalog, wizardId);
    const advanced = levelUpCharacter(
      start,
      { ...draft, hitPointRolls: { 1: 5 } },
      rulesPackage,
      options,
    );
    expect(advanced.build.levels[1]).toMatchObject({
      classId: wizardId,
      hitPointChoice: "rolled",
      hitPointRoll: 5,
    });
    expect(maximum(advanced)).toBe(Number(maximum(start)) + 5 + 2);
  });

  it("reports an imported roll above the die", () => {
    const character = buildCharacter(
      { ...defaultBuilderDraft(wizardId, catalog, 2, "Rolls"), hitPointRolls: { 2: 6 } },
      rulesPackage,
      options,
    );
    const second = character.build.levels[1];
    if (!second) throw new Error("Missing level");
    second.hitPointRoll = 7;
    expect(evaluate(character).validations.map(({ code }) => code)).toContain(
      "HIT_POINT_ROLL_INVALID",
    );
  });
});
