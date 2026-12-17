import type { CharacterDocument } from "../../../../packages/rules-core/src/test/dnd/character.js";
import {
  evaluateCharacter,
  proposePreparedSpellLoadout,
  proposeRest,
  proposeSpellCast,
  spellPreparationEditor,
  spellPreparationEditors,
} from "../../../../packages/rules-core/src/test/dnd/index.js";
import { describe, expect, it } from "vitest";

import {
  type BuilderClassId,
  advancement,
  buildCharacter,
  characterBuilderCatalog,
  createLevelUpDraft,
  defaultBuilderDraft,
  levelUpCharacter,
  previewLevelUp,
} from "../test/dnd-forms";
import { loadDndData } from "../test/dnd-test-data";

const { rulesPackage } = loadDndData();
const packages = [rulesPackage];
const catalog = characterBuilderCatalog(rulesPackage);
const options = { id: "multiclass", now: new Date("2026-12-13T12:00:00.000Z") };
const classNames = [
  "barbarian",
  "bard",
  "cleric",
  "druid",
  "fighter",
  "monk",
  "paladin",
  "ranger",
  "rogue",
  "sorcerer",
  "warlock",
  "wizard",
] as const;
type ClassName = (typeof classNames)[number];
const idOf = (name: ClassName) => `srd521.class.${name}`;

function start(name: ClassName, scores: Partial<CharacterDocument["build"]["abilityScores"]> = {}) {
  const draft = defaultBuilderDraft(idOf(name) as BuilderClassId, catalog, 1, "Multiclass");
  const character = buildCharacter(draft, rulesPackage, options);
  const all = { strength: 14, dexterity: 14, constitution: 14 };
  character.build.abilityScores = { ...all, intelligence: 14, wisdom: 14, charisma: 14, ...scores };
  return character;
}
const gain = (character: CharacterDocument, name: ClassName) =>
  levelUpCharacter(
    character,
    createLevelUpDraft(character, catalog, idOf(name)),
    rulesPackage,
    options,
  );
/** A character that gained these levels in order. */
const levels = (first: ClassName, ...rest: ClassName[]) => rest.reduce(gain, start(first));
const evaluate = (character: CharacterDocument) => evaluateCharacter({ character, packages });
const codes = (character: CharacterDocument) =>
  evaluate(character)
    .validations.filter(({ severity }) => severity === "error")
    .map(({ code }) => code);
const slots = (character: CharacterDocument) =>
  Object.fromEntries(
    (evaluate(character).spellcasting?.slots ?? []).map(({ id, maximum }) => [id, maximum]),
  );

