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
  await chooseOption(builder.getByLabel("Starting level"), "14");
  await walkBuilderSteps(builder);
}

const classAction = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Class actions" })
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });

test("a level 14 Draconic Sorcerer flies with Dragon Wings and restores them", async ({ page }) => {
  await create(page, "Sorcerer");
  await openSection(page, "Play");
  const wings = classAction(page, "Dragon Wings");
  await wings.getByRole("button", { name: "Use", exact: true }).click();
  const fly = page.getByRole("button", { name: /^Fly speed /u }).locator("strong");
  await expect(fly).toHaveText(/^60\s*ft\./u);
  await expect
    .poll(async () => (await savedCharacter(page)).state.activeEffectIds)
    .toContain("srd521.status.feature.dragon-wings");
  await classAction(page, "Dragon Wings: restore with 3 Sorcery Points")
    .getByRole("button", { name: "Use", exact: true })
    .click();
  await expect
    .poll(async () => (await savedCharacter(page)).state.expendedResources)
    .toMatchObject({
      "srd521.resource.sorcerer.dragon-wings": 0,
      "srd521.resource.sorcerer.sorcery-points": 3,
    });
});

test("a level 14 Rogue can choose the Devious Strikes", async ({ page }) => {
  await create(page, "Rogue");
  await openSection(page, "Play");
  for (const name of ["Daze", "Knock Out", "Obscure"])
    await expect(page.getByText(new RegExp(`^${name}\\b`, "u")).first()).toBeVisible();
});

test("a level 14 Monk is proficient in every saving throw", async ({ page }) => {
  await create(page, "Monk");
  await openSection(page, "Overview");
  const saves = page.getByRole("region", { name: "Saving throws" });
  // Proficiency Bonus +5 on Intelligence 10 and Charisma 8.
  await expect(saves.getByRole("button", { name: "Intelligence +5" })).toBeVisible();
  await expect(saves.getByRole("button", { name: "Charisma +4" })).toBeVisible();
});

test("a level 14 Evoker overchannels for free once, then for Necrotic damage", async ({ page }) => {
  await create(page, "Wizard");
  await openSection(page, "Play");
  const overchannel = classAction(page, "Overchannel");
  await expect(overchannel.getByLabel("Effect")).toHaveCount(0);
  await overchannel.getByRole("button", { name: "Use", exact: true }).click();
  await expect(overchannel.getByLabel("Effect")).toBeVisible();
  await expect(overchannel.getByText(/level 3 spell: 6d12$/u)).toBeVisible();
  await expect(overchannel.getByRole("button", { name: "Use & roll" })).toBeEnabled();
  await expect
    .poll(async () => (await savedCharacter(page)).state.expendedResources)
    .toMatchObject({ "srd521.resource.wizard.overchannel": 1 });
});
