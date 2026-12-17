import { describe, expect, it } from "vitest";
import type { CharacterDocument } from "../../../../packages/rules-core/src/test/dnd/character.js";
import {
  evaluateCharacter,
  proposeAction,
  proposeRest,
  proposeSpellCast,
} from "../../../../packages/rules-core/src/test/dnd/index.js";
import {
  buildCharacter,
  type BuilderClassId,
  builderClassIds,
  characterBuilderCatalog,
  clericId,
  createLevelUpDraft,
  defaultBuilderDraft,
  druidId,
  levelUpCharacter,
  monkId,
  paladinId,
  previewLevelUp,
  rangerId,
  sorcererId,
  validateBuilderDraft,
  warlockId,
  wizardId,
} from "../test/dnd-forms";
import { spellDamageRollRequest } from "../test/dnd-sheet";
import { loadDndData } from "../test/dnd-test-data";

const { rulesPackage } = loadDndData();
const catalog = characterBuilderCatalog(rulesPackage);
const packages = [rulesPackage];
const options = { id: "level-ten", now: new Date("2026-12-14T12:00:00Z") };
const condition = (name: string) => `srd521.condition.${name}`;

const evaluate = (character: CharacterDocument) => evaluateCharacter({ character, packages });
const errors = (character: CharacterDocument) =>
  evaluate(character).validations.filter(({ severity }) => severity === "error");