describe("gaining a level in another class", () => {
  it.each(classNames)(
    "advances a %s in every other class",
    (name) => {
      for (const other of classNames.filter((candidate) => candidate !== name)) {
        const character = levels(name, other, other, other, name);
        expect(codes(character), `${name} and ${other}`).toEqual([]);
        expect(character.build.levels.map(({ characterLevel }) => characterLevel)).toEqual([
          1, 2, 3, 4, 5,
        ]);
        expect(character.build.subclassIds).toEqual([
          catalog.classes[idOf(other) as BuilderClassId].subclassId,
        ]);
      }
    },
    30_000,
  );

  it("requires 13 in the primary abilities of the new and the current classes", () => {
    const wizard = start("wizard", { strength: 10, dexterity: 12, wisdom: 12, charisma: 12 });
    wizard.build.backgroundAbilityScoreIncreases = {};
    const offered = () => advancement(wizard, catalog).classIds;
    expect(offered()).toEqual([idOf("wizard")]);
    wizard.build.abilityScores.dexterity = 13;
    // A Fighter needs Strength or Dexterity. A Monk also needs Wisdom.
    expect(offered()).toEqual([idOf("wizard"), idOf("fighter"), idOf("rogue")]);
    wizard.build.abilityScores.intelligence = 12;
    expect(offered()).toEqual([idOf("wizard")]);

    const draft = createLevelUpDraft(wizard, catalog);
    draft.classId = idOf("fighter") as BuilderClassId;
    expect(previewLevelUp(wizard, draft, rulesPackage, options).issues).not.toEqual([]);

    const fighter = levels("fighter", "wizard");
    fighter.build.abilityScores.intelligence = 12;
    fighter.build.backgroundAbilityScoreIncreases = {};
    expect(evaluate(fighter).validations).toContainEqual(
      expect.objectContaining({
        code: "MULTICLASS_ABILITY_REQUIREMENT",
        message: { en: "Multiclassing with Wizard requires Intelligence 13 or higher." },
      }),
    );
  });

  it("grants only the reduced proficiencies and no maximum first Hit Die", () => {
    const wizard = levels("wizard", "fighter");
    const fighter = levels("fighter", "wizard");
    const saves = (character: CharacterDocument) =>
      Object.values(evaluate(character).d20Tests)
        .filter(
          ({ id, proficiency }) => id.startsWith("savingThrow") && proficiency.level !== "none",
        )
        .map(({ id }) => id);
    expect(saves(wizard)).toEqual(["savingThrow.intelligence", "savingThrow.wisdom"]);
    expect(saves(fighter)).toEqual(["savingThrow.strength", "savingThrow.constitution"]);
    const skillsFrom = (character: CharacterDocument, name: ClassName) =>
      character.build.proficiencyChoices.skills.filter(({ sourceId }) => sourceId === idOf(name));
    expect(skillsFrom(wizard, "fighter")).toEqual([]);
    expect(skillsFrom(fighter, "wizard")).toEqual([]);
    expect(skillsFrom(levels("fighter", "rogue"), "rogue")).toHaveLength(1);
    expect(evaluate(levels("fighter", "rogue")).d20Tests).toHaveProperty(
      ["tool.thieves-tools.dexterity", "proficiency", "level"],
      "proficient",
    );
    // Constitution 15 with the background: 6 + 2 and 6 + 2, or 10 + 2 and 4 + 2.
    expect(evaluate(wizard).facts["hitPoints.maximum"]).toBe(16);
    expect(evaluate(fighter).facts["hitPoints.maximum"]).toBe(18);
  });

  it("keeps the choices, spells and spent state of the other classes", () => {
    const before = levels("wizard", "wizard", "wizard", "cleric");
    before.state.expendedSpellSlots = { "1": 2, "2": 1 };
    const after = gain(before, "cleric");
    expect(after.state.expendedSpellSlots).toEqual(before.state.expendedSpellSlots);
    expect(after.state.loadout.inventory).toEqual(before.state.loadout.inventory);
    expect(after.build.levels.slice(0, 4)).toEqual(before.build.levels);
    expect(after.build.learnedSpells[idOf("wizard")]).toEqual(
      before.build.learnedSpells[idOf("wizard")],
    );
    expect(after.state.loadout.preparedSpells[idOf("wizard")]).toEqual(
      before.state.loadout.preparedSpells[idOf("wizard")],
    );
    expect(after.state.loadout.preparedSpells[idOf("cleric")]).toHaveLength(5);
  });
});

