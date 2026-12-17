import { describe, expect, it } from "vitest";
import type { CharacterDocument } from "../../../../packages/rules-core/src/test/dnd/character.js";
import {
  evaluateCharacter,
  proposeAction,
  proposeRest,
  proposeSpellCast,
} from "../../../../packages/rules-core/src/test/dnd/index.js";
import {
  barbarianId,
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
  paladinId,
  previewLevelUp,
  rangerId,
  rogueId,
  sorcererId,
  validateBuilderDraft,
  warlockId,
  wizardId,
} from "../test/dnd-forms";
import { loadDndData } from "../test/dnd-test-data";

const { rulesPackage } = loadDndData();
const catalog = characterBuilderCatalog(rulesPackage);
const packages = [rulesPackage];
const options = { id: "level-twelve", now: new Date("2026-12-15T12:00:00Z") };
const rage = "srd521.effect.barbarian.rage";
const huntersMark = "srd521.spell.hunter-s-mark";

const evaluate = (character: CharacterDocument) => evaluateCharacter({ character, packages });
const errors = (character: CharacterDocument) =>
  evaluate(character).validations.filter(({ severity }) => severity === "error");

function create(classId: BuilderClassId, level = 11) {
  const draft = defaultBuilderDraft(classId, catalog, level, "Higher");
  expect(validateBuilderDraft(draft, catalog)).toEqual([]);
  return buildCharacter(draft, rulesPackage, options);
}
function act(character: CharacterDocument, request: Parameters<typeof proposeAction>[1]) {
  return proposeAction({ character, packages }, request);
}
function findAction(character: CharacterDocument, id: string) {
  const action = evaluate(character).actions.find((entry) => entry.id === id);
  if (!action) throw new Error(`Missing ${id}`);
  return action;
}

describe.each(builderClassIds)("%s at levels 11 and 12", (classId) => {
  it("is created at both levels and advanced from 10 to 12 without problems", () => {
    expect(errors(create(classId, 11))).toEqual([]);
    expect(errors(create(classId, 12))).toEqual([]);

    let character = create(classId, 10);
    for (const level of [11, 12]) {
      const draft = createLevelUpDraft(character, catalog);
      expect(previewLevelUp(character, draft, rulesPackage, options).issues).toEqual([]);
      character = levelUpCharacter(character, draft, rulesPackage, options);
      expect(character.build.levels).toHaveLength(level);
      expect(errors(character)).toEqual([]);
    }
    expect(character.build.levels[11]?.featSelections).toHaveLength(1);
  });
});

const fullCasters = [clericId, druidId, sorcererId, wizardId] as const;

describe.each(fullCasters)("%s at level 11", (classId) => {
  it("has one level 6 spell slot", () => {
    const slots = evaluate(create(classId)).spellcasting?.slots ?? [];
    expect(slots.find(({ level }) => level === 6)?.maximum).toBe(1);
  });
});

