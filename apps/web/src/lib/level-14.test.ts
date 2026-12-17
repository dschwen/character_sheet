import { describe, expect, it } from "vitest";
import type { CharacterDocument } from "../../../../packages/rules-core/src/test/dnd/character.js";
import {
  evaluateCharacter,
  proposeAction,
} from "../../../../packages/rules-core/src/test/dnd/index.js";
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
const options = { id: "level-fourteen", now: new Date("2026-12-15T12:00:00Z") };

const evaluate = (character: CharacterDocument) => evaluateCharacter({ character, packages });
const errors = (character: CharacterDocument) =>
  evaluate(character).validations.filter(({ severity }) => severity === "error");
const action = (character: CharacterDocument, id: string) =>
  evaluate(character).actions.find((entry) => entry.id === id);
const propose = (character: CharacterDocument, request: Parameters<typeof proposeAction>[1]) =>
  proposeAction({ character, packages }, request);

function create(classId: BuilderClassId, level = 14) {
  const draft = defaultBuilderDraft(classId, catalog, level, "Higher");
  expect(validateBuilderDraft(draft, catalog)).toEqual([]);
  return buildCharacter(draft, rulesPackage, options);
}

describe.each(builderClassIds)("%s at level 14", (classId) => {
  it("is created at level 14 and advanced from 13 without problems", () => {
    expect(errors(create(classId))).toEqual([]);
    const character = create(classId, 13);
    const draft = createLevelUpDraft(character, catalog);
    expect(previewLevelUp(character, draft, rulesPackage, options).issues).toEqual([]);
    const advanced = levelUpCharacter(character, draft, rulesPackage, options);
    expect(advanced.build.levels).toHaveLength(14);
    expect(errors(advanced)).toEqual([]);
  });
});

describe("Berserker: Intimidating Presence", () => {
  const id = "action.intimidating-presence";
  const resource = "srd521.resource.barbarian.intimidating-presence";
  const rage = "srd521.resource.barbarian.rage";

  it("frightens with a Wisdom save against 8 + Strength + Proficiency Bonus", () => {
    expect(action(create(barbarianId, 13), id)).toBeUndefined();
    const character = create(barbarianId);
    const evaluation = evaluate(character);
    const strength = evaluation.facts["ability.strength.modifier"] as number;
    expect(evaluation.facts["classFeature.barbarian.saveDifficultyClass"]).toBe(8 + strength + 5);
    expect(evaluation.actions.find((entry) => entry.id === id)).toMatchObject({
      available: true,
      actionEconomy: "bonus-action",
    });
    expect(propose(character, { actionId: id }).nextState.expendedResources[resource]).toBe(1);
  });

  it("restores its use by spending a Rage", () => {
    const character = create(barbarianId);
    const restore = "action.intimidating-presence-restore";
    expect(action(character, restore)?.available).toBe(false);
    character.state.expendedResources[resource] = 1;
    const result = propose(character, { actionId: restore });
    expect(result.validations).toEqual([]);
    expect(result.nextState.expendedResources).toMatchObject({ [resource]: 0, [rage]: 1 });
  });
});

describe("College of Lore: Peerless Skill", () => {
  const id = "action.peerless-skill";
  const inspiration = "srd521.resource.bard.bardic-inspiration";
  const test = (appliedActionIds: string[] = []) => ({ testId: "skill.arcana", appliedActionIds });

  it("adds the Bardic Inspiration die to a failed check", () => {
    expect(action(create(bardId, 13), id)).toBeUndefined();
    const character = create(bardId);
    const used = propose(character, { actionId: id, rolls: [7], completedD20Test: test() });
    expect(used.validations).toEqual([]);
    expect(used.nextState.expendedResources[inspiration]).toBe(1);
  });

  it("keeps the use when the check still fails", () => {
    const character = create(bardId);
    character.state.expendedResources[inspiration] = 1;
    const kept = propose(character, {
      actionId: id,
      checkStillFailed: true,
      completedD20Test: test([id]),
    });
    expect(kept.validations).toEqual([]);
    expect(kept.nextState.expendedResources[inspiration]).toBe(0);
  });
});

