import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { characterDocumentSchema, type CharacterDocument } from "./test/dnd/character.js";
import { authoringIrSchema, contentEntitySchema, packageManifestSchema } from "@dnd/content-schema";
import type { LoadedRulesPackage } from "@dnd/rules-api";

import { proposeAction } from "./test/dnd/action-transition.js";
import { evaluateCharacter } from "./test/dnd/package-rules.js";
import { proposeRest } from "./test/dnd/rest.js";

const packageRoot = new URL("../../content-srd-5.2.1/generated/", import.meta.url);
const fixturesRoot = new URL("../../test-fixtures/", import.meta.url);
const authoringIrFiles = [
  "fighter.second-wind.json",
  "fighting-style.defense.json",
  "origin.savage-attacker.json",
  "fighter.action-surge.json",
  "fighter.tactical-mind.json",
  "fighter.extra-attack.json",
  "champion.improved-critical.json",
  "champion.remarkable-athlete.json",
  "feat.ability-score-improvement.json",
] as const;

function readJson(url: URL): unknown {
  return JSON.parse(readFileSync(url, "utf8"));
}

function loadRulesPackage(): LoadedRulesPackage {
  return {
    manifest: packageManifestSchema.parse(readJson(new URL("manifest.json", packageRoot))),
    entities: contentEntitySchema.array().parse(readJson(new URL("entities.json", packageRoot))),
    authoringIr: authoringIrFiles.map((file) =>
      authoringIrSchema.parse(readJson(new URL(`authoring-ir/${file}`, packageRoot))),
    ),
  };
}

function loadCharacter(): CharacterDocument {
  return characterDocumentSchema.parse(
    readJson(new URL("characters/fighter-5.json", fixturesRoot)),
  );
}