describe("Barbarian: Relentless Rage", () => {
  const actionId = "action.relentless-rage";
  const save = (character: CharacterDocument) =>
    findAction(character, actionId).parameters?.recoverySave;
  function dropped() {
    const character = create(barbarianId);
    character.state.activeEffectIds = [rage];
    character.state.currentHitPoints = 0;
    return character;
  }

  it("needs an active Rage, 0 Hit Points and a living character", () => {
    expect(findAction(dropped(), actionId).available).toBe(true);
    const standing = dropped();
    standing.state.currentHitPoints = 1;
    expect(findAction(standing, actionId).available).toBe(false);
    const calm = dropped();
    calm.state.activeEffectIds = [];
    expect(findAction(calm, actionId).available).toBe(false);
    const dead = dropped();
    dead.state.dead = true;
    expect(findAction(dead, actionId).available).toBe(false);
  });

  it("restores twice the Barbarian level on a success and clears death saves", () => {
    const character = dropped();
    character.state.deathSaveFailures = 1;
    expect(save(character)).toMatchObject({ difficultyClass: 10, hitPoints: 22 });
    const used = act(character, { actionId, savingThrowTotal: 10 });
    expect(used.validations).toEqual([]);
    expect(used.nextState).toMatchObject({ currentHitPoints: 22, deathSaveFailures: 0 });
    expect(used.nextState.activeEffectIds).toContain(rage);
  });

  it("ends the Rage on a failure", () => {
    const used = act(dropped(), { actionId, savingThrowTotal: 9 });
    expect(used.nextState.currentHitPoints).toBe(0);
    expect(used.nextState.activeEffectIds).not.toContain(rage);
  });

  it("raises the DC by 5 with each use until any rest", () => {
    const character = dropped();
    for (const difficultyClass of [10, 15, 20]) {
      expect(save(character)).toMatchObject({ difficultyClass });
      character.state = act(character, { actionId, savingThrowTotal: 30 }).nextState;
      character.state.currentHitPoints = 0;
    }
    character.state.currentHitPoints = 5;
    for (const event of ["short-rest", "long-rest"] as const) {
      const rest = proposeRest({ character, packages }, { event });
      expect(save({ ...character, state: rest.nextState })).toMatchObject({ difficultyClass: 10 });
    }
  });

  it("asks for the saving throw, and other actions do not accept one", () => {
    expect(act(dropped(), { actionId }).applicable).toBe(false);
    expect(
      act(create(barbarianId), { actionId: "action.enter-rage", savingThrowTotal: 12 }).applicable,
    ).toBe(false);
  });
});

describe("Fighter: Two Extra Attacks", () => {
  const attacks = (character: CharacterDocument) =>
    evaluate(character).facts["attackAction.attacks"];

  it("attacks three times from level 11", () => {
    expect(attacks(create(fighterId, 10))).toBe(2);
    expect(attacks(create(fighterId))).toBe(3);
  });

  it.each([true, false])("keeps three attacks beside another class (first: %s)", (first) => {
    const fighter = create(fighterId);
    const { build } = create(barbarianId, 5);
    const levels = first
      ? [...fighter.build.levels, ...build.levels]
      : [...build.levels, ...fighter.build.levels];
    fighter.build.levels = levels.map((level, index) => ({ ...level, characterLevel: index + 1 }));
    fighter.build.subclassIds.push(...build.subclassIds);
    const { facts } = evaluate(fighter);
    expect(facts["attackAction.attacks"]).toBe(3);
    expect(facts["weaponAttacks.criticalHitThreshold"]).toBe(19);
  });
});

describe("Paladin: Radiant Strikes", () => {
  it("adds 1d8 Radiant damage to melee weapons and Unarmed Strikes only", () => {
    const { attacks } = evaluate(create(paladinId));
    const added = { diceCount: 1, diceSize: 8, type: "radiant", sourceName: "Radiant Strikes" };
    expect(attacks.some(({ attackType }) => attackType === "melee")).toBe(true);
    for (const attack of attacks)
      if (attack.attackType === "melee") expect(attack.hitDamage).toMatchObject([added]);
      else expect(attack.hitDamage).toBeUndefined();
    expect(attacks.find(({ id }) => id === "attack.unarmed-strike")?.hitDamage).toHaveLength(1);
    expect(
      evaluate(create(paladinId, 10)).attacks.every(({ hitDamage }) => hitDamage === undefined),
    ).toBe(true);
  });
});

describe("Monk: Fleet Step", () => {
  it("describes the extra Step of the Wind", () => {
    const text = (level: number) =>
      JSON.stringify(findAction(create(monkId, level), "action.step-of-the-wind").parameters);
    expect(text(11)).toContain("Fleet Step");
    expect(text(10)).not.toContain("Fleet Step");
  });
});

