import { CHARACTER_NAME, chooseOption, expect, openApp, test, walkBuilderSteps } from "./support";

/**
 * Renders the spellcaster level-up path end to end: create a Bard, open the level-up
 * dialog, confirm the prepared-spell growth and sixth-level options are offered, apply
 * the levels up to the reviewed maximum, and confirm only other classes remain.
 */
test("level a Bard 10 to 14 through the rendered level-up flow", async ({ page }) => {
  await openApp(page);

  await page.getByRole("button", { name: "New character" }).click();
  await page.getByRole("button", { name: "D&D 5e (2024)", exact: true }).click();
  const builder = page.getByRole("dialog", { name: "Create a character" });
  await expect(builder).toBeVisible();
  await builder.getByLabel("Character name").fill(CHARACTER_NAME);
  const bardChoice = builder
    .getByLabel("Choose a starting class")
    .getByRole("button", { name: /Starting class Bard/ });
  await bardChoice.click();
  await expect(bardChoice).toHaveAttribute("aria-pressed", "true");
  await chooseOption(builder.getByLabel("Starting level"), "10");
  await walkBuilderSteps(builder);

  await expect(page.getByRole("heading", { level: 1, name: CHARACTER_NAME })).toBeVisible();

  const levelUpButton = page.getByRole("button", { name: "Level up", exact: true });
  await expect(levelUpButton).toBeEnabled();
  await levelUpButton.click();
  const dialog = page.getByRole("dialog", { name: "Level up character" });
  await expect(dialog).toBeVisible();

  const preparedSection = dialog.locator(".prepared-choice-section");
  await expect(preparedSection.getByText(/1 \/ 1 new/)).toBeVisible();
  await expect(preparedSection.getByText("Level 6").first()).toBeVisible();

  await dialog.getByRole("button", { name: "Review level up" }).click();
  const apply = dialog.getByRole("button", { name: /Apply level 11/ });
  await expect(apply).toBeEnabled();
  await apply.click();
  await expect(dialog).toBeHidden();

  for (const level of [12, 13, 14]) {
    await levelUpButton.click();
    await dialog.getByRole("button", { name: "Review level up" }).click();
    await dialog.getByRole("button", { name: new RegExp(`Apply level ${String(level)}`) }).click();
    await expect(dialog).toBeHidden();
  }

  // Bard is complete at level 14. The next level has to be in another class.
  await levelUpButton.click();
  const classes = dialog.getByLabel("Class to advance");
  await expect(classes.getByRole("option", { name: /Bard/ })).toHaveCount(0);
  await expect(dialog.getByText(/Bard advancement is currently reviewed through/)).toBeVisible();
});