describe("evaluateCharacter Fighter level-5 vertical slice", () => {
  it("matches the reviewed level-5 golden outputs and traces", () => {
    const expected = readJson(new URL("expected/fighter-5.json", fixturesRoot)) as {
      values: Record<string, number>;
      rollModes: Record<string, string>;
      actions: Record<string, Record<string, unknown>>;
      validationCodes: string[];
    };
    const evaluation = evaluateCharacter({
      character: loadCharacter(),
      packages: [loadRulesPackage()],
    });

    expect(
      Object.fromEntries(
        Object.keys(expected.values).map((id) => [id, evaluation.values[id]?.value]),
      ),
    ).toEqual(expected.values);
    expect(
      Object.fromEntries(
        Object.keys(expected.rollModes).map((id) => [id, evaluation.d20Tests[id]?.rollMode]),
      ),
    ).toEqual(expected.rollModes);
    for (const [actionId, action] of Object.entries(expected.actions)) {
      expect(evaluation.actions.find((candidate) => candidate.id === actionId)).toMatchObject(
        action,
      );
    }
    expect(evaluation.resources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "srd521.resource.fighter.second-wind",
          maximum: 3,
          current: 2,
        }),
        expect.objectContaining({
          id: "srd521.resource.fighter.action-surge",
          maximum: 1,
          current: 1,
        }),
      ]),
    );
    expect(evaluation.attacks).toHaveLength(5);
    expect(evaluation.attacks.find(({ id }) => id === "attack.unarmed-strike")).toMatchObject({
      attackBonus: 7,
      criticalHitThreshold: 19,
      damage: { flat: 1, bonus: 4, type: "bludgeoning" },
    });
    expect(evaluation.attacks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          weaponId: "srd521.equipment.weapon.greatsword",
          criticalHitThreshold: 19,
          mastery: { property: "graze", enabled: true },
        }),
        expect.objectContaining({
          weaponId: "srd521.equipment.weapon.longbow",
          criticalHitThreshold: 19,
          mastery: { property: "slow", enabled: true },
        }),
      ]),
    );
    expect(evaluation.validations.map((message) => message.code)).toEqual(expected.validationCodes);
    expect(evaluation.coverageWarnings).toHaveLength(9);

    for (const [id, value] of Object.entries(evaluation.values)) {
      expect(evaluation.traces[value.traceId], `Missing trace for ${id}`).toBeDefined();
      expect(evaluation.traces[value.traceId]?.result).toBe(value.value);
    }
    expect(evaluation.traces.initiative?.sourceReferences).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          entityId: "srd521.subclass-feature.fighter.champion.remarkable-athlete",
          page: 49,
        }),
      ]),
    );
    expect(evaluation.traces["weaponAttacks.criticalHitThreshold"]?.sourceReferences).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          entityId: "srd521.subclass-feature.fighter.champion.improved-critical",
          page: 49,
        }),
      ]),
    );
    expect(evaluation.traces["attackAction.attacks"]?.sourceReferences).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          entityId: "srd521.class-feature.fighter.extra-attack",
          page: 48,
        }),
      ]),
    );
  });

  it("spends Action Surge atomically without requiring a roll", () => {
    const character = loadCharacter();
    const input = { character, packages: [loadRulesPackage()] };

    const proposal = proposeAction(input, { actionId: "action.action-surge" });
    const invalid = proposeAction(input, {
      actionId: "action.action-surge",
      rolls: [1],
    });

    expect(proposal.applicable).toBe(true);
    expect(proposal.nextState.expendedResources["srd521.resource.fighter.action-surge"]).toBe(1);
    expect(proposal.changes.map((change) => change.path)).toEqual([
      "state.expendedResources.srd521.resource.fighter.action-surge",
    ]);
    expect(character.state.expendedResources["srd521.resource.fighter.action-surge"]).toBe(0);
    expect(invalid.applicable).toBe(false);
    expect(invalid.changes).toEqual([]);
    expect(invalid.validations.map((message) => message.code)).toContain(
      "ACTION_ROLLS_NOT_EXPECTED",
    );
  });

  it("recharges Action Surge and the scaled Second Wind resource", () => {
    const character = loadCharacter();
    const depleted: CharacterDocument = {
      ...character,
      state: {
        ...character.state,
        expendedResources: {
          "srd521.resource.fighter.second-wind": 3,
          "srd521.resource.fighter.action-surge": 1,
        },
      },
    };
    const input = { character: depleted, packages: [loadRulesPackage()] };

    const shortRest = proposeRest(input, { event: "short-rest" });
    const longRest = proposeRest(input, { event: "long-rest" });

    expect(shortRest.nextState.expendedResources).toMatchObject({
      "srd521.resource.fighter.second-wind": 2,
      "srd521.resource.fighter.action-surge": 0,
    });
    expect(longRest.nextState.expendedResources).toMatchObject({
      "srd521.resource.fighter.second-wind": 0,
      "srd521.resource.fighter.action-surge": 0,
    });
  });

  it("adds Tactical Mind to a failed check and keeps the use when it still fails", () => {
    const character = loadCharacter();
    const packages = [loadRulesPackage()];
    const actionId = "action.tactical-mind";
    const secondWind = "srd521.resource.fighter.second-wind";
    const test = (testId: string, appliedActionIds: string[] = []) => ({
      testId,
      appliedActionIds,
    });
    const spent = character.state.expendedResources[secondWind] ?? 0;
    const used = proposeAction(
      { character, packages },
      { actionId, rolls: [6], completedD20Test: test("skill.athletics") },
    );
    expect(used.validations).toEqual([]);
    expect(used.nextState).toEqual({
      ...character.state,
      expendedResources: { ...character.state.expendedResources, [secondWind]: spent + 1 },
    });

    const after = { ...character, state: used.nextState };
    const kept = proposeAction(
      { character: after, packages },
      {
        actionId,
        checkStillFailed: true,
        completedD20Test: test("skill.athletics", [actionId]),
      },
    );
    expect(kept.validations).toEqual([]);
    expect(kept.nextState.expendedResources[secondWind]).toBe(spent);

    const codes = (state: CharacterDocument["state"], request: object) =>
      proposeAction(
        { character: { ...character, state }, packages },
        { actionId, ...request },
      ).validations.map(({ code }) => code);
    for (const completedD20Test of [undefined, test("savingThrow.wisdom")])
      expect(codes(character.state, { rolls: [6], completedD20Test })).toContain(
        "ACTION_COMPLETED_TEST_REQUIRED",
      );
    expect(
      codes(after.state, { rolls: [6], completedD20Test: test("skill.athletics", [actionId]) }),
    ).toContain("ACTION_ALREADY_APPLIED_TO_ROLL");
    for (const completedD20Test of [
      undefined,
      test("skill.athletics"),
      test("skill.athletics", [actionId, `${actionId}.refund`]),
    ])
      expect(codes(after.state, { checkStillFailed: true, completedD20Test })).toEqual([
        "ACTION_REFUND_UNAVAILABLE",
      ]);
    expect(
      codes(after.state, {
        actionId: "action.action-surge",
        checkStillFailed: true,
        completedD20Test: test("skill.athletics", ["action.action-surge"]),
      }),
    ).toContain("ACTION_REFUND_UNAVAILABLE");
  });

  it("keeps the last Second Wind use when Tactical Mind does not help", () => {
    const character = loadCharacter();
    const secondWind = "srd521.resource.fighter.second-wind";
    character.state.expendedResources[secondWind] = 3;
    const kept = proposeAction(
      { character, packages: [loadRulesPackage()] },
      {
        actionId: "action.tactical-mind",
        checkStillFailed: true,
        completedD20Test: {
          testId: "skill.athletics",
          appliedActionIds: ["action.tactical-mind"],
        },
      },
    );
    expect(kept.validations).toEqual([]);
    expect(kept.nextState.expendedResources[secondWind]).toBe(2);
  });

  it("validates subclass, feat, ability increase, and mastery level gates", () => {
    const character = loadCharacter();
    const premature: CharacterDocument = {
      ...character,
      build: {
        ...character.build,
        levels: character.build.levels.slice(0, 2),
        featAbilityScoreIncreases: {
          strength: 1,
        },
      },
    };
    const missingSubclass: CharacterDocument = {
      ...character,
      build: {
        ...character.build,
      },
    };
    missingSubclass.build.subclassIds = [];

    const prematureEvaluation = evaluateCharacter({
      character: premature,
      packages: [loadRulesPackage()],
    });
    const missingSubclassEvaluation = evaluateCharacter({
      character: missingSubclass,
      packages: [loadRulesPackage()],
    });

    expect(prematureEvaluation.validations.map((message) => message.code)).toEqual(
      expect.arrayContaining([
        "SUBCLASS_LEVEL_REQUIRED",
        "GENERAL_FEAT_CHOICE_COUNT",
        "FEAT_LEVEL_PREREQUISITE",
        "FEAT_ABILITY_INCREASE_TOTAL",
        "WEAPON_MASTERY_SELECTION_LIMIT",
      ]),
    );
    expect(missingSubclassEvaluation.validations.map((message) => message.code)).toContain(
      "SUBCLASS_REQUIRED",
    );
  });

  it("is deterministic", () => {
    const input = {
      character: loadCharacter(),
      packages: [loadRulesPackage()],
    };

    expect(evaluateCharacter(input)).toEqual(evaluateCharacter(input));
  });
});
