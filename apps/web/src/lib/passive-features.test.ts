import { describe, expect, it } from "vitest";
import { weaponEnhancementSchema } from "@dnd/content-schema";
import type { CharacterDocument } from "../../../../packages/rules-core/src/test/dnd/character.js";
import {
  evaluateCharacter,
  proposeAction,
  proposeRest,
} from "../../../../packages/rules-core/src/test/dnd/index.js";
import {
  buildCharacter,
  characterBuilderCatalog,
  defaultBuilderDraft,
  updateBuilderFeatureChoice,
  type BuilderClassId,
} from "../test/dnd-forms";
import { loadDndData } from "../test/dnd-test-data";

const { rulesPackage } = loadDndData();
const packages = [rulesPackage];
const catalog = characterBuilderCatalog(rulesPackage);
const invocation = (slug: string) => `srd521.option.warlock.invocation.${slug}`;
const pactWeapon = "srd521.status.feature.pact-weapon";
const sacredWeapon = "srd521.status.feature.sacred-weapon";
const evaluate = (character: CharacterDocument) => evaluateCharacter({ character, packages });
const errors = (character: CharacterDocument) =>
  evaluate(character).validations.filter(({ severity }) => severity === "error");

function build(slug: string, level: number, invocations: string[] = []) {
  const choiceId = "srd521.choice.warlock.eldritch-invocation";
  let draft = defaultBuilderDraft(
    `srd521.class.${slug}` as BuilderClassId,
    catalog,
    level,
    "Rowan",
  );
  if (invocations.length > 0)
    for (const id of [
      ...(draft.featureChoiceSelections[choiceId] ?? []),
      ...invocations.map(invocation),
    ])
      draft = updateBuilderFeatureChoice(draft, catalog, choiceId, id);
  return buildCharacter(draft, rulesPackage, {
    id: "passive",
    now: new Date("2026-12-14T12:00:00Z"),
  });
}
function carrying(character: CharacterDocument, equipped: string[], ...weapons: string[]) {
  character.state.loadout.inventory = weapons.map((slug) => ({
    id: slug,
    entityId: `srd521.equipment.weapon.${slug}`,
    quantity: 1,
  }));
  character.state.loadout.equippedItemIds = equipped;
  character.state.loadout.selectedWeaponMasteryIds = [];
  return character;
}
const attackWith = (character: CharacterDocument, itemId: string) => {
  const attack = evaluate(character).attacks.find((found) => found.itemId === itemId);
  if (!attack) throw new Error(`No attack with ${itemId}`);
  return attack;
};
const modifier = (character: CharacterDocument, ability: string) =>
  Number(evaluate(character).facts[`ability.${ability}.modifier`]);

