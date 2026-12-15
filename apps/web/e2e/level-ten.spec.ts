import type { Page } from "@playwright/test";
import {
  CHARACTER_NAME,
  chooseOption,
  expect,
  openApp,
  openSection,
  savedCharacter,
  test,
  walkBuilderSteps,
} from "./support";

const state = async (page: Page) => (await savedCharacter(page)).state;

async function create(page: Page, className: string) {
  await openApp(page);
  await page.getByRole("button", { name: "New character" }).click();
  await page.getByRole("button", { name: "D&D 5e (2024)", exact: true }).click();
  const builder = page.getByRole("dialog", { name: "Create a character" });
  await builder.getByLabel("Character name").fill(CHARACTER_NAME);
  await builder.getByRole("button", { name: new RegExp(`^Starting class ${className}`) }).click();
  await chooseOption(builder.getByLabel("Starting level"), "10");
  await walkBuilderSteps(builder);
  await openSection(page, "Play");
}
const action = (page: Page, name: string) =>
  page.locator(".play-action-list > div").filter({ has: page.getByText(name, { exact: true }) });

test("a level 10 Cleric casts an unprepared spell with Divine Intervention", async ({ page }) => {
  await create(page, "Cleric");
  const before = await state(page);
  const spell = page.getByRole("combobox", { name: "Spell", exact: true });
  await chooseOption(spell, "srd521.spell.flame-strike");
  const cast = page.getByRole("button", { name: "Cast Flame Strike" });
  await cast.click();
  await expect(page.getByRole("button", { name: /^Roll .*fire damage$/u }).first()).toBeVisible();
  await expect(cast).toBeDisabled();
  const after = await state(page);
  expect(after.expendedSpellSlots).toEqual(before.expendedSpellSlots);
  expect(after.expendedResources["srd521.resource.cleric.divine-intervention"]).toBe(1);
});

test("a level 10 Monk gains Temporary Hit Points and ends a condition", async ({ page }) => {
  await create(page, "Monk");
  const defense = action(page, "Patient Defense");
  await expect(defense).toContainText("Gives 2d8 Temporary Hit Points");
  await defense.getByRole("button", { name: "Use & roll" }).click();
  await expect.poll(async () => (await state(page)).temporaryHitPoints).toBeGreaterThan(1);
  const restoration = action(page, "Self-Restoration");
  await expect(restoration).toContainText("none of the conditions");
  await page.getByRole("button", { name: "Poisoned", exact: true }).click();
  await page.getByRole("button", { name: "Prone", exact: true }).click();
  await expect(restoration.getByRole("combobox", { name: "Condition to end" })).toContainText(
    "Poisoned",
  );
  await restoration.getByRole("button", { name: "Use", exact: true }).click();
  await expect
    .poll(async () => (await state(page)).conditionIds)
    .toEqual(["srd521.condition.prone"]);
});
