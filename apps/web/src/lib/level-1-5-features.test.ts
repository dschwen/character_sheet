import { describe, expect, it } from "vitest";
import {
  evaluateCharacter,
  proposeAction,
  proposeRest,
  proposeSpellCast,
} from "../../../../packages/rules-core/src/test/dnd/index.js";
import type { CharacterDocument } from "../../../../packages/rules-core/src/test/dnd/character.js";
import {
  buildCharacter,
  builderClassIds,
  characterBuilderCatalog,
  defaultBuilderDraft,
  updateBuilderFeatureChoice,
} from "../test/dnd-forms";
import { loadDndData } from "../test/dnd-test-data";

const { rulesPackage } = loadDndData();
const catalog = characterBuilderCatalog(rulesPackage);
const options = { id: "features", now: new Date("2026-12-13T18:00:00Z") };
type ClassId = (typeof builderClassIds)[number];
const classId = (slug: string) => `srd521.class.${slug}` as ClassId;
const build = (slug: string, level: number) =>
  buildCharacter(
    defaultBuilderDraft(classId(slug), catalog, level, "Rowan"),
    rulesPackage,
    options,
  );
const input = (character: CharacterDocument) => ({ character, packages: [rulesPackage] });
const evaluate = (character: CharacterDocument) => evaluateCharacter(input(character));
const withState = (character: CharacterDocument, state: Partial<CharacterDocument["state"]>) => ({
  ...character,
  state: { ...character.state, ...state },
});

/** Choose these options for a feature in place of the defaults. */
const choosing = (slug: string, level: number, choiceId: string, ids: string[]) => {
  let draft = defaultBuilderDraft(classId(slug), catalog, level, "Rowan");
  for (const id of draft.featureChoiceSelections[choiceId] ?? [])
    draft = updateBuilderFeatureChoice(draft, catalog, choiceId, id);
  for (const id of ids) draft = updateBuilderFeatureChoice(draft, catalog, choiceId, id);
  return buildCharacter(draft, rulesPackage, options);
};

describe("Advantage from class features", () => {
  it("gives Strength checks and saves Advantage only while Rage is active", () => {
    const calm = build("barbarian", 1);
    const rage = proposeAction(input(calm), { actionId: "action.enter-rage", rolls: [] });
    expect(rage.applicable).toBe(true);
    const modes = (character: CharacterDocument) => {
      const tests = evaluate(character).d20Tests;
      return ["abilityCheck.strength", "skill.athletics", "savingThrow.strength"].map(
        (id) => tests[id]?.rollMode,
      );
    };
    expect(modes(calm)).toEqual(["normal", "normal", "normal"]);
    const raging = withState(calm, rage.nextState);
    expect(modes(raging)).toEqual(["advantage", "advantage", "advantage"]);
    expect(evaluate(raging).d20Tests["skill.stealth"]?.rollMode).toBe("normal");
  });

  it("gives Dexterity saves Advantage from level 2 unless Incapacitated", () => {
    const save = (character: CharacterDocument) =>
      evaluate(character).d20Tests["savingThrow.dexterity"];
    expect(save(build("barbarian", 1))?.rollMode).toBe("normal");
    const barbarian = build("barbarian", 2);
    expect(save(barbarian)).toMatchObject({
      rollMode: "advantage",
      advantageSources: ["srd521.class-feature.barbarian.danger-sense"],
    });
    for (const condition of ["incapacitated", "stunned"])
      expect(
        save(withState(barbarian, { conditionIds: [`srd521.condition.${condition}`] }))
          ?.advantageSources,
      ).toEqual([]);
  });

  it("names a test that exists in every Advantage rule", () => {
    const concentrating = { concentrationSpellId: "srd521.spell.bless" };
    const tests = new Set(
      builderClassIds.flatMap((id) =>
        Object.keys(
          evaluate(withState(build(id.split(".").at(-1) ?? "", 1), concentrating)).d20Tests,
        ),
      ),
    );
    const targets = (rulesPackage.authoringIr ?? []).flatMap((record) =>
      record.proposedRules
        .filter((rule) => rule.type === "grant-advantage")
        .map((rule) => rule.target ?? ""),
    );
    expect(targets.length).toBeGreaterThan(0);
    expect(targets.filter((target) => !tests.has(target))).toEqual([]);
  });
});

