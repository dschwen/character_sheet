import type { Page } from "@playwright/test";

import {
  CHARACTER_NAME,
  chooseOption,
  expect,
  expectChosen,
  openApp,
  openSection,
  savedCharacter,
  test,
  walkBuilderSteps,
} from "./support";

const idOf = (name: string) => `srd521.class.${name.toLowerCase()}`;

async function create(page: Page, className: string) {
  await openApp(page);
  await page.getByRole("button", { name: "New character" }).click();
  await page.getByRole("button", { name: "D&D 5e (2024)", exact: true }).click();
  const builder = page.getByRole("dialog", { name: "Create a character" });
  await builder.getByLabel("Character name").fill(CHARACTER_NAME);
  await builder
    .getByLabel("Choose a starting class")
    .getByRole("button", { name: `Starting class ${className}` })
    .click();
  await walkBuilderSteps(builder);
}

async function gain(page: Page, current: string, className: string) {
  await page.getByRole("button", { name: "Level up", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Level up character" });
  const classes = dialog.getByLabel("Class to advance");
  await expectChosen(classes, idOf(current));
  await expect(
    dialog.getByText(/(Barbarian requires Strength|Wizard requires Intelligence) 13/),
  ).toBeVisible();
  await chooseOption(classes, { label: `${className} 1 · new class` });
  await expectChosen(classes, idOf(className));
  await dialog.getByRole("button", { name: "Review level up" }).click();
  await dialog.getByRole("button", { name: "Apply level 2" }).click();
  await expect(dialog).toBeHidden();
}

test("a Bard gains a Warlock level with separate Pact Magic slots", async ({ page }) => {
  await create(page, "Bard");
  await gain(page, "Bard", "Warlock");
  const saved = await savedCharacter(page);
  expect(saved.build.levels.map(({ classId }) => classId)).toEqual([idOf("Bard"), idOf("Warlock")]);
  expect(saved.state.loadout.preparedSpells[idOf("Bard")]).toHaveLength(4);
  expect(saved.state.loadout.preparedSpells[idOf("Warlock")]).toHaveLength(2);

  await openSection(page, "Spells");
  for (const label of [
    "Bard spell save DC",
    "Warlock spell save DC",
    "Level 1 slots",
    "Pact Magic level 1 slots",
  ])
    await expect(page.getByText(label, { exact: true })).toBeVisible();

  // The next level continues the class gained last.
  await page.getByRole("button", { name: "Level up", exact: true }).click();
  const classes = page
    .getByRole("dialog", { name: "Level up character" })
    .getByLabel("Class to advance");
  await expectChosen(classes, idOf("Warlock"));
  await expect(classes.locator("option").nth(1)).toHaveText("Bard 2");
});

test("a Cleric and Druid prepares the spells of each class", async ({ page }) => {
  await create(page, "Cleric");
  await gain(page, "Cleric", "Druid");
  const before = await savedCharacter(page);
  await openSection(page, "Spells");
  const control = page.getByRole("region", { name: "Spell preparation" });
  await expect(control).toContainText("Cleric: 4 / 4 chosen");
  await expect(control).toContainText("Druid: 4 / 4 chosen");
  await openSection(page, "Play");
  const druid = page.getByRole("group", { name: "Druid prepared spells", exact: true });
  await expect(page.getByRole("group", { name: "Cleric prepared spells" })).toBeVisible();
  await chooseOption(druid.getByRole("combobox").first(), { label: "Longstrider" });
  await page.getByRole("button", { name: "Take a Long Rest", exact: true }).click();
  await expect(page.locator(".notice")).toContainText("Long Rest applied");
  const after = await savedCharacter(page);
  expect(before.state.loadout.preparedSpells[idOf("Druid")]).not.toContain(
    "srd521.spell.longstrider",
  );
  expect(after.state.loadout.preparedSpells[idOf("Druid")]).toContain("srd521.spell.longstrider");
  expect(after.state.loadout.preparedSpells[idOf("Cleric")]).toEqual(
    before.state.loadout.preparedSpells[idOf("Cleric")],
  );
});