function create(classId: BuilderClassId, level = 10) {
  const draft = defaultBuilderDraft(classId, catalog, level, "Tenth");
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
function findSpell(character: CharacterDocument, name: string) {
  const spell = evaluate(character).spells.find(({ id }) => id === `srd521.spell.${name}`);
  if (!spell) throw new Error(`Missing ${name}`);
  return spell;
}

describe.each(builderClassIds)("%s at level 10", (classId) => {
  it("is created and advanced from level 9 without problems", () => {
    expect(errors(create(classId))).toEqual([]);

    const saved = create(classId, 9);
    const draft = createLevelUpDraft(saved, catalog);
    const preview = previewLevelUp(saved, draft, rulesPackage, options);
    expect(preview.issues).toEqual([]);
    const advanced = levelUpCharacter(saved, draft, rulesPackage, options);
    expect(advanced.build.levels).toHaveLength(10);
    expect(errors(advanced)).toEqual([]);
  });
});

describe("Cleric: Divine Intervention", () => {
  const source = "srd521.class-feature.cleric.divine-intervention";
  const cast = { spellId: "srd521.spell.flame-strike", useFreeCast: true, castingSourceId: source };

  it("casts an unprepared Cleric spell once per Long Rest without a slot", () => {
    const character = create(clericId);
    const spell = findSpell(character, "flame-strike");
    expect(spell.prepared).toBe(false);
    const first = proposeSpellCast({ character, packages }, cast);
    expect(first.validations).toEqual([]);
    expect(first.nextState.expendedSpellSlots).toEqual(character.state.expendedSpellSlots);
    const spent = { ...character, state: first.nextState };
    expect(proposeSpellCast({ character: spent, packages }, cast).applicable).toBe(false);
    const rest = proposeRest({ character: spent, packages }, { event: "long-rest" });
    const rested = { ...spent, state: rest.nextState };
    expect(proposeSpellCast({ character: rested, packages }, cast).applicable).toBe(true);
  });

  it("offers no spell above level 5 and keeps slots for prepared spells", () => {
    const character = create(clericId);
    const listed = evaluate(character).spells.filter(({ castingOptions }) =>
      castingOptions?.some(({ sourceId }) => sourceId === source),
    );
    expect(Math.max(...listed.map(({ level }) => level))).toBe(5);
    expect(Math.min(...listed.map(({ level }) => level))).toBe(1);
    expect(
      proposeSpellCast(
        { character, packages },
        { spellId: "srd521.spell.flame-strike", slotLevel: 5 },
      ).applicable,
    ).toBe(false);
    expect(
      evaluate(create(clericId, 9)).spells.some(({ castingOptions }) =>
        castingOptions?.some(({ sourceId }) => sourceId === source),
      ),
    ).toBe(false);
  });
});

describe("Druid: Nature's Ward", () => {
  it.each([
    ["arid", "fire"],
    ["polar", "cold"],
    ["temperate", "lightning"],
    ["tropical", "poison"],
  ])("gives %s land resistance to %s", (land, type) => {
    const character = create(druidId);
    for (const level of character.build.levels)
      for (const choice of level.selectedFeatureChoices)
        if (choice.choiceId === "srd521.choice.druid.circle-of-land")
          choice.optionIds = [`srd521.option.druid.land.${land}`];
    character.state.conditionIds = [condition("poisoned")];
    const evaluation = evaluate(character);
    expect(evaluation.resistances).toContain(type);
    expect(evaluation.facts["condition.poisoned.active"]).not.toBe(true);
  });
});

describe("Warlock: Fiendish Resilience", () => {
  const choiceId = "srd521.choice.warlock.fiend.fiendish-resilience";
  const option = (type: string) => `srd521.option.warlock.fiend.fiendish-resilience.${type}`;

  it.each(["short-rest", "long-rest"] as const)("changes its damage type on a %s", (event) => {
    const character = create(warlockId);
    expect(evaluate(character).resistances).toContain("fire");
    const rest = proposeRest(
      { character, packages },
      { event, featureChoiceReplacements: [{ choiceId, optionIds: [option("psychic")] }] },
    );
    expect(rest.validations).toEqual([]);
    if (!rest.nextBuild) throw new Error("Missing changed choice");
    const { resistances } = evaluate({ ...character, build: rest.nextBuild });
    expect(resistances).toContain("psychic");
    expect(resistances).not.toContain("fire");
  });
});

describe("Monk: Heightened Focus and Self-Restoration", () => {
  it("gives Temporary Hit Points from two Martial Arts dice with Patient Defense", () => {
    const character = create(monkId);
    const action = findAction(character, "action.patient-defense");
    expect(action.parameters).toMatchObject({
      temporaryHitPointDice: { diceCount: 2, diceSize: 8, bonus: 0 },
    });
    expect(act(character, { actionId: action.id, rolls: [] }).applicable).toBe(false);
    const used = act(character, { actionId: action.id, rolls: [3, 6] });
    expect(used.validations).toEqual([]);
    expect(used.nextState.temporaryHitPoints).toBe(9);

    const earlier = create(monkId, 9);
    expect(
      findAction(earlier, action.id).parameters?.temporaryHitPointDice ?? undefined,
    ).toBeUndefined();
    expect(act(earlier, { actionId: action.id, rolls: [] }).applicable).toBe(true);
  });

  it("describes the stronger Flurry of Blows and Step of the Wind", () => {
    const character = create(monkId);
    expect(JSON.stringify(findAction(character, "action.flurry-of-blows").parameters)).toContain(
      "three Unarmed Strikes",
    );
    expect(JSON.stringify(findAction(character, "action.step-of-the-wind").parameters)).toContain(
      "willing creature",
    );
  });

  it("ends one chosen condition and leaves the others", () => {
    const character = create(monkId);
    const actionId = "action.self-restoration";
    expect(findAction(character, actionId).available).toBe(false);
    character.state.conditionIds = ["charmed", "poisoned", "prone"].map(condition);
    expect(findAction(character, actionId).available).toBe(true);
    const used = act(character, { actionId, effectSelection: condition("poisoned") });
    expect(used.validations).toEqual([]);
    expect(used.nextState.conditionIds).toEqual(["charmed", "prone"].map(condition));
    expect(act(character, { actionId, effectSelection: condition("prone") }).applicable).toBe(
      false,
    );
  });
});

describe("Paladin: Aura of Courage", () => {
  it("suppresses Frightened while the aura is active", () => {
    const character = create(paladinId);
    character.state.conditionIds = [condition("frightened")];
    expect(evaluate(character).facts["condition.frightened.active"]).not.toBe(true);
    character.state.conditionIds.push(condition("stunned"));
    expect(evaluate(character).facts["condition.frightened.active"]).toBe(true);
    const earlier = create(paladinId, 9);
    earlier.state.conditionIds = [condition("frightened")];
    expect(evaluate(earlier).facts["condition.frightened.active"]).toBe(true);
  });

  it("protects an ally through the recipient status", () => {
    const ally = create(wizardId);
    ally.state.conditionIds = [condition("frightened")];
    ally.state.activeEffectIds = ["srd521.status.feature.aura-of-courage"];
    expect(evaluate(ally).facts["condition.frightened.active"]).not.toBe(true);
  });
});

describe("Ranger: Tireless", () => {
  it("rolls Temporary Hit Points with limited uses and a minimum of 1", () => {
    const character = create(rangerId);
    const wisdom = Number(evaluate(character).values["ability.wisdom.modifier"]?.value);
    const pool = evaluate(character).resources.find(({ id }) => id.endsWith("ranger.tireless"));
    expect(pool?.maximum).toBe(Math.max(1, wisdom));
    const used = act(character, { actionId: "action.tireless", rolls: [5] });
    expect(used.validations).toEqual([]);
    expect(used.nextState.temporaryHitPoints).toBe(5 + wisdom);
    expect(used.nextState.expendedResources[pool?.id ?? ""]).toBe(1);
  });

  it("eases Exhaustion on a Short Rest", () => {
    const character = create(rangerId);
    character.state.exhaustion = 2;
    const rest = proposeRest({ character, packages }, { event: "short-rest" });
    expect(rest.nextState.exhaustion).toBe(1);
    const other = create(monkId);
    other.state.exhaustion = 2;
    expect(
      proposeRest({ character: other, packages }, { event: "short-rest" }).nextState.exhaustion,
    ).toBe(2);
  });
});

describe("Sorcerer: Metamagic", () => {
  it("knows four options from level 10 and two before", () => {
    const known = (level: number) =>
      create(sorcererId, level)
        .build.levels.flatMap((entry) => entry.selectedFeatureChoices)
        .filter(({ choiceId }) => choiceId === "srd521.choice.sorcerer.metamagic")
        .flatMap(({ optionIds }) => optionIds);
    expect(known(9)).toHaveLength(2);
    expect(new Set(known(10)).size).toBe(4);
  });
});

describe("Wizard: Empowered Evocation", () => {
  it("adds Intelligence to evocation damage only", () => {
    const character = create(wizardId);
    const intelligence = Number(evaluate(character).values["ability.intelligence.modifier"]?.value);
    const request = (name: string) => {
      const spell = findSpell(character, name);
      const damage = spell.damage[0];
      if (!damage) throw new Error(`${name} has no damage`);
      return { damage, roll: spellDamageRollRequest(spell, damage, wizardId) };
    };
    const missile = request("magic-missile");
    expect(missile.damage.bonuses).toMatchObject([{ amount: intelligence }]);
    expect(missile.roll.modifier).toBe((missile.damage.flatBonus ?? 0) + intelligence);
    expect(missile.roll.label).toContain("Empowered Evocation");
    for (const spell of evaluate(character).spells)
      if (spell.school !== "evocation")
        expect(spell.damage.every(({ bonuses }) => bonuses === undefined)).toBe(true);
  });
});