describe("weapon proficiency by property", () => {
  const proficient = (slug: string) => {
    const character = build(slug, 1);
    const weapons = rulesPackage.entities.filter(({ kind }) => kind === "equipment-weapon");
    const armed = {
      ...character,
      state: {
        ...character.state,
        loadout: {
          ...character.state.loadout,
          equippedItemIds: [],
          selectedWeaponMasteryIds: [],
          inventory: weapons.map(({ id }, index) => ({
            id: `weapon-${String(index)}`,
            entityId: id,
            quantity: 1,
          })),
        },
      },
    };
    const martial = new Set(
      weapons
        .filter(({ body }) => (body as { category: string }).category === "martial")
        .map(({ id }) => id),
    );
    return evaluate(armed)
      .attacks.filter((attack) => attack.proficient && martial.has(attack.weaponId))
      .map(({ name }) => name)
      .sort();
  };

  it("includes ranged weapons, such as the Light Hand Crossbow", () => {
    expect(proficient("rogue")).toEqual([
      "Hand Crossbow",
      "Rapier",
      "Scimitar",
      "Shortsword",
      "Whip",
    ]);
    expect(proficient("monk")).toEqual(["Hand Crossbow", "Scimitar", "Shortsword"]);
  });
});

describe("Metamagic", () => {
  const choiceId = "srd521.choice.sorcerer.metamagic";
  const metamagic = (slug: string) => `srd521.option.sorcerer.metamagic.${slug}`;

  it("spends the cost of every option", () => {
    const pool = "srd521.resource.sorcerer.sorcery-points";
    const all = rulesPackage.entities.filter(({ id }) => id.startsWith(metamagic("")));
    expect(all).toHaveLength(10);
    for (const { id, body } of all) {
      const slug = id.split(".").at(-1) ?? "";
      const other = slug === "careful" ? "distant" : "careful";
      const character = choosing("sorcerer", 3, choiceId, [id, metamagic(other)]);
      const used = proposeAction(input(character), {
        actionId: `action.metamagic.${slug}`,
        rolls: [],
      });
      expect(used.applicable, slug).toBe(true);
      expect(used.nextState.expendedResources[pool], slug).toBe(
        (body as { sorceryPointCost: number }).sorceryPointCost,
      );
    }
  });
});

describe("invocations that cast a spell without a slot", () => {
  const choiceId = "srd521.choice.warlock.eldritch-invocation";
  const invocation = (slug: string) => `srd521.option.warlock.invocation.${slug}`;
  const spell = (slug: string) => `srd521.spell.${slug}`;
  const warlock = (level: number, ...slugs: string[]) =>
    choosing("warlock", level, choiceId, slugs.map(invocation));

  it("casts at will but not with a slot", () => {
    const character = warlock(2, "armor-of-shadows", "misty-visions", "fiendish-vigor");
    expect(evaluate(character).validations.filter(({ severity }) => severity === "error")).toEqual(
      [],
    );
    const cast = proposeSpellCast(input(character), {
      spellId: spell("mage-armor"),
      castingSourceId: invocation("armor-of-shadows"),
      useFreeCast: true,
    });
    expect(cast).toMatchObject({
      applicable: true,
      freeCastAtWill: true,
      guidance: ["You can cast Mage Armor on yourself without expending a spell slot."],
    });
    expect(cast.nextState.expendedSpellSlots).toEqual(character.state.expendedSpellSlots);
    const slotted = proposeSpellCast(input(character), {
      spellId: spell("mage-armor"),
      slotLevel: 1,
    });
    expect(slotted.validations.map(({ code }) => code)).toEqual(["SPELL_NOT_PREPARED"]);
  });

  it("limits Gift of the Depths to one free Water Breathing per Long Rest", () => {
    const slugs = ["gift-of-the-depths", "eldritch-mind", "devil-s-sight", "misty-visions"];
    const character = warlock(5, ...slugs, "armor-of-shadows");
    const request = {
      spellId: spell("water-breathing"),
      castingSourceId: invocation("gift-of-the-depths"),
      useFreeCast: true,
    };
    const first = proposeSpellCast(input(character), request);
    expect(first.applicable).toBe(true);
    const spent = withState(character, first.nextState);
    expect(proposeSpellCast(input(spent), request).applicable).toBe(false);
    for (const [event, allowed] of [
      ["short-rest", false],
      ["long-rest", true],
    ] as const) {
      const rested = withState(spent, proposeRest(input(spent), { event }).nextState);
      expect(proposeSpellCast(input(rested), request).applicable, event).toBe(allowed);
    }
  });
});