describe("Pact of the Blade", () => {
  const bond = (character: CharacterDocument, weapon: string) =>
    proposeAction(
      { character, packages },
      { actionId: "action.pact-weapon", effectSelection: weapon },
    );
  const warlock = () =>
    carrying(
      build("warlock", 5, [
        "pact-of-the-blade",
        "thirsting-blade",
        "eldritch-mind",
        "devil-s-sight",
        "misty-visions",
      ]),
      [],
      "greatsword",
      "longbow",
      "dagger",
    );

  it("attacks with Charisma and proficiency, and offers the extra damage types", () => {
    const character = warlock();
    expect(errors(character)).toEqual([]);
    const before = attackWith(character, "greatsword");
    expect(before).toMatchObject({ proficient: false, ability: "strength" });
    const bonded = { ...character, state: bond(character, "greatsword").nextState };
    const charisma = modifier(character, "charisma");
    const attack = attackWith(bonded, "greatsword");
    expect(attack).toMatchObject({
      proficient: true,
      ability: "charisma",
      attackBonus: charisma + 3,
      damage: { bonus: charisma, alternativeTypes: ["necrotic", "psychic", "radiant"] },
    });
    expect(attack.instructions?.join(" ")).toContain("Thirsting Blade: attack twice");
    expect(attack.instructions?.join(" ")).not.toContain("Eldritch Smite");
    expect(attackWith(bonded, "dagger")).toEqual(attackWith(character, "dagger"));
    expect(evaluate(bonded).traces[attack.traceId]?.result).toBe(attack.attackBonus);
    expect(evaluate(bonded).facts["attackAction.attacks"]).toBe(1);
  });

  it("offers only Melee weapons, moves the bond and keeps it after a rest", () => {
    const character = warlock();
    expect(bond(character, "longbow").applicable).toBe(false);
    const first = { ...character, state: bond(character, "greatsword").nextState };
    const second = { ...first, state: bond(first, "dagger").nextState };
    expect(second.state.activeEffectSelections[pactWeapon]).toBe("dagger");
    expect(attackWith(second, "greatsword").proficient).toBe(false);
    const rested = proposeRest({ character: second, packages }, { event: "long-rest" }).nextState;
    expect(rested.activeEffectIds).toContain(pactWeapon);
  });

  it("explains that a weapon is missing, and ignores a status without the invocation", () => {
    const unarmed = carrying(warlock(), []);
    expect(evaluate(unarmed).actions.find(({ id }) => id === "action.pact-weapon")).toMatchObject({
      available: false,
      reasons: ["You have no weapon that this action can use."],
    });
    const fighter = carrying(build("fighter", 1), [], "dagger");
    const before = attackWith(fighter, "dagger");
    fighter.state.activeEffectIds = [pactWeapon];
    fighter.state.activeEffectSelections = { [pactWeapon]: "dagger" };
    expect(attackWith(fighter, "dagger")).toEqual(before);
  });
});

describe("Sacred Weapon", () => {
  const imbue = (character: CharacterDocument, weapon: string) =>
    proposeAction(
      { character, packages },
      { actionId: "action.sacred-weapon", effectSelection: weapon },
    );

  it("adds Charisma to the attack, but not to the damage, of a held weapon", () => {
    const character = carrying(build("paladin", 3), ["longsword"], "longsword", "mace");
    const before = attackWith(character, "longsword");
    expect(imbue(character, "mace").applicable).toBe(false);
    const used = imbue(character, "longsword");
    expect(used.applicable).toBe(true);
    const imbued = { ...character, state: used.nextState };
    const after = attackWith(imbued, "longsword");
    expect(after.attackBonus).toBe(
      before.attackBonus + Math.max(1, modifier(character, "charisma")),
    );
    expect(after.damage).toEqual({ ...before.damage, alternativeTypes: ["radiant"] });
    expect(attackWith(imbued, "mace")).toEqual(attackWith(character, "mace"));
    expect(
      proposeRest({ character: imbued, packages }, { event: "short-rest" }).nextState
        .activeEffectIds,
    ).not.toContain(sacredWeapon);
  });

  it("adds at least 1", () => {
    const character = carrying(build("paladin", 3), ["longsword"], "longsword");
    character.build.abilityScores.charisma = 8;
    const before = attackWith(character, "longsword").attackBonus;
    const imbued = { ...character, state: imbue(character, "longsword").nextState };
    expect(modifier(character, "charisma")).toBeLessThan(1);
    expect(attackWith(imbued, "longsword").attackBonus).toBe(before + 1);
  });
});

