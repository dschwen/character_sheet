import { describe, expect, it } from "vitest";

import {
  evaluateCharacter,
  proposeAction,
} from "../../../../packages/rules-core/src/test/dnd/index.js";

import { actionDiceRequest } from "../test/dnd-sheet";
import { rollDice } from "./dice-roll";
import { loadDndData } from "../test/dnd-test-data";
import {
  buildCharacter,
  characterBuilderCatalog,
  defaultBuilderDraft,
  monkId,
} from "../test/dnd-forms";

describe("rules-driven action dice", () => {
  it("uses the Martial Arts die and Wisdom modifier for Wholeness of Body", () => {
    const { rulesPackage } = loadDndData();
    const character = buildCharacter(
      defaultBuilderDraft(monkId, characterBuilderCatalog(rulesPackage), 6, "Healing Monk"),
      rulesPackage,
      { id: "healing-monk", now: new Date("2026-10-09T12:00:00Z") },
    );
    const evaluation = evaluateCharacter({ character, packages: [rulesPackage] });
    const action = evaluation.actions.find(({ id }) => id === "action.wholeness-of-body");
    if (action === undefined) throw new Error("Missing Wholeness of Body.");
    expect(actionDiceRequest(action, evaluation)).toEqual({
      label: "Wholeness Of Body · Healing (minimum 1 HP)",
      diceCount: 1,
      diceSize: 8,
      modifier: 2,
    });
  });
  it("derives and rolls Second Wind's 1d10 plus Fighter-level healing", () => {
    const { fixtures, rulesPackage } = loadDndData();
    const fixture = fixtures.find(({ filename }) => filename === "fighter-5.json");
    if (fixture === undefined) throw new Error("Fighter fixture is missing.");
    const evaluation = evaluateCharacter({
      character: fixture.character,
      packages: [rulesPackage],
    });
    const action = evaluation.actions.find(({ id }) => id === "action.second-wind");
    if (action === undefined) throw new Error("Second Wind action is missing.");

    expect(actionDiceRequest(action, evaluation)).toEqual({
      label: "Second Wind · Healing",
      diceCount: 1,
      diceSize: 10,
      modifier: 5,
    });
    const request = actionDiceRequest(action, evaluation);
    if (request === undefined) throw new Error("Second Wind roll was not created.");
    const result = rollDice(request, () => 0.39);
    expect(result).toMatchObject({ dice: [4], modifier: 5, total: 9 });

    const proposal = proposeAction(
      { character: fixture.character, packages: [rulesPackage] },
      { actionId: action.id, rolls: [...result.dice] },
    );
    expect(proposal.applicable).toBe(true);
    expect(proposal.nextState.currentHitPoints).toBe(fixture.character.state.currentHitPoints + 9);
  });

  it("does not invent dice for actions without transition rolls", () => {
    const { fixtures, rulesPackage } = loadDndData();
    const fixture = fixtures.find(({ filename }) => filename === "fighter-5.json");
    if (fixture === undefined) throw new Error("Fighter fixture is missing.");
    const evaluation = evaluateCharacter({
      character: fixture.character,
      packages: [rulesPackage],
    });
    const action = evaluation.actions.find(({ id }) => id === "action.action-surge");
    if (action === undefined) throw new Error("Action Surge action is missing.");

    expect(actionDiceRequest(action, evaluation)).toBeUndefined();
  });
});