describe("Cleric: Improved Blessed Strikes", () => {
  const divineStrike = "srd521.option.cleric.blessed-strikes.divine-strike";
  const potent = "srd521.option.cleric.blessed-strikes.potent-spellcasting";

  function withOption(level: number, optionId: string) {
    const character = create(clericId, level);
    for (const entry of character.build.levels)
      for (const choice of entry.selectedFeatureChoices)
        if (choice.choiceId === "srd521.choice.cleric.blessed-strikes")
          choice.optionIds = [optionId];
    return character;
  }

  it("raises Divine Strike to 2d8", () => {
    const dice = (level: number) =>
      evaluate(withOption(level, divineStrike)).attackDamageRiders?.find(
        ({ sourceId }) => sourceId === divineStrike,
      )?.diceCount;
    expect(dice(13)).toBe(1);
    expect(dice(14)).toBe(2);
  });

  it("grants Temporary Hit Points of twice the Wisdom modifier with Potent Spellcasting", () => {
    const id = "action.potent-spellcasting";
    expect(action(withOption(14, divineStrike), id)?.available).not.toBe(true);
    const character = withOption(14, potent);
    expect(errors(character)).toEqual([]);
    const wisdom = evaluate(character).facts["ability.wisdom.modifier"] as number;
    const result = propose(character, { actionId: id });
    expect(result.validations).toEqual([]);
    expect(result.nextState.temporaryHitPoints).toBe(2 * wisdom);
  });
});

describe("Circle of the Land: Nature's Sanctuary", () => {
  it("spends a use of Wild Shape", () => {
    const id = "action.nature-s-sanctuary";
    expect(action(create(druidId, 13), id)).toBeUndefined();
    const result = propose(create(druidId), { actionId: id });
    expect(result.validations).toEqual([]);
    expect(result.nextState.expendedResources["srd521.resource.druid.wild-shape"]).toBe(1);
  });
});

describe("Fighter at level 14", () => {
  it("gains an Ability Score Improvement", () => {
    const feats = (level: number) => create(fighterId, level).build.featIds.length;
    expect(feats(14)).toBe(feats(13) + 1);
  });
});

describe("Monk: Disciplined Survivor", () => {
  it("is proficient in all saving throws", () => {
    const proficient = (level: number) =>
      Object.values(evaluate(create(monkId, level)).proficiencies.savingThrows).filter(
        ({ level: proficiency }) => proficiency === "proficient",
      ).length;
    expect(proficient(13)).toBe(2);
    expect(proficient(14)).toBe(6);
  });

  it("rerolls a failed save for 1 Focus Point", () => {
    const id = "action.disciplined-survivor";
    const result = propose(create(monkId), {
      actionId: id,
      failedSave: true,
      completedD20Test: { testId: "savingThrow.intelligence", appliedActionIds: [] },
    });
    expect(result.validations).toEqual([]);
    expect(result.nextState.expendedResources["srd521.resource.monk.focus-points"]).toBe(1);
  });
});

describe("Paladin: Restoring Touch", () => {
  it("spends the Lay On Hands pool to remove conditions", () => {
    const id = "action.restoring-touch";
    expect(action(create(paladinId, 13), id)).toBeUndefined();
    const character = create(paladinId);
    expect(JSON.stringify(action(character, "action.lay-on-hands"))).toContain("Restoring Touch:");
    const result = propose(character, { actionId: id, amount: 10 });
    expect(result.validations).toEqual([]);
    expect(result.nextState.expendedResources["srd521.resource.paladin.lay-on-hands"]).toBe(10);
    expect(result.nextState.currentHitPoints).toBe(character.state.currentHitPoints);
  });
});