describe("Ranger: Superior Hunter's Prey", () => {
  const actionId = "action.superior-hunters-prey";

  it("deals the damage of Hunter's Mark while the spell is active", () => {
    const character = create(rangerId);
    expect(findAction(character, actionId).available).toBe(false);
    character.state.concentrationSpellId = huntersMark;
    const action = findAction(character, actionId);
    expect(action.available).toBe(true);
    const mark = evaluate(character).spells.find(({ id }) => id === huntersMark)?.damage[0];
    expect(action.parameters?.rolls).toMatchObject([
      { diceCount: mark?.diceCount, diceSize: mark?.diceSize },
    ]);
    expect(act(character, { actionId }).validations).toEqual([]);
  });
});

describe("Rogue: Improved Cunning Strike", () => {
  it("combines two effects from level 11", () => {
    const damage = (level: number) =>
      findAction(create(rogueId, level), "action.sneak-attack").parameters?.extraDamage;
    expect(damage(10)).toMatchObject({ maximumOptions: 1, diceCount: 5 });
    expect(damage(11)).toMatchObject({ maximumOptions: 2, diceCount: 6 });
  });
});

describe("Warlock: Mystic Arcanum", () => {
  const choiceId = "srd521.choice.warlock.mystic-arcanum-level-6";
  const source = "srd521.class-feature.warlock.mystic-arcanum";
  const arcanum = (character: CharacterDocument) =>
    character.build.levels
      .flatMap(({ selectedFeatureChoices }) => selectedFeatureChoices)
      .find((choice) => choice.choiceId === choiceId);

  it("casts the chosen level 6 spell once per Long Rest without a slot", () => {
    const character = create(warlockId);
    const spellId = arcanum(character)?.optionIds[0] ?? "";
    const spell = evaluate(character).spells.find(({ id }) => id === spellId);
    expect(spell).toMatchObject({ level: 6, prepared: false });
    expect(spell?.castingOptions).toMatchObject([{ sourceId: source, castingClassId: warlockId }]);
    const cast = { spellId, useFreeCast: true, castingSourceId: source };
    const first = proposeSpellCast({ character, packages }, cast);
    expect(first.validations).toEqual([]);
    expect(first.nextState.expendedSpellSlots).toEqual(character.state.expendedSpellSlots);
    const spent = { ...character, state: first.nextState };
    expect(proposeSpellCast({ character: spent, packages }, cast).applicable).toBe(false);
    const short = proposeRest({ character: spent, packages }, { event: "short-rest" });
    const afterShort = { ...spent, state: short.nextState };
    expect(proposeSpellCast({ character: afterShort, packages }, cast).applicable).toBe(false);
    const long = proposeRest({ character: spent, packages }, { event: "long-rest" });
    const afterLong = { ...spent, state: long.nextState };
    expect(proposeSpellCast({ character: afterLong, packages }, cast).applicable).toBe(true);
  });

  it("cannot cast the arcanum with a Pact Magic slot", () => {
    const character = create(warlockId);
    const spellId = arcanum(character)?.optionIds[0] ?? "";
    for (const slotLevel of [5, 6])
      expect(proposeSpellCast({ character, packages }, { spellId, slotLevel }).applicable).toBe(
        false,
      );
  });

  it("requires a level 6 Warlock spell and can replace it at level 12", () => {
    const character = create(warlockId);
    const chosen = arcanum(character);
    if (!chosen) throw new Error("Missing arcanum");
    chosen.optionIds = ["srd521.spell.hex"];
    expect(errors(character)).not.toEqual([]);

    const saved = create(warlockId);
    const draft = createLevelUpDraft(saved, catalog);
    draft.featureChoiceSelections = {
      ...draft.featureChoiceSelections,
      [choiceId]: ["srd521.spell.eyebite"],
    };
    expect(previewLevelUp(saved, draft, rulesPackage, options).issues).toEqual([]);
    const advanced = levelUpCharacter(saved, draft, rulesPackage, options);
    expect(arcanum(advanced)?.optionIds).toEqual(["srd521.spell.eyebite"]);
    expect(errors(advanced)).toEqual([]);
  });

  it("is not offered at level 10", () => {
    expect(arcanum(create(warlockId, 10))).toBeUndefined();
  });
});
