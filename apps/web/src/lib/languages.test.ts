import { describe, expect, it } from "vitest";
import { evaluateCharacter } from "../../../../packages/rules-core/src/test/dnd/index.js";
import type { CharacterDocument } from "../../../../packages/rules-core/src/test/dnd/character.js";
import {
  buildCharacter,
  characterBuilderCatalog,
  createLevelUpDraft,
  defaultBuilderDraft,
  druidId,
  fighterId,
  formField,
  levelUpCharacter,
  previewLevelUp,
  rangerId,
  rogueId,
  validateBuilderDraft,
} from "../test/dnd-forms";
import { loadDndData } from "../test/dnd-test-data";

const { rulesPackage } = loadDndData();
const catalog = characterBuilderCatalog(rulesPackage);
const options = { id: "languages", now: new Date("2026-12-13T18:00:00Z") };
const rule = "srd521.rule.languages";
const cant = "srd521.class-feature.rogue.thieves-cant";
const explorer = "srd521.class-feature.ranger.deft-explorer";
const language = (name: string) => `srd521.language.${name}`;
const evaluate = (character: CharacterDocument) =>
  evaluateCharacter({ character, packages: [rulesPackage] });
const codes = (character: CharacterDocument) =>
  evaluate(character).validations.map(({ code }) => code);
const offered = (draft: Parameters<typeof formField>[0], id: string) => {
  const field = formField(draft, catalog, id);
  return field && "options" in field ? field.options.map((option) => option.id) : [];
};

describe("known languages", () => {
  it("gives every character Common and two standard languages", () => {
    const character = buildCharacter(
      defaultBuilderDraft(fighterId, catalog, 1, "Speaker"),
      rulesPackage,
      options,
    );
    const { languages, validations } = evaluate(character);
    expect(validations.filter(({ severity }) => severity === "error")).toEqual([]);
    expect(languages).toHaveLength(3);
    expect(languages[0]).toEqual({
      id: language("common"),
      name: "Common",
      sourceIds: [rule],
    });
  });

  it("offers the rare languages only to the features that allow them", () => {
    const draft = defaultBuilderDraft(rogueId, catalog, 1, "Speaker");
    expect(offered(draft, rule)).not.toContain(language("infernal"));
    expect(offered(draft, rule)).not.toContain(language("common"));
    expect(offered(draft, cant)).toContain(language("infernal"));
    expect(offered(draft, cant)).not.toContain(language("thieves-cant"));
    for (const id of draft.languageSelections[rule] ?? [])
      expect(offered(draft, cant)).not.toContain(id);
    const character = buildCharacter(
      {
        ...draft,
        languageSelections: { ...draft.languageSelections, [cant]: [language("infernal")] },
      },
      rulesPackage,
      options,
    );
    expect(evaluate(character).languages.map(({ name }) => name)).toEqual(
      expect.arrayContaining(["Common", "Thieves’ Cant", "Infernal"]),
    );
  });

  it("grants Druidic without a choice", () => {
    const character = buildCharacter(
      defaultBuilderDraft(druidId, catalog, 1, "Speaker"),
      rulesPackage,
      options,
    );
    expect(character.build.languageChoices.map(({ sourceId }) => sourceId)).toEqual([rule]);
    expect(evaluate(character).languages.map(({ id }) => id)).toContain(language("druidic"));
  });

  it.each([
    [[], "LANGUAGE_COUNT"],
    [[{ sourceId: rule, languageIds: [language("orc")] }], "LANGUAGE_COUNT"],
    [[{ sourceId: rule, languageIds: [language("orc"), language("orc")] }], "DUPLICATE_LANGUAGE"],
    [
      [{ sourceId: rule, languageIds: [language("orc"), language("infernal")] }],
      "LANGUAGE_NOT_ALLOWED",
    ],
    [
      [
        { sourceId: rule, languageIds: [language("orc"), language("giant")] },
        { sourceId: cant, languageIds: [language("elvish")] },
      ],
      "LANGUAGE_SOURCE_NOT_GRANTED",
    ],
  ])("reports invalid saved choices %j", (languageChoices, code) => {
    const character = buildCharacter(
      defaultBuilderDraft(fighterId, catalog, 1, "Speaker"),
      rulesPackage,
      options,
    );
    expect(codes({ ...character, build: { ...character.build, languageChoices } })).toContain(code);
  });

  it("requires the choices in the form", () => {
    const draft = defaultBuilderDraft(rangerId, catalog, 2, "Speaker");
    expect(draft.languageSelections[explorer]).toHaveLength(2);
    expect(
      validateBuilderDraft(
        { ...draft, languageSelections: { ...draft.languageSelections, [explorer]: [] } },
        catalog,
      ),
    ).toContain("Choose 2 languages for Deft Explorer.");
  });

  it("asks for new languages at level up and keeps the earlier ones", () => {
    const ranger = buildCharacter(
      defaultBuilderDraft(rangerId, catalog, 1, "Speaker"),
      rulesPackage,
      options,
    );
    const draft = createLevelUpDraft(ranger, catalog);
    const advanced = levelUpCharacter(ranger, draft, rulesPackage, options);
    expect(advanced.build.languageChoices[0]).toEqual(ranger.build.languageChoices[0]);
    expect(advanced.build.languageChoices[1]).toMatchObject({ sourceId: explorer });
    expect(evaluate(advanced).languages).toHaveLength(5);
    expect(
      previewLevelUp(
        ranger,
        {
          ...draft,
          languageSelections: {
            ...draft.languageSelections,
            [rule]: [language("giant"), language("goblin")],
          },
        },
        rulesPackage,
        options,
      ).issues,
    ).toContain("Earlier language choices cannot change during level up.");
  });

  it("adds Thieves' Cant when a Fighter becomes a Rogue, and keeps it on later levels", () => {
    const draft = defaultBuilderDraft(fighterId, catalog, 1, "Speaker");
    const fighter = buildCharacter(
      { ...draft, abilityScores: { ...draft.abilityScores, strength: 15, dexterity: 14 } },
      rulesPackage,
      options,
    );
    const rogue = levelUpCharacter(
      fighter,
      createLevelUpDraft(fighter, catalog, rogueId),
      rulesPackage,
      options,
    );
    expect(evaluate(rogue).languages).toHaveLength(5);
    const later = levelUpCharacter(
      rogue,
      createLevelUpDraft(rogue, catalog, fighterId),
      rulesPackage,
      options,
    );
    expect(later.build.languageChoices).toEqual(rogue.build.languageChoices);
  });
});
