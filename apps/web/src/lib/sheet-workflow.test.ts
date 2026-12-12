import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import fixture from "../../../../packages/test-fixtures/system-workflows/dnd5e-sheet.json";
import {
  evaluateSheet,
  loadSheetDefinition,
  proposeSheetAction,
} from "../../../../packages/system-workflows/sheet.mjs";
import { GeneratedSheet } from "../components/generated-sheet";

const inputs = { build: { constitution: 2 }, state: { health: 6, levelOneSlots: 1 } };

describe("generated sheet workflow", () => {
  it("renders an independent rules package and applies its resource changes", () => {
    const definition = loadSheetDefinition(fixture);
    const render = () =>
      renderToStaticMarkup(
        createElement(GeneratedSheet, {
          name: "Nera",
          definition,
          inputs,
          onChange: () => undefined,
          onDisplayRoll: () => undefined,
        }),
      );
    expect(render()).toContain("Maximum hit points 10");
    expect(render()).toContain("Level 1 spell slots (2 max)");
    const useSlot = definition.actions["use-slot"];
    const rest = definition.actions["finish-long-rest"];
    if (!useSlot || !rest) throw new Error("Missing fixture action.");
    expect(proposeSheetAction(evaluateSheet(definition, inputs), useSlot)).toEqual({
      type: "update",
      changes: { levelOneSlots: 0 },
    });
    expect(proposeSheetAction(evaluateSheet(definition, inputs), rest)).toEqual({
      type: "update",
      changes: { levelOneSlots: 2, health: 10 },
    });

    const exhausted = { ...inputs, state: { ...inputs.state, levelOneSlots: 0 } };
    expect(proposeSheetAction(evaluateSheet(definition, exhausted), useSlot)).toBeUndefined();
  });

  it("uses a formula change for presentation and resource bounds", () => {
    const adjusted = structuredClone(fixture);
    adjusted.facts.maximumHealth.args[0] = 10;
    const definition = loadSheetDefinition(adjusted);
    const view = evaluateSheet(definition, inputs);
    expect(view.text("Maximum hit points {facts.maximumHealth}")).toBe("Maximum hit points 12");
    expect(view.accepts("health", 12)).toBe(true);
    expect(view.accepts("health", 13)).toBe(false);
  });
});
