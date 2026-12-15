import {
  CHARACTER_NAME,
  chooseOption,
  expect,
  openApp,
  openSection,
  savedCharacter,
  test,
} from "./support";

test("the sheet shows the rules of every feature and casts an at-will spell", async ({ page }) => {
  await openApp(page);
  await page.getByRole("button", { name: "New character", exact: true }).click();
  await page.getByRole("button", { name: "D&D 5e (2024)", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Create a character" });
  await dialog.getByLabel("Character name").fill(CHARACTER_NAME);
  await dialog
    .getByRole("button", { name: /^Starting class Warlock/i })
    .first()
    .click();
  await chooseOption(dialog.getByLabel("Starting level"), "3");
  await dialog.getByRole("button", { name: "Review", exact: true }).click();
  await dialog.getByRole("button", { name: "Create character", exact: true }).click();
  await expect(dialog).toBeHidden();

  // Dark One's Blessing has no button on the sheet, so its rules are what the player needs.
  await openSection(page, "Features");
  const blessing = page.getByRole("article").filter({
    has: page.getByRole("heading", { name: "Dark One’s Blessing", exact: true }),
  });
  await expect(blessing).toContainText("3");
  await expect(blessing.getByText(/Temporary Hit Points/)).toBeHidden();
  await blessing.getByRole("button", { name: "Show rules" }).click();
  await expect(blessing.getByText(/Temporary Hit Points/)).toBeVisible();
  await blessing.getByRole("button", { name: "Hide rules" }).click();
  await expect(blessing.getByText(/Temporary Hit Points/)).toBeHidden();

  const slots = (await savedCharacter(page)).state.expendedSpellSlots;
  await openSection(page, "Spells");
  const falseLife = page.getByRole("article").filter({
    has: page.getByRole("heading", { name: "False Life", exact: true }),
  });
  await expect(falseLife.getByRole("button", { name: /^Cast$|^Cast Level/ })).toBeDisabled();
  await falseLife.getByRole("button", { name: /Cast at will · Fiendish Vigor/ }).click();
  await expect(page.getByText(/you don’t roll the die/).first()).toBeVisible();
  expect((await savedCharacter(page)).state.expendedSpellSlots).toEqual(slots);
});
