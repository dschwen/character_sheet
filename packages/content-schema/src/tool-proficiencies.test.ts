import { describe, expect, it } from "vitest";
import { toolProficiencyChoiceSchema, toolBodySchema } from "./index.js";

describe("shared tool proficiency schemas", () => {
  const body = {
    category: "musical-instrument",
    ability: "charisma",
    checkId: "lute",
    description: "Source description",
    proficiencyRuleId: "test.rule.tools",
  };
  it("accepts bounded category choices and individual explicit tool pools", () => {
    expect(toolBodySchema.parse(body).ability).toBe("charisma");
    for (const pool of [{ category: "musical-instrument" }, { options: ["test.tool.lute"] }])
      expect(
        toolProficiencyChoiceSchema.safeParse({ minimum: 1, maximum: 1, ...pool }).success,
      ).toBe(true);
  });
  it("rejects absent pools, inverted bounds and unrecognized categories", () => {
    for (const value of [
      { minimum: 1, maximum: 1 },
      { minimum: 2, maximum: 1, category: "artisan" },
      { minimum: 1, maximum: 1, category: "invented" },
    ])
      expect(toolProficiencyChoiceSchema.safeParse(value).success).toBe(false);
  });
  it("requires structured tool metadata rather than a generic container proficiency", () => {
    expect(toolBodySchema.safeParse({ ...body, category: "generic-tool" }).success).toBe(false);
    expect(toolBodySchema.safeParse({ ...body, proficiencyRuleId: undefined }).success).toBe(false);
    expect(toolBodySchema.safeParse({ ...body, ability: "luck" }).success).toBe(false);
  });
});