describe("Primal Knowledge", () => {
  const rage = "srd521.effect.barbarian.rage";
  const skills = ["acrobatics", "intimidation", "perception", "stealth", "survival"];
  const raging = (level: number) => {
    const character = build("barbarian", level);
    character.state.activeEffectIds = [rage];
    return character;
  };

  it("adds Strength checks with the Advantage of Rage while it is active", () => {
    const options = (character: CharacterDocument) =>
      Object.keys(evaluate(character).d20Tests).filter((id) => /^skill\..*\.strength$/u.test(id));
    expect(options(raging(2))).toEqual([]);
    expect(options(build("barbarian", 3))).toEqual([]);
    const character = raging(3);
    expect(options(character)).toEqual(skills.map((skill) => `skill.${skill}.strength`));
    const { d20Tests } = evaluate(character);
    for (const skill of skills) {
      const own = d20Tests[`skill.${skill}`];
      const test = d20Tests[`skill.${skill}.strength`];
      expect(test).toMatchObject({
        ability: "strength",
        rollMode: "advantage",
        proficiency: own?.proficiency,
      });
      expect(test?.modifier).toBe(
        modifier(character, "strength") + (own?.proficiency.bonus ?? Number.NaN),
      );
      expect(own?.rollMode).toBe("normal");
    }
  });

  it("keeps effects on the skill, but not effects on the other ability", () => {
    const character = raging(3);
    const enhanced = "srd521.status.spell.enhance-ability";
    character.state.activeEffectIds.push(enhanced, "srd521.status.spell.pass-without-trace");
    character.state.activeEffectSelections = { [enhanced]: "dexterity" };
    const { d20Tests } = evaluate(character);
    expect(d20Tests["skill.stealth"]?.advantageSources).toEqual([enhanced]);
    expect(d20Tests["skill.stealth.strength"]?.advantageSources).toEqual([
      "srd521.class-feature.barbarian.rage",
    ]);
    const plain = evaluate(raging(3)).d20Tests;
    for (const id of ["skill.stealth", "skill.stealth.strength"])
      expect(d20Tests[id]?.modifier).toBe((plain[id]?.modifier ?? 0) + 10);
  });
});

describe("Concentration saves and Gift of the Depths", () => {
  const concentration = "savingThrow.constitution.concentration";

  it("gives Advantage with Eldritch Mind only to maintain Concentration", () => {
    const others = ["devil-s-sight", "misty-visions", "armor-of-shadows", "fiendish-vigor"];
    for (const [slug, rollMode] of [
      ["eldritch-mind", "advantage"],
      ["gift-of-the-depths", "normal"],
    ] as const) {
      const character = build("warlock", 5, [slug, ...others]);
      delete character.state.concentrationSpellId;
      expect(evaluate(character).d20Tests[concentration]).toBeUndefined();
      character.state.concentrationSpellId = "srd521.spell.hex";
      const { d20Tests } = evaluate(character);
      const save = d20Tests["savingThrow.constitution"];
      expect(save?.rollMode).toBe("normal");
      expect(d20Tests[concentration]).toMatchObject({ rollMode, modifier: save?.modifier });
    }
  });

  it("gives a Swim Speed equal to the Speed", () => {
    const others = ["devil-s-sight", "misty-visions", "armor-of-shadows", "fiendish-vigor"];
    const speed = (slug: string) =>
      evaluate(build("warlock", 5, [slug, ...others])).facts["speed.swim"];
    expect(speed("eldritch-mind")).toBeUndefined();
    expect(speed("gift-of-the-depths")).toBe(30);
  });
});

describe("Potent Cantrip", () => {
  it("halves the damage of an avoided cantrip, and of no other spell", () => {
    const damages = (level: number) =>
      evaluate(build("wizard", level)).spells.flatMap((spell) =>
        spell.damage.map((damage) => ({ spell, damage })),
      );
    const avoided = ({ damage }: ReturnType<typeof damages>[number]) =>
      damage.onMiss === "half" || damage.savingThrow?.onSuccess === "half";
    const cantrips = (level: number) => damages(level).filter(({ spell }) => spell.level === 0);
    expect(cantrips(2).length).toBeGreaterThan(0);
    expect(cantrips(2).some(avoided)).toBe(false);
    expect(cantrips(3).every(avoided)).toBe(true);
    expect(cantrips(3)[0]?.spell.notes?.join(" ")).toContain("Potent Cantrip");
    const ids = (level: number) =>
      damages(level)
        .filter((found) => found.spell.level > 0 && !avoided(found))
        .map(({ spell }) => spell.id);
    expect(ids(3)).toEqual(expect.arrayContaining(ids(2)));
  });
});

it("describes every weapon enhancement with the shared schema", () => {
  const enhanced = rulesPackage.entities
    .map(({ id, body }) => ({ id, value: (body as Record<string, unknown>).weaponEnhancement }))
    .filter(({ value }) => value !== undefined);
  expect(enhanced.map(({ id }) => id).sort()).toEqual([pactWeapon, sacredWeapon]);
  for (const { id, value } of enhanced)
    expect(weaponEnhancementSchema.safeParse(value).success, id).toBe(true);
});
