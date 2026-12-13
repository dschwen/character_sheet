import { describe, expect, it } from "vitest";
import { evaluateCharacter } from "@dnd/rules-core";
import {
  buildCharacter,
  characterBuilderCatalog,
  defaultBuilderDraft,
  fighterId,
  bardId,
  monkId,
  missingToolCandidates,
  missingToolSources,
  recordTools,
  updateAdvancementFeatSelection,
  updateBuilderBackground,
  type BuilderClassId,
} from "../test/dnd-forms";
import { loadWebData } from "./server-data";

const { rulesPackage, fixtures } = loadWebData();
const catalog = characterBuilderCatalog(rulesPackage);
const soldier = "srd521.background.soldier";
const skilled = "srd521.feat.origin.skilled";
const dice = "srd521.tool.dice";
const lute = "srd521.tool.lute";
const now = new Date("2026-11-16T12:00:00Z");
function legacy(classId: BuilderClassId = fighterId, level = 1) {
  const character = buildCharacter(
    defaultBuilderDraft(classId, catalog, level, "Legacy"),
    rulesPackage,
    { id: "legacy", now },
  );
  delete character.build.toolProficiencyChoices;
  return character;
}
describe("explicit legacy tool choices", () => {
  it("does not assume tools when inspecting a real older Fighter save", () => {
    const fixture = fixtures.find(({ filename }) => filename === "fighter-1.json");
    if (!fixture) throw new Error("Missing Fighter fixture");
    const character = fixture.character;
    const before = structuredClone(character);
    expect(missingToolSources(character, catalog)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sourceId: soldier, minimum: 1, maximum: 1 }),
        expect.objectContaining({ sourceId: skilled, minimum: 0, maximum: 0 }),
      ]),
    );
    expect(recordTools(character, catalog, {}).character).toBeUndefined();
    expect(character).toEqual(before);
    expect(
      recordTools(character, catalog, { [soldier]: [dice] }, now).character?.build
        .toolProficiencyChoices,
    ).toContainEqual({ sourceId: soldier, toolIds: [dice] });
  });
  it.each([fighterId, bardId, monkId] as const)(
    "resolves %s from metadata, without requiring advancement eligibility",
    (classId) => {
      const character = legacy(classId, catalog.classes[classId].builder.supportedLevelMaximum);
      character.state.currentHitPoints = 2;
      const before = structuredClone(character);
      const sources = missingToolSources(character, catalog);
      const selections: Record<string, string[]> = {};
      for (const source of sources)
        selections[source.sourceId] = missingToolCandidates(
          character,
          catalog,
          selections,
          source.sourceId,
        ).slice(0, source.maximum);
      const proposal = recordTools(character, catalog, selections, now);
      expect(proposal.issues).toEqual([]);
      const next = proposal.character;
      if (!next) throw new Error(proposal.issues.join(" "));
      expect(next).toEqual({
        ...before,
        build: {
          ...before.build,
          toolProficiencyChoices: sources.map(({ sourceId }) => ({
            sourceId,
            toolIds: selections[sourceId],
          })),
        },
        metadata: {
          ...before.metadata,
          updatedAt: now.toISOString(),
          revision: before.metadata.revision + 1,
        },
      });
      expect(
        evaluateCharacter({ character: next, packages: [rulesPackage] }).validations.filter(
          ({ severity }) => severity === "error",
        ),
      ).toEqual([]);
      expect(character).toEqual(before);
      expect(recordTools(next, catalog, selections).issues).toContain(
        "Original tool choices are already recorded.",
      );
    },
  );
  it("keeps original skills and repeated feat acquisitions locked", () => {
    let draft = defaultBuilderDraft(fighterId, catalog, 5, "Repeated");
    draft = {
      ...draft,
      originFeatSkillIds: draft.originFeatSkillIds.slice(0, 2),
      toolProficiencySelections: { ...draft.toolProficiencySelections, [skilled]: [lute] },
    };
    draft = updateAdvancementFeatSelection(draft, catalog, 0, {
      featId: skilled,
      abilityScoreIncreases: {},
      skillIds: [],
      toolIds: ["srd521.tool.horn", "srd521.tool.flute", "srd521.tool.viol"],
    });
    const character = buildCharacter(draft, rulesPackage, { id: "repeated", now });
    delete character.build.toolProficiencyChoices;
    const before = structuredClone(character);
    expect(
      missingToolSources(character, catalog).find(({ sourceId }) => sourceId === skilled),
    ).toMatchObject({ minimum: 1, maximum: 1 });
    expect(missingToolCandidates(character, catalog, {}, skilled)).not.toContain(
      "srd521.tool.horn",
    );
    const proposal = recordTools(character, catalog, { [soldier]: [dice], [skilled]: [lute] }, now);
    expect(proposal.issues).toEqual([]);
    expect(proposal.character?.build.levels).toEqual(before.build.levels);
    expect(proposal.character?.build.proficiencyChoices).toEqual(before.build.proficiencyChoices);
    expect(character).toEqual(before);
  });
  it.each([
    {},
    { [soldier]: [lute] },
    { [soldier]: [dice, dice] },
    { [soldier]: ["srd521.tool.fake"] },
    { [soldier]: [dice], [skilled]: [lute] },
    { [soldier]: [dice], "srd521.class.wizard": [lute] },
  ])("rejects incomplete, ineligible, over-budget or foreign selections: %j", (selections) => {
    expect(recordTools(legacy(), catalog, selections).character).toBeUndefined();
  });
  it("excludes fixed grants and prevents the same choice across sources", () => {
    const draft = updateBuilderBackground(
      defaultBuilderDraft(monkId, catalog, 1, "Monk"),
      catalog,
      "srd521.background.acolyte",
    );
    const character = buildCharacter(draft, rulesPackage, { id: "fixed", now });
    delete character.build.toolProficiencyChoices;
    expect(missingToolCandidates(character, catalog, {}, monkId)).not.toContain(
      "srd521.tool.calligraphers-supplies",
    );
    const fighter = legacy();
    fighter.build.proficiencyChoices.skills = fighter.build.proficiencyChoices.skills.filter(
      ({ sourceId }) => sourceId !== skilled,
    );
    expect(
      recordTools(fighter, catalog, {
        [soldier]: [dice],
        [skilled]: [dice, lute, "srd521.tool.horn"],
      }).character,
    ).toBeUndefined();
  });
  it("can explicitly confirm that a fixed-grant background has no missing tool allowance", () => {
    const draft = updateBuilderBackground(
      defaultBuilderDraft(fighterId, catalog, 1, "Fixed"),
      catalog,
      "srd521.background.acolyte",
    );
    const character = buildCharacter(draft, rulesPackage, { id: "fixed-only", now });
    delete character.build.toolProficiencyChoices;
    const before = structuredClone(character);
    const proposal = recordTools(character, catalog, {}, now);
    expect(proposal.issues).toEqual([]);
    expect(proposal.character?.build.toolProficiencyChoices).toEqual([
      { sourceId: skilled, toolIds: [] },
    ]);
    expect(proposal.character?.loadout).toEqual(before.loadout);
    expect(character).toEqual(before);
  });
  it("refuses ambiguous or incomplete acquisition histories without inventing records", () => {
    for (const incomplete of [true, false]) {
      const character = legacy(fighterId, 5);
      const acquisitionLevel = character.build.levels[3];
      if (!acquisitionLevel) throw new Error("Missing acquisition level");
      if (incomplete)
        acquisitionLevel.featSelections = [{ featId: skilled, abilityScoreIncreases: {} }];
      else delete acquisitionLevel.featSelections;
      const before = structuredClone(character);
      expect(recordTools(character, catalog, { [soldier]: [dice] }).character).toBeUndefined();
      expect(character).toEqual(before);
    }
  });
});
