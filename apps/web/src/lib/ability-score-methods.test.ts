import { describe, expect, it } from "vitest";
import type { FormField } from "./creation-form";
import { packageForms } from "./package-forms";
import { loadDndData } from "../test/dnd-test-data";
import {
  buildCharacter,
  builderClassIds,
  characterBuilderCatalog,
  defaultBuilderDraft,
  fighterId,
  formField,
  validateBuilderDraft,
  type CharacterBuilderDraft,
} from "../test/dnd-forms";

const { rulesPackage } = loadDndData();
const catalog = characterBuilderCatalog(rulesPackage);
const form = packageForms(rulesPackage).form("create");
const options = { id: "scores", now: new Date("2026-12-14T12:00:00Z") };

function act(draft: CharacterBuilderDraft, action: string, value: unknown, ...args: unknown[]) {
  return form.act({ ...draft }, action, { value, args }) as unknown as CharacterBuilderDraft;
}
const start = () => defaultBuilderDraft(fighterId, catalog, 1, "Scores");
const scores = ({ abilityScores }: CharacterBuilderDraft) => Object.values(abilityScores);
const sorted = (draft: CharacterBuilderDraft) => scores(draft).sort((a, b) => b - a);
function scoreFields(draft: CharacterBuilderDraft): readonly FormField[] {
  const group = formField(draft, catalog, "ability-scores");
  if (group?.type !== "group") throw new Error("The ability scores need a group.");
  return group.fields;
}

describe("ability score methods", () => {
  it("starts every class with its suggested standard array", () => {
    for (const classId of builderClassIds) {
      const draft = defaultBuilderDraft(classId, catalog, 1, "Scores");
      expect(draft.abilityScoreMethod).toBe("standard-array");
      expect(sorted(draft)).toEqual([15, 14, 13, 12, 10, 8]);
      expect(validateBuilderDraft(draft, catalog)).toEqual([]);
    }
    expect(start().abilityScores).toEqual({
      strength: 15,
      dexterity: 14,
      constitution: 13,
      intelligence: 8,
      wisdom: 10,
      charisma: 12,
    });
  });

  it("swaps standard array scores and rejects any other set", () => {
    const draft = act(start(), "assignAbilityScore", "15", "charisma");
    expect(draft.abilityScores).toMatchObject({ charisma: 15, strength: 12 });
    expect(sorted(draft)).toEqual([15, 14, 13, 12, 10, 8]);
    expect(act(draft, "assignAbilityScore", "15", "charisma").abilityScores).toEqual(
      draft.abilityScores,
    );
    expect(scoreFields(draft).map(({ type }) => type)).toEqual(Array(6).fill("select"));

    const forged = { ...draft, abilityScores: { ...draft.abilityScores, strength: 15 } };
    const message = "Assign each standard array score once: 15, 14, 13, 12, 10, 8.";
    expect(validateBuilderDraft(forged, catalog)).toContain(message);
    expect(() => buildCharacter(forged, rulesPackage, options)).toThrow(message);
  });

  it("limits point buy to 27 points and scores from 8 to 15", () => {
    let draft = act(start(), "chooseAbilityMethod", "point-cost");
    expect(formField(draft, catalog, "ability-scores")?.help?.[0]).toContain("27 of 27 points");
    expect(validateBuilderDraft(draft, catalog)).toEqual([]);
    expect(scoreFields(draft)[0]).toMatchObject({ type: "integer", min: 8, max: 15 });

    draft = act(draft, "setAbilityScore", 15, "dexterity");
    expect(validateBuilderDraft(draft, catalog)).toContain(
      "Point buy allows 27 points. These ability scores cost 29.",
    );
    draft = act(draft, "setAbilityScore", 8, "wisdom");
    expect(validateBuilderDraft(draft, catalog)).toEqual([]);
    for (const score of [7, 16, Number.NaN])
      expect(
        validateBuilderDraft(act(draft, "setAbilityScore", score, "wisdom"), catalog),
      ).toContain("Wisdom must be a whole number from 8 through 15.");
  });

  it("accepts rolled scores from 3 to 18 and resets them for a stricter method", () => {
    let draft = act(start(), "chooseAbilityMethod", "random");
    draft = act(act(draft, "setAbilityScore", 18, "strength"), "setAbilityScore", 3, "wisdom");
    expect(validateBuilderDraft(draft, catalog)).toEqual([]);
    expect(validateBuilderDraft(act(draft, "setAbilityScore", 19, "wisdom"), catalog)).toContain(
      "Wisdom must be a whole number from 3 through 18.",
    );
    for (const method of ["standard-array", "point-cost"])
      expect(act(draft, "chooseAbilityMethod", method).abilityScores).toEqual(
        start().abilityScores,
      );
    expect(act(draft, "chooseAbilityMethod", "anything")).toEqual(draft);
  });
});

describe("builder descriptions", () => {
  const described = (classId: (typeof builderClassIds)[number]) =>
    catalog.classes[classId].featureChoices.flatMap((choice) => choice.options);

  it("introduces every class and names its primary ability", () => {
    const descriptions = builderClassIds.map((id) => catalog.classes[id].description);
    expect(new Set(descriptions).size).toBe(12);
    for (const text of descriptions)
      expect(text).toMatch(/^A .+\.\nPrimary ability: .+\nHit Die: d\d+ · Complexity: \w+$/);
  });

  it("lists the ability scores, feat, skills and tool of a background", () => {
    expect(catalog.backgrounds["srd521.background.soldier"]?.description).toBe(
      "Ability scores: Strength, Dexterity, Constitution (+2/+1 or +1/+1/+1)\n" +
        "Feat: Savage Attacker\nSkills: Athletics, Intimidation\nTool: one Gaming Set",
    );
  });

  it("describes every feature option with its rules text", () => {
    const all = builderClassIds.flatMap(described);
    for (const option of all) {
      expect(option.description.length, option.id).toBeGreaterThan(20);
      expect(option.description, option.id).not.toMatch(
        /\\n|null|Fighting Style Feat|Circle spells/,
      );
    }
    const text = (id: string) => all.find((option) => option.id.endsWith(id))?.description;
    expect(text("pact-of-the-chain")).toMatch(/^You learn the Find Familiar spell/);
    expect(text("visions-of-distant-realms")).toBe(
      "Prerequisite: Level 9+ Warlock.\nYou can cast Arcane Eye without expending a spell slot.",
    );
    expect(text("land.arid")).toContain("\n3: Blur, Burning Hands, Fire Bolt\n5: Fireball");
    expect(text("blessed-warrior")).toMatch(/^You learn two Cleric cantrips/);
    expect(text("metamagic.twinned")).toMatch(/^Cost: 1 Sorcery Point\.\nWhen you cast/);
  });
});
