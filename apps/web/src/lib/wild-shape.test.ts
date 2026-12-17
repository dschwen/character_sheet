import { describe, expect, it } from "vitest";
import {
  characterDocumentSchema,
  type CharacterDocument,
} from "../../../../packages/rules-core/src/test/dnd/character.js";
import { creatureBodySchema, type CreatureBody } from "@dnd/content-schema";
import {
  evaluateCharacter,
  proposeAction,
  proposeRest,
  proposeSpellCast,
  restSelections,
} from "../../../../packages/rules-core/src/test/dnd/index.js";
import {
  buildCharacter,
  characterBuilderCatalog,
  createLevelUpDraft,
  defaultBuilderDraft,
  druidId,
  formField,
  levelUpCharacter,
  previewLevelUp,
  validateBuilderDraft,
} from "../test/dnd-forms";
import { loadDndData } from "../test/dnd-test-data";

const { rulesPackage } = loadDndData();
const packages = [rulesPackage];
const catalog = characterBuilderCatalog(rulesPackage);
const options = { id: "wild-shape", now: new Date("2026-12-14T12:00:00Z") };
const choiceId = "srd521.choice.druid.known-forms";
const statusId = "srd521.status.feature.wild-shape";
const uses = "srd521.resource.druid.wild-shape";
const beast = (name: string) => `srd521.creature.${name}`;
const recommended = ["rat", "riding-horse", "spider", "wolf"].map(beast);

const knownForms = (character: CharacterDocument) =>
  character.build.levels
    .flatMap((level) => level.selectedFeatureChoices)
    .filter((choice) => choice.choiceId === choiceId)
    .flatMap((choice) => choice.optionIds);
const withForms = (draft: ReturnType<typeof defaultBuilderDraft>, forms: string[]) => ({
  ...draft,
  featureChoiceSelections: { ...draft.featureChoiceSelections, [choiceId]: forms },
});
const druid = (level: number, forms?: string[]) => {
  const draft = defaultBuilderDraft(druidId, catalog, level, "Shifter");
  return buildCharacter(
    forms === undefined ? draft : withForms(draft, forms.map(beast)),
    rulesPackage,
    options,
  );
};
const evaluate = (character: CharacterDocument) => evaluateCharacter({ character, packages });
const shift = (character: CharacterDocument, form: string) =>
  proposeAction(
    { character, packages },
    { actionId: "action.wild-shape", effectSelection: beast(form) },
  );
const shifted = (level: number, form: string, forms?: string[]) => {
  const character = druid(level, forms);
  const result = shift(character, form);
  expect(result.validations).toEqual([]);
  return characterDocumentSchema.parse({ ...character, state: result.nextState });
};

describe("Beast stat blocks", () => {
  const creatures = rulesPackage.entities.filter(({ kind }) => kind === "creature");
  const body = (name: string) =>
    creatures.find(({ id }) => id === beast(name))?.body as CreatureBody;

  it("validates every animal of the source", () => {
    expect(creatures).toHaveLength(95);
    for (const creature of creatures) creatureBodySchema.parse(creature.body);
  });

  it("reads statistics, attacks, and conditional damage", () => {
    expect(body("wolf")).toMatchObject({
      size: "Medium",
      armorClass: 12,
      speeds: { walking: 40 },
      abilityScores: { strength: 14, dexterity: 15, constitution: 12 },
      skills: { perception: 5, stealth: 4 },
      senses: { darkvision: 60 },
      challengeRating: 0.25,
    });
    expect(body("giant-spider").actions[0]?.attack?.damages).toEqual([
      { diceCount: 1, diceSize: 8, bonus: 3, type: "piercing" },
      { diceCount: 2, diceSize: 6, bonus: 0, type: "poison" },
    ]);
    expect(body("goat").actions[0]?.attack?.damages[1]).toMatchObject({ replacesFirst: true });
  });
});