describe("spellcasting of several classes", () => {
  it("follows the Ranger and Sorcerer example of the rules", () => {
    const character = levels(
      "ranger",
      ...(["ranger", "ranger", "ranger", "sorcerer", "sorcerer", "sorcerer"] as const),
    );
    expect(slots(character)).toEqual({ "1": 4, "2": 3, "3": 2 });
    expect(evaluate(character).spellcasting?.classes).toMatchObject([
      { classId: idOf("ranger"), ability: "wisdom", cantripsKnown: 0, preparedSpellLimit: 5 },
      { classId: idOf("sorcerer"), ability: "charisma", cantripsKnown: 4, preparedSpellLimit: 6 },
    ]);
    // The slots reach level 3, but neither class prepares level 3 spells.
    const list = character.state.loadout.preparedSpells[idOf("sorcerer")];
    list?.splice(0, 1, "srd521.spell.fireball");
    expect(codes(character)).toContain("SPELL_LEVEL_UNAVAILABLE");
  });

  it("uses the class table while only one class has Spellcasting", () => {
    expect(slots(levels("paladin", "paladin", "fighter"))).toEqual({ "1": 2 });
    expect(slots(levels("paladin", "paladin", "ranger"))).toEqual({ "1": 3 });
  });

  it("keeps Pact Magic slots apart and lets either class spend them", () => {
    const character = levels("paladin", "paladin", "warlock", "warlock");
    expect(slots(character)).toEqual({ "1": 2, pact: 2 });
    const cast = (input: CharacterDocument) =>
      proposeSpellCast(
        { character: input, packages },
        {
          spellId: input.state.loadout.preparedSpells[idOf("paladin")]?.[0] ?? "",
          slotLevel: 1,
          castingSourceId: idOf("paladin"),
        },
      ).nextState.expendedSpellSlots;
    // Pact Magic slots return on a Short Rest, so they are spent first.
    expect(cast(character)).toEqual({ pact: 1 });
    character.state.expendedSpellSlots = { pact: 2 };
    expect(cast(character)).toEqual({ "1": 1, pact: 2 });
    character.state.expendedSpellSlots = { "1": 2, pact: 2 };
    const rest = (event: "short-rest" | "long-rest") =>
      proposeRest({ character, packages }, { event }).nextState.expendedSpellSlots;
    expect(rest("short-rest")).toEqual({ "1": 2, pact: 0 });
    expect(rest("long-rest")).toEqual({ "1": 0, pact: 0 });
  });

  it("prepares the spells of each class on its own", () => {
    const character = levels("wizard", "cleric");
    const editors = spellPreparationEditors(character, rulesPackage);
    expect(editors.map(({ classId }) => classId)).toEqual([idOf("wizard"), idOf("cleric")]);
    const cleric = spellPreparationEditor(character, rulesPackage, idOf("cleric"));
    if (!cleric) throw new Error("Expected a Cleric preparation.");
    const free = cleric.options.find(
      ({ id }) =>
        !cleric.selectedSpellIds.includes(id) && !cleric.alwaysPreparedSpellIds.includes(id),
    );
    const chosen = [...cleric.selectedSpellIds.slice(1), free?.id ?? ""];
    character.state.loadout.preparedSpells[idOf("cleric")] = cleric.selectedSpellIds.slice(1);
    const proposal = proposePreparedSpellLoadout(character, rulesPackage, chosen, idOf("cleric"));
    expect(proposal.nextCharacter?.state.loadout.preparedSpells).toEqual({
      ...character.state.loadout.preparedSpells,
      [idOf("cleric")]: chosen,
    });
  });

  it("refuses a spell through a class that did not prepare it", () => {
    const character = levels("wizard", "cleric");
    const id = "srd521.spell.detect-magic";
    character.build.learnedSpells[idOf("wizard")]?.splice(3, 1, id);
    character.state.loadout.preparedSpells[idOf("wizard")] = (
      character.build.learnedSpells[idOf("wizard")] ?? []
    ).slice(4, 8);
    character.state.loadout.preparedSpells[idOf("cleric")]?.splice(0, 1, id);
    const cast = (castingSourceId: string) =>
      proposeSpellCast({ character, packages }, { spellId: id, slotLevel: 1, castingSourceId })
        .applicable;
    expect(cast(idOf("cleric"))).toBe(true);
    expect(cast(idOf("wizard"))).toBe(false);
  });

  it("reports spells of a class that gives none and a second subclass", () => {
    const character = levels("fighter", "fighter", "fighter", "wizard");
    character.state.loadout.preparedSpells[idOf("fighter")] = ["srd521.spell.shield"];
    expect(codes(character)).toEqual(["SPELL_CLASS_UNAVAILABLE"]);
    character.state.loadout.preparedSpells = { [idOf("wizard")]: [] };
    character.build.subclassIds.push(...character.build.subclassIds);
    expect(codes(character)).toContain("SUBCLASS_REPEATED");
  });
});
