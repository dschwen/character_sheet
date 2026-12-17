import { describe, expect, it } from "vitest";
import type { CharacterDocument } from "../../../../packages/rules-core/src/test/dnd/character.js";
import { evaluateCharacter } from "../../../../packages/rules-core/src/test/dnd/index.js";
import {
  barbarianId,
  bardId,
  buildCharacter,
  type BuilderClassId,
  builderClassIds,
  characterBuilderCatalog,
  clericId,
  createLevelUpDraft,
  defaultBuilderDraft,
  druidId,
  fighterId,
  levelUpCharacter,
  monkId,
  previewLevelUp,
  rangerId,
  rogueId,
  sorcererId,
  validateBuilderDraft,
  wizardId,
} from "../test/dnd-forms";
import { loadDndData } from "../test/dnd-test-data";

const { rulesPackage } = loadDndData();
const catalog = characterBuilderCatalog(rulesPackage);
const packages = [rulesPackage];
const options = { id: "level-thirteen", now: new Date("2026-12-15T12:00:00Z") };
const huntersMark = "srd521.spell.hunter-s-mark";

const evaluate = (character: CharacterDocument) => evaluateCharacter({ character, packages });
const errors = (character: CharacterDocument) =>
  evaluate(character).validations.filter(({ severity }) => severity === "error");

function create(classId: BuilderClassId, level = 13) {
  const draft = defaultBuilderDraft(classId, catalog, level, "Higher");
  expect(validateBuilderDraft(draft, catalog)).toEqual([]);
  return buildCharacter(draft, rulesPackage, options);
}

describe.each(builderClassIds)("%s at level 13", (classId) => {
  it("is created at level 13 and advanced from 12 without problems", () => {
    expect(errors(create(classId))).toEqual([]);
    const character = create(classId, 12);
    const draft = createLevelUpDraft(character, catalog);
    expect(previewLevelUp(character, draft, rulesPackage, options).issues).toEqual([]);
    const advanced = levelUpCharacter(character, draft, rulesPackage, options);
    expect(advanced.build.levels).toHaveLength(13);
    expect(errors(advanced)).toEqual([]);
  });
});

describe.each([bardId, clericId, druidId, sorcererId, wizardId] as const)(
  "%s at level 13",
  (classId) => {
    it("has one level 7 spell slot", () => {
      const slots = evaluate(create(classId)).spellcasting?.slots ?? [];
      expect(slots.find(({ level }) => level === 7)?.maximum).toBe(1);
    });
  },
);

describe("Barbarian: Improved Brutal Strike", () => {
  const brutal = "srd521.class-feature.barbarian.brutal-strike";
  const effects = (level: number) =>
    evaluate(create(barbarianId, level))
      .attacks.flatMap((attack) => attack.rollOptions ?? [])
      .find(({ sourceId }) => sourceId === brutal)
      ?.effects.map(({ id }) => id);

  it("adds Staggering Blow and Sundering Blow at level 13", () => {
    expect(effects(12)).toEqual(["forceful-blow", "hamstring-blow"]);
    expect(effects(13)).toEqual([
      "forceful-blow",
      "hamstring-blow",
      "staggering-blow",
      "sundering-blow",
    ]);
  });
});

describe("Fighter at level 13", () => {
  it("has two uses of Indomitable", () => {
    const resource = (level: number) =>
      evaluate(create(fighterId, level)).resources.find(
        ({ id }) => id === "srd521.resource.fighter.indomitable",
      )?.maximum;
    expect(resource(12)).toBe(1);
    expect(resource(13)).toBe(2);
  });

  it("reminds of Studied Attacks on weapons and the Unarmed Strike", () => {
    const notes = (level: number) =>
      evaluate(create(fighterId, level)).attacks.map((attack) =>
        (attack.instructions ?? []).some((note) => note.startsWith("Studied Attacks:")),
      );
    expect(notes(12)).not.toContain(true);
    const thirteen = notes(13);
    expect(thirteen.length).toBeGreaterThan(1);
    expect(thirteen).not.toContain(false);
  });
});

describe("Monk: Deflect Energy", () => {
  it("lets Deflect Attacks work against any damage type", () => {
    const instructions = (level: number) =>
      evaluate(create(monkId, level)).actions.find(({ id }) => id === "action.deflect-attacks")
        ?.parameters?.assistedInstructions;
    expect(JSON.stringify(instructions(12))).not.toContain("Deflect Energy");
    expect(JSON.stringify(instructions(13))).toContain(
      "Deflect Energy: an attack of any damage type",
    );
  });
});

describe("Ranger: Relentless Hunter", () => {
  function concentrating(level: number, spellId = huntersMark) {
    const character = create(rangerId, level);
    character.state.concentrationSpellId = spellId;
    return evaluate(character).facts["concentration.keptOnDamage"];
  }

  it("keeps Concentration on Hunter's Mark when the Ranger takes damage", () => {
    expect(concentrating(12)).toBeUndefined();
    expect(concentrating(13)).toBe(true);
  });

  it("does not protect other spells", () => {
    expect(concentrating(13, "srd521.spell.entangle")).toBeUndefined();
  });
});

describe("Thief: Use Magic Device", () => {
  const items = [
    "cloak-of-protection",
    "ring-of-protection",
    "ring-of-feather-falling",
    "cloak-of-the-manta-ray",
    "ring-of-swimming",
  ];
  function attuned(level: number) {
    const character = create(rogueId, level);
    character.state.loadout.inventory.push(
      ...items.map((id) => ({ id, entityId: `srd521.magic-item.${id}`, quantity: 1 })),
    );
    character.state.loadout.attunedItemIds = [...items];
    const evaluation = evaluate(character);
    return {
      limit: evaluation.facts["inventory.attunementLimit"],
      attuned: evaluation.inventory.filter((item) => item.attuned).length,
      rejected: evaluation.validations.filter(({ code }) => code === "INVALID_ATTUNEMENT").length,
    };
  }

  it("attunes to four magic items from level 13", () => {
    expect(attuned(12)).toEqual({ limit: 3, attuned: 3, rejected: 2 });
    expect(attuned(13)).toEqual({ limit: 4, attuned: 4, rejected: 1 });
  });
});