describe("Ranger: Nature's Veil", () => {
  it("makes the Ranger Invisible, a number of times equal to the Wisdom modifier", () => {
    const character = create(rangerId);
    const evaluation = evaluate(character);
    const wisdom = evaluation.facts["ability.wisdom.modifier"] as number;
    expect(
      evaluation.resources.find(({ id }) => id === "srd521.resource.ranger.nature-s-veil")?.maximum,
    ).toBe(Math.max(1, wisdom));
    const result = propose(character, { actionId: "action.nature-s-veil" });
    expect(result.validations).toEqual([]);
    expect(result.nextState.activeEffectIds).toContain("srd521.status.feature.nature-s-veil");
    character.state = result.nextState;
    expect(evaluate(character).facts["condition.invisible.active"]).toBe(true);
  });
});

describe("Rogue: Devious Strikes", () => {
  it("adds Daze, Knock Out and Obscure to Cunning Strike", () => {
    const costs = (level: number) =>
      Object.fromEntries(
        evaluate(create(rogueId, level))
          .actions.filter(({ actionEconomy }) => actionEconomy === "on-sneak-attack")
          .map(({ id, parameters }) => [id, parameters?.sneakAttackDiceCost]),
      );
    expect(costs(13)).not.toHaveProperty("action.cunning-strike.daze");
    expect(costs(14)).toMatchObject({
      "action.cunning-strike.daze": 2,
      "action.cunning-strike.knock-out": 6,
      "action.cunning-strike.obscure": 3,
    });
  });
});

describe("Draconic Sorcery: Dragon Wings", () => {
  const resource = "srd521.resource.sorcerer.dragon-wings";

  it("gives a Fly Speed of 60 feet", () => {
    const character = create(sorcererId);
    const result = propose(character, { actionId: "action.dragon-wings" });
    expect(result.validations).toEqual([]);
    character.state = result.nextState;
    expect(evaluate(character).facts["speed.fly"]).toBe(60);
  });

  it("restores its use for 3 Sorcery Points", () => {
    const character = create(sorcererId);
    character.state.expendedResources[resource] = 1;
    const result = propose(character, { actionId: "action.dragon-wings-restore" });
    expect(result.validations).toEqual([]);
    expect(result.nextState.expendedResources).toMatchObject({
      [resource]: 0,
      "srd521.resource.sorcerer.sorcery-points": 3,
    });
  });
});

describe("Fiend Patron: Hurl Through Hell", () => {
  const resource = "srd521.resource.warlock.hurl-through-hell";

  it("deals 8d10 Psychic damage on a failed Charisma save", () => {
    const character = create(warlockId);
    const evaluation = evaluate(character);
    expect(evaluation.actions.find(({ id }) => id === "action.hurl-through-hell")).toMatchObject({
      available: true,
      parameters: {
        savingThrow: {
          ability: "charisma",
          difficultyClass: evaluation.facts["spellcasting.warlock.saveDifficultyClass"],
        },
        rolls: [{ diceCount: 8, diceSize: 10 }],
      },
    });
  });

  it("restores its use with a Pact Magic slot", () => {
    const character = create(warlockId);
    character.state.expendedResources[resource] = 1;
    const result = propose(character, {
      actionId: "action.hurl-through-hell-restore",
      slotId: "pact",
    });
    expect(result.validations).toEqual([]);
    expect(result.nextState.expendedResources[resource]).toBe(0);
    expect(result.nextState.expendedSpellSlots.pact).toBe(1);
  });
});

describe("Evoker: Overchannel", () => {
  const id = "action.overchannel";

  it("is free the first time, then costs more Necrotic damage each use", () => {
    const character = create(wizardId);
    const dice = () =>
      ((action(character, id)?.parameters?.rolls ?? []) as { diceCount: number }[]).map(
        ({ diceCount }) => diceCount,
      );
    expect(dice()).toEqual([]);
    character.state = propose(character, { actionId: id }).nextState;
    expect(dice()).toEqual([2, 4, 6, 8, 10]);
    character.state = propose(character, { actionId: id, rolls: [] }).nextState;
    expect(dice()).toEqual([3, 6, 9, 12, 15]);
  });
});
