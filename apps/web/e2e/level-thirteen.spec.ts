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

async function create(page: Page, className: string) {
  await openApp(page);
  await page.getByRole("button", { name: "New character" }).click();
  await page.getByRole("button", { name: "D&D 5e (2024)", exact: true }).click();
  const builder = page.getByRole("dialog", { name: "Create a character" });
  await builder.getByLabel("Character name").fill(CHARACTER_NAME);
  await builder.getByRole("button", { name: new RegExp(`^Starting class ${className}`) }).click();
  await chooseOption(builder.getByLabel("Starting level"), "13");
  await walkBuilderSteps(builder);
}

test("a level 13 Ranger keeps Concentration on Hunter's Mark when hit", async ({ page }) => {
  await create(page, "Ranger");
  await openSection(page, "Spells");
  await page
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: "Hunter’s Mark", exact: true }) })
    .getByRole("button", { name: /^Cast/u })
    .click();
  await expect
    .poll(async () => (await savedCharacter(page)).state.concentrationSpellId)
    .toBe("srd521.spell.hunter-s-mark");
  await openSection(page, "Play");
  await page.getByLabel("Damage or healing amount").fill("12");
  await page.getByRole("button", { name: /^Apply (\d+ )?damage$/ }).click();
  await expect(
    page.getByText(/Taking damage doesn’t break this Concentration\./u).first(),
  ).toBeVisible();
  await expect(page.getByText(/Roll a Concentration save/u)).toHaveCount(0);
});

test("a level 13 Fighter is reminded of Studied Attacks", async ({ page }) => {
  await create(page, "Fighter");
  await openSection(page, "Combat");
  await expect(
    page.getByText(/^Studied Attacks: after you miss a creature/u).first(),
  ).toBeVisible();
});

test("a level 13 Thief can attune to four magic items", async ({ page }) => {
  await create(page, "Rogue");
  await openSection(page, "Combat");
  await expect(page.getByText(/Attunement 0 \/ 4/u)).toBeVisible();
});