describe("known forms", () => {
  it.each([
    [2, 4],
    [3, 4],
    [4, 6],
    [8, 8],
  ])("a level %i Druid knows %i forms, starting with the recommended ones", (level, count) => {
    const forms = knownForms(druid(level));
    expect(forms).toHaveLength(count);
    expect(forms).toEqual(expect.arrayContaining(recommended));
    expect(evaluate(druid(level)).validations.filter((v) => v.severity === "error")).toEqual([]);
  });

  it("offers only Beasts of an allowed Challenge Rating and Speed", () => {
    const offered = (level: number) =>
      JSON.stringify(
        formField(defaultBuilderDraft(druidId, catalog, level, "x"), catalog, choiceId),
      );
    expect(offered(2)).not.toContain(beast("ape"));
    expect(offered(4)).toContain(beast("ape"));
    expect(offered(4)).not.toContain(beast("owl"));
    expect(offered(8)).toContain(beast("owl"));
    for (const other of ["swarm-of-rats", "flying-snake", "giant-elk", "polar-bear"])
      expect(offered(8)).not.toContain(`"${beast(other)}"`);
  });

  it("rejects a form above the Druid's level, a wrong count, and an unknown form", () => {
    const draft = defaultBuilderDraft(druidId, catalog, 2, "Shifter");
    for (const forms of [
      ["rat", "wolf", "spider", "ape"],
      ["rat", "wolf", "spider"],
      ["rat", "wolf", "spider", "dragon"],
    ])
      expect(validateBuilderDraft(withForms(draft, forms.map(beast)), catalog)).not.toEqual([]);
    const character = druid(2);
    for (const choice of character.build.levels[1]?.selectedFeatureChoices ?? [])
      choice.optionIds[0] = beast("ape");
    expect(evaluate(character).validations.map(({ code }) => code)).toContain(
      "CLASS_OPTION_LEVEL_REQUIRED",
    );
  });

  it("adds forms at level 4 and keeps the earlier ones", () => {
    const character = druid(3);
    const draft = createLevelUpDraft(character, catalog);
    const starting = draft.featureChoiceSelections[choiceId] ?? [];
    expect(starting).toHaveLength(6);
    expect(starting.slice(0, 4)).toEqual(recommended);
    const chosen = withForms(draft, [...recommended, beast("ape"), beast("cat")]);
    const next = levelUpCharacter(character, chosen, rulesPackage, options);
    expect(next.build.levels[3]?.selectedFeatureChoices).toContainEqual({
      choiceId,
      optionIds: [beast("ape"), beast("cat")],
    });
    expect(next.build.levels[1]).toEqual(character.build.levels[1]);
    const replaced = withForms(draft, [
      ...recommended.slice(1),
      beast("ape"),
      beast("cat"),
      beast("goat"),
    ]);
    expect(previewLevelUp(character, replaced, rulesPackage, options).issues.join(" ")).toContain(
      "cannot change during level up",
    );
    const fifth = levelUpCharacter(next, createLevelUpDraft(next, catalog), rulesPackage, options);
    expect(knownForms(fifth)).toEqual(knownForms(next));
  });

  it("replaces one form after a Long Rest only", () => {
    const character = druid(4, ["rat", "riding-horse", "spider", "wolf", "cat", "goat"]);
    const selection = restSelections(character, rulesPackage).find(({ id }) => id === choiceId);
    expect(selection?.label).toBe("Known forms");
    expect(selection?.limits).toEqual([{ event: "long-rest", maximum: 1 }]);
    expect(selection?.options.map(({ id }) => id)).toContain(beast("ape"));
    expect(selection?.options.map(({ id }) => id)).not.toContain(beast("owl"));
    const change = (from: string, to: string) => ({
      selectionId: choiceId,
      from: beast(from),
      to: beast(to),
    });
    const rest = (event: "short-rest" | "long-rest", ...changes: ReturnType<typeof change>[]) =>
      proposeRest({ character, packages }, { event, selectionReplacements: changes });
    expect(rest("short-rest", change("rat", "ape")).applicable).toBe(false);
    expect(rest("long-rest", change("rat", "ape"), change("cat", "deer")).applicable).toBe(false);
    expect(rest("long-rest", change("rat", "wolf")).applicable).toBe(false);
    const result = rest("long-rest", change("rat", "ape"));
    expect(result.validations).toEqual([]);
    const next = { ...character, build: result.nextBuild ?? character.build };
    expect(knownForms(next)).toEqual(
      knownForms(character).map((id) => (id === beast("rat") ? beast("ape") : id)),
    );
    expect(evaluate(next).validations.filter((v) => v.severity === "error")).toEqual([]);
  });
});

