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

async function create(page: Page, className: string, level = "11") {
  await openApp(page);
  await page.getByRole("button", { name: "New character" }).click();
  await page.getByRole("button", { name: "D&D 5e (2024)", exact: true }).click();
  const builder = page.getByRole("dialog", { name: "Create a character" });
  await builder.getByLabel("Character name").fill(CHARACTER_NAME);
  await builder.getByRole("button", { name: new RegExp(`^Starting class ${className}`) }).click();
  await chooseOption(builder.getByLabel("Starting level"), level);
  await walkBuilderSteps(builder);
  await openSection(page, "Play");
}
const action = (page: Page, name: string) =>
  page.locator(".play-action-list > div").filter({ has: page.getByText(name, { exact: true }) });

test("a level 11 Barbarian rolls Relentless Rage at 0 Hit Points", async ({ page }) => {
  await create(page, "Barbarian");
  const relentless = action(page, "Relentless Rage");
  const roll = relentless.getByRole("button", { name: "Roll Constitution save" });
  await expect(relentless).toContainText("DC 10 Constitution saving throw · 22 Hit Points");
  await expect(roll).toBeDisabled();
  await action(page, "Enter Rage").getByRole("button", { name: "Use", exact: true }).click();
  const { currentHitPoints } = await state(page);
  await page.getByLabel("Damage or healing amount").fill(String(currentHitPoints));
  await page.getByRole("button", { name: "Apply damage", exact: true }).click();
  await expect.poll(async () => (await state(page)).currentHitPoints).toBe(0);
  await roll.click();
  const uses = "srd521.resource.barbarian.relentless-rage";
  await expect.poll(async () => (await state(page)).expendedResources[uses]).toBe(1);
  await expect(relentless).toContainText("DC 15 Constitution saving throw");
  const after = await state(page);
  const raging = after.activeEffectIds.includes("srd521.effect.barbarian.rage");
  expect(after.currentHitPoints).toBe(raging ? 22 : 0);
});

test("a level 11 Paladin rolls Radiant damage with each melee hit", async ({ page }) => {
  await create(page, "Paladin");
  await openSection(page, "Combat");
  await expect(page.getByText("1d8 Radiant damage (Radiant Strikes)").first()).toBeVisible();
  await page.getByRole("button", { name: "Roll damage" }).first().click();
  await expect(page.getByText(/deals \d+ \w+ \+ \d+ radiant damage\./u).first()).toBeVisible({
    timeout: 20000,
  });
});

test("a level 12 Warlock casts its Mystic Arcanum once", async ({ page }) => {
  await create(page, "Warlock", "12");
  const before = await state(page);
  await openSection(page, "Spells");
  const free = page.getByRole("button", { name: /^Free cast · Mystic Arcanum/u });
  await free.click();
  const uses = "srd521.resource.warlock.mystic-arcanum-level-6";
  await expect.poll(async () => (await state(page)).expendedResources[uses]).toBe(1);
  expect((await state(page)).expendedSpellSlots).toEqual(before.expendedSpellSlots);
});
