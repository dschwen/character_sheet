import { CHARACTER_NAME, expect, openApp, openSection, savedCharacter, test } from "./support";

test("a new Rogue chooses languages and sees them on the sheet", async ({ page }) => {
  await openApp(page);
  await page.getByRole("button", { name: "New character", exact: true }).click();
  await page.getByRole("button", { name: "D&D 5e (2024)", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Create a character" });
  await dialog.getByLabel("Character name").fill(CHARACTER_NAME);
  await dialog
    .getByRole("button", { name: /^Starting class Rogue/i })
    .first()
    .click();
  await dialog.getByRole("button", { name: "Proficiencies", exact: true }).click();
  const group = dialog.getByRole("group", { name: "Thieves’ Cant language", exact: true });
  await expect(group).toBeVisible();
  await group.getByRole("button", { pressed: true }).click();
  await group.getByRole("button", { name: "Infernal", exact: true }).click();
  await dialog.getByRole("button", { name: "Review", exact: true }).click();
  await expect(dialog).toContainText("Thieves’ Cant, ");
  await dialog.getByRole("button", { name: "Create character", exact: true }).click();
  await expect(dialog).toBeHidden();
  await openSection(page, "Overview");
  await expect(page.locator("main")).toContainText("Thieves’ Cant, Infernal");
  expect((await savedCharacter(page)).build.languageChoices).toContainEqual({
    sourceId: "srd521.class-feature.rogue.thieves-cant",
    languageIds: ["srd521.language.infernal"],
  });
});