describe("the assumed form", () => {
  it("spends a use and gives Temporary Hit Points equal to the Druid level", () => {
    const character = druid(5);
    const action = evaluate(character).actions.find(({ id }) => id === "action.wild-shape");
    expect(action?.parameters).toMatchObject({
      temporaryHitPoints: 5,
      amount: { label: "Hours in the form", value: 2 },
    });
    expect(shift(character, "wolf").nextState).toEqual({
      ...character.state,
      temporaryHitPoints: 5,
      activeEffectIds: [statusId],
      activeEffectSelections: { [statusId]: beast("wolf") },
      expendedResources: { ...character.state.expendedResources, [uses]: 1 },
    });
  });

  it("needs a known form", () => {
    const character = druid(2);
    expect(shift(character, "ape").validations.map(({ code }) => code)).toContain(
      "ACTION_EFFECT_SELECTION_INVALID",
    );
    expect(
      proposeAction({ character, packages }, { actionId: "action.wild-shape" }).applicable,
    ).toBe(false);
  });

  it("replaces statistics but keeps Hit Points and mental ability scores", () => {
    const before = evaluate(druid(5));
    const after = evaluate(shifted(5, "wolf"));
    expect(after.validations.filter((v) => v.severity === "error")).toEqual([]);
    expect(after.facts).toMatchObject({
      "ability.strength.score": 14,
      "ability.dexterity.score": 15,
      "ability.constitution.score": 12,
      "ability.wisdom.score": before.facts["ability.wisdom.score"],
      armorClass: 12,
      "speed.walking": 40,
      "species.size": "medium",
      "hitPoints.maximum": before.facts["hitPoints.maximum"],
    });
    expect(after.values["sense.darkvision.range"]?.value).toBe(60);
  });

  it("applies every form that a Druid can know", () => {
    const others = recommended.slice(0, 3).map((id) => id.replace("srd521.creature.", ""));
    const fillers = [...others, "cat", "goat", "deer", "ape", "boar"];
    const forms = catalog.classes[druidId].featureChoices
      .flatMap((choice) => (choice.id === choiceId ? choice.options : []))
      .map(({ id }) => id.replace("srd521.creature.", ""));
    expect(forms).toHaveLength(64);
    for (const form of forms) {
      const known = [form, ...fillers.filter((name) => name !== form)].slice(0, 8);
      const body = rulesPackage.entities.find(({ id }) => id === beast(form))?.body as CreatureBody;
      const result = evaluate(shifted(8, form, known));
      expect(result.validations, form).toEqual([]);
      expect(result.facts, form).toMatchObject({
        armorClass: body.armorClass,
        "speed.walking": body.speeds.walking,
      });
      expect(
        result.attacks.filter(({ id }) => id.startsWith("attack.form.")),
        form,
      ).toHaveLength(body.actions.filter(({ attack }) => attack !== undefined).length);
    }
  }, 30_000);

  it("gains proficiencies and uses a higher modifier of the stat block", () => {
    const { facts, d20Tests, proficiencies } = evaluate(shifted(5, "wolf"));
    const wisdom = Number(facts["ability.wisdom.modifier"]);
    expect(proficiencies.skills.perception?.level).toBe("proficient");
    expect(d20Tests["skill.perception"]?.modifier).toBe(Math.max(5, wisdom + 3));
    // Dexterity +2 and Proficiency Bonus +3 are higher than the Stealth +4 of the stat block.
    expect(d20Tests["skill.stealth"]?.modifier).toBe(5);
    const low = evaluate(shifted(2, "panther", ["rat", "panther", "spider", "wolf"]));
    // Stealth +7 is higher than Dexterity +3 and Proficiency Bonus +2.
    expect(low.d20Tests["skill.stealth"]?.modifier).toBe(7);
  });

  it("has the attacks of the form in place of weapons and merged equipment", () => {
    const character = shifted(5, "wolf");
    const ids = evaluate(character).attacks.map(({ id }) => id);
    expect(ids).toEqual(["attack.unarmed-strike", "attack.form.bite"]);
    expect(evaluate(character).attacks[1]).toMatchObject({
      name: "Wolf: Bite",
      attackBonus: 4,
      ability: "strength",
      damage: { diceCount: 1, diceSize: 6, bonus: 2, type: "piercing" },
    });
    character.state.activeEffectParameters[statusId] = { equipment: "worn" };
    const worn = evaluate(character);
    expect(worn.validations).toEqual([]);
    expect(worn.attacks.length).toBeGreaterThan(2);
    expect(Number(worn.facts.armorClass)).toBeGreaterThan(12);
  });

  it("offers additional damage and saving throws of a form", () => {
    const forms = ["rat", "constrictor-snake", "spider", "boar"];
    const boar = evaluate(shifted(2, "boar", forms)).attacks[1];
    expect(boar?.damageModes?.map(({ name }) => name)).toEqual([
      "Normal",
      expect.stringMatching(/^Extra piercing damage if .*moved 20\+ feet/),
    ]);
    const snake = shifted(2, "constrictor-snake", forms);
    const constrict = evaluate(snake).actions.find(({ id }) => id === "action.form.constrict");
    expect(constrict?.parameters?.rolls).toEqual([
      {
        id: "damage-0",
        label: "Bludgeoning damage",
        diceCount: 3,
        diceSize: 4,
        modifier: 0,
        savingThrow: { ability: "strength", difficultyClass: 12, onSuccess: "none" },
      },
    ]);
    expect(
      proposeAction({ character: snake, packages }, { actionId: "action.form.constrict" })
        .applicable,
    ).toBe(true);
  });

  it("prevents spellcasting and keeps Concentration", () => {
    const character = druid(5);
    character.state.concentrationSpellId = "srd521.spell.entangle";
    character.state.loadout.preparedSpells[druidId]?.splice(0, 1, "srd521.spell.entangle");
    const next = { ...character, state: shift(character, "wolf").nextState };
    expect(next.state.concentrationSpellId).toBe("srd521.spell.entangle");
    expect(
      proposeSpellCast(
        { character: next, packages },
        { spellId: "srd521.spell.druidcraft" },
      ).validations.map(({ code }) => code),
    ).toContain("SPELL_CAST_PREVENTED_BY_EFFECT");
  });

  it("ends when Incapacitated or at 0 Hit Points", () => {
    const character = shifted(5, "wolf");
    character.state.conditionIds = ["srd521.condition.stunned"];
    expect(evaluate(character).facts["form.active"]).toBeUndefined();
    character.state.conditionIds = [];
    character.state.currentHitPoints = 0;
    expect(evaluate(character).facts["form.active"]).toBeUndefined();
  });

  it("ends after a Long Rest, not after a Short Rest", () => {
    const character = shifted(5, "wolf");
    const rest = (event: "short-rest" | "long-rest") =>
      proposeRest({ character, packages }, { event }).nextState.activeEffectIds;
    expect(rest("short-rest")).toEqual([statusId]);
    expect(rest("long-rest")).toEqual([]);
  });
});
