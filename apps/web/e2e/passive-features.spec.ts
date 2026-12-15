import {
  chooseOption,
  expect,
  openApp,
  openSection,
  savedCharacter,
  selectFixture,
  test,
  toggleButton,
} from "./support";

const sacredWeapon = "srd521.status.feature.sacred-weapon";

test("Sacred Weapon imbues the held weapon until it is ended", async ({ page }) => {
  await openApp(page);
  await selectFixture(page, "Paladin 5");
  await openSection(page, "Combat");
  const attack = page
    .locator("section")
    .getByRole("button", { name: /^Attack \+/u })
    .first();
  const before = Number((await attack.textContent())?.replace("Attack ", ""));
  await openSection(page, "Play");
  const action = page
    .locator(".play-action-list > div")
    .filter({ has: page.getByText("Sacred Weapon", { exact: true }) });
  await chooseOption(action.getByRole("combobox", { name: "Weapon" }), { label: "Longsword" });
  await action.getByRole("button", { name: "Use", exact: true }).click();
  await expect
    .poll(async () => (await savedCharacter(page)).state.activeEffectIds)
    .toContain(sacredWeapon);
  await expect(page.getByText("Active · Longsword", { exact: true })).toBeVisible();

  await openSection(page, "Combat");
  await expect
    .poll(async () => Number((await attack.textContent())?.replace("Attack ", "")))
    .toBeGreaterThan(before);
  await expect(page.getByText("Sacred Weapon", { exact: true }).first()).toBeVisible();
  await chooseOption(page.getByRole("combobox", { name: "Longsword damage type" }), "radiant");

  await page.reload();
  await openSection(page, "Play");
  await toggleButton(page, "Sacred Weapon").click();
  await expect
    .poll(async () => (await savedCharacter(page)).state.activeEffectIds)
    .not.toContain(sacredWeapon);
});

test("damage asks a concentrating Wizard for a save", async ({ page }) => {
  await openApp(page);
  await selectFixture(page, "Wizard 5");
  expect((await savedCharacter(page)).state.concentrationSpellId).toBeDefined();
  await openSection(page, "Play");
  await page.getByLabel("Damage or healing amount").fill("3");
  await page.getByRole("button", { name: /^Apply (\d+ )?damage$/ }).click();
  await expect(page.getByText(/Roll a Concentration save against DC 10\./u).first()).toBeVisible();
  await openSection(page, "Overview");
  await expect(page.getByText("Concentration", { exact: true }).first()).toBeVisible();
});
