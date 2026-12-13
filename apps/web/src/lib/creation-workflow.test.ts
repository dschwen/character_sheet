import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import dndFixture from "../../../../packages/test-fixtures/system-workflows/dnd5e-level-one.json";
import {
  evaluateCreation,
  loadCreationPackage,
  setCreationValue,
} from "../../../../packages/system-workflows/creation.mjs";
import { CreationForm } from "../components/creation-form";
import { describeCreation } from "./declared-creation";
import { installedSystem } from "./system-packages.mjs";

const dc20 = installedSystem("dc20").rules("1");

describe("generated character creation", () => {
  it("renders D&D and DC20 definitions through the same form", () => {
    const render = (workflow: typeof dc20.creation) =>
      renderToStaticMarkup(
        createElement(CreationForm, {
          model: describeCreation(
            workflow,
            { name: "", build: workflow.defaults },
            () => undefined,
          ),
          onCancel: () => undefined,
          onComplete: () => undefined,
        }),
      );
    const fixture = structuredClone(dndFixture);
    const basic = loadCreationPackage(fixture).creation;
    expect(render(basic)).toContain("Fighter skill proficiencies");
    expect(render(basic)).toContain('value="srd521.species.human"');
    expect(render(dc20.creation)).toContain("Background masteries");
    expect(render(dc20.creation)).toContain('value="Champion"');

    const skills = fixture.creation.catalogs.fighterSkills;
    const perception = { id: "srd521.skill.perception", label: "Perception training" };
    fixture.creation.catalogs.fighterSkills = skills.map((skill) =>
      skill.id === perception.id ? perception : skill,
    );
    const budget = fixture.creation.budgets.find(({ id }) => id === "skills");
    if (!budget) throw new Error("The D&D fixture needs a skill budget.");
    budget.amount = 3;
    budget.message = "Choose three Fighter skills.";
    fixture.creation.defaults.fighterSkills = [
      ...fixture.creation.defaults.fighterSkills,
      perception.id,
    ];
    const changed = loadCreationPackage(fixture).creation;
    expect(render(changed)).toContain("Perception training");
    expect(evaluateCreation(changed, basic.defaults).issues).toEqual([
      { message: "Choose three Fighter skills." },
    ]);
    expect(evaluateCreation(basic, changed.defaults).issues).not.toHaveLength(0);
    expect(evaluateCreation(changed, changed.defaults).issues).toHaveLength(0);
  });

  it("rejects a standard array with the right total and the wrong scores", () => {
    const { creation } = loadCreationPackage(dndFixture);
    const draft = setCreationValue(
      setCreationValue(creation.defaults, "abilityScores.strength", 14),
      "abilityScores.constitution",
      14,
    );
    expect(evaluateCreation(creation, draft)).toMatchObject({
      issues: [{ message: "Assign each standard array score exactly once." }],
      remaining: { abilityScores: 0 },
    });
  });

  it("rejects a workflow whose budget references a non-numeric field", () => {
    const fixture = structuredClone(dndFixture);
    fixture.creation.budgets[0]?.spends.push({ path: "speciesId", measure: "value" });
    expect(() => loadCreationPackage(fixture)).toThrow("Invalid operand speciesId.");
  });
});
