import { CHARACTER_NAME, chooseOption, expect, openApp, savedCharacter, test } from "./support";

test("creation explains classes and backgrounds and limits ability scores by method", async ({
  page,
}) => {
  await openApp(page);
  await page.getByRole("button", { name: "New character" }).click();
  await page.getByRole("button", { name: "D&D 5e (2024)", exact: true }).click();
  const builder = page.getByRole("dialog", { name: "Create a character" });
  await builder.getByLabel("Character name").fill(CHARACTER_NAME);

  const warlock = builder
    .getByLabel("Choose a starting class")
    .getByRole("button", { name: /Starting class Warlock/ });
  await expect(warlock).toContainText("pact with an otherworldly being");
  await expect(warlock).toContainText("Primary ability: Charisma");
  await warlock.click();
  await expect(
    builder.getByLabel("Choose a background").getByRole("button", { name: /Soldier/ }),
  ).toContainText("Ability scores: Strength, Dexterity, Constitution (+2/+1 or +1/+1/+1)");
  await expect(
    builder.getByRole("button", { name: /^Eldritch Invocation Pact of the Chain/ }),
  ).toContainText("You learn the Find Familiar spell");

  const steps = builder.getByRole("navigation", { name: "Character creation steps" });
  await steps.getByRole("button", { name: /Abilities/ }).click();
  const scores = builder.getByRole("group", { name: "Base ability scores" });
  const score = (name: string) => scores.getByLabel(name, { exact: true });
  await expect(score("Charisma")).toHaveValue("15");
  await expect(score("Strength")).toHaveValue("8");
  await chooseOption(score("Strength"), "15");
  await expect(score("Charisma")).toHaveValue("8");

  const method = builder.getByLabel("Ability score method");
  await chooseOption(method, { label: "Point buy" });
  await expect(scores).toContainText("27 of 27 points spent");
  await score("Charisma").fill("10");
  await expect(scores).toContainText("29 of 27 points spent");
  const problem = "Point buy allows 27 points. These ability scores cost 29.";
  await steps.getByRole("button", { name: /Review/ }).click();
  await expect(builder).toContainText(problem);
  await steps.getByRole("button", { name: /Abilities/ }).click();
  await score("Intelligence").fill("10");
  await expect(scores).toContainText("27 of 27 points spent");
  await expect(builder).not.toContainText(problem);
  await steps.getByRole("button", { name: /Review/ }).click();
  await expect(builder).toContainText("Point buy");
  await builder.getByRole("button", { name: "Create character" }).click();
  await expect(page.getByRole("heading", { level: 1, name: CHARACTER_NAME })).toBeVisible();
  expect((await savedCharacter(page)).build.abilityScores).toMatchObject({
    strength: 15,
    intelligence: 10,
    charisma: 10,
  });
});
