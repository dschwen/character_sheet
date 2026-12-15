import {
  CHARACTER_NAME,
  chooseOption,
  expect,
  openApp,
  openSection,
  test,
  walkBuilderSteps,
} from "./support";

test("a Bard rolls an attack with Advantage and sees identical daggers once", async ({ page }) => {
  await openApp(page);
  await page.getByRole("button", { name: "New character" }).click();
  await page.getByRole("button", { name: "D&D 5e (2024)", exact: true }).click();
  const builder = page.getByRole("dialog", { name: "Create a character" });
  await builder.getByLabel("Character name").fill(CHARACTER_NAME);
  await builder.getByRole("button", { name: /^Starting class Bard/ }).click();
  await walkBuilderSteps(builder);

  await openSection(page, "Combat");
  await expect(page.getByText("Dagger × 2", { exact: true })).toBeVisible();
  const mode = page.getByRole("combobox", { name: "Dagger roll mode" });
  await expect(mode).toHaveCount(1);
  const attack = page.getByRole("button", { name: /^Attack \+/u }).first();
  for (const choice of ["advantage", "normal", "disadvantage"]) {
    await chooseOption(mode, choice);
    await attack.click();
    await expect(page.getByText(/Dagger attack/u).first()).toBeVisible();
    await expect(page.getByText(/invalid_type|Invalid input/u)).toHaveCount(0);
  }
});
