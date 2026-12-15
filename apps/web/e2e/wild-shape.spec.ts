import type { Page } from "@playwright/test";
import {
  chooseOption,
  expect,
  openApp,
  openSection,
  savedCharacter,
  selectFixture,
  test,
} from "./support";

const statusId = "srd521.status.feature.wild-shape";
const uses = "srd521.resource.druid.wild-shape";
const wolf = "srd521.creature.wolf";
const state = async (page: Page) => (await savedCharacter(page)).state;
const panel = (page: Page) =>
  page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Assumed form", exact: true }) })
    .last();

async function becomeWolf(page: Page) {
  await openSection(page, "Play");
  const action = page
    .locator(".play-action-list > div")
    .filter({ has: page.getByText("Wild Shape", { exact: true }) });
  await chooseOption(action.getByRole("combobox", { name: "Form" }), wolf);
  await action.getByRole("button", { name: "Use", exact: true }).click();
  await expect.poll(async () => (await state(page)).activeEffectIds).toContain(statusId);
}

test("a Druid takes the form of a Wolf and leaves it", async ({ page }) => {
  await openApp(page);
  await selectFixture(page, "Druid 5");
  const before = await state(page);
  await becomeWolf(page);
  const shifted = await state(page);
  expect(shifted.activeEffectSelections[statusId]).toBe(wolf);
  expect(shifted.temporaryHitPoints).toBe(5);
  expect(shifted.expendedResources[uses]).toBe((before.expendedResources[uses] ?? 0) + 1);

  const form = panel(page);
  await expect(form).toContainText("Medium Beast · CR 1/4");
  await expect(form).toContainText("AC 12 · Walking 40 ft.");
  await expect(form).toContainText("Pack Tactics.");
  await chooseOption(form.getByRole("combobox", { name: "Equipped items" }), "worn");
  await expect
    .poll(async () => (await state(page)).activeEffectParameters[statusId])
    .toEqual({ equipment: "worn" });
  await chooseOption(form.getByRole("combobox", { name: "Equipped items" }), "merged");

  await openSection(page, "Combat");
  await expect(page.getByText("Wolf: Bite", { exact: true }).first()).toBeVisible();
  await openSection(page, "Spells");
  await expect(page.getByRole("button", { name: /^Cast/ }).first()).toBeDisabled();

  await page.reload();
  await openSection(page, "Play");
  await panel(page).getByRole("button", { name: "Leave the form (Bonus Action)" }).click();
  await expect.poll(async () => (await state(page)).activeEffectIds).not.toContain(statusId);
  expect((await state(page)).activeEffectSelections[statusId]).toBeUndefined();
  await expect(page.getByRole("heading", { name: "Assumed form", exact: true })).toHaveCount(0);
});

test("a form ends at 0 Hit Points", async ({ page }) => {
  await openApp(page);
  await selectFixture(page, "Druid 5");
  await becomeWolf(page);
  await openSection(page, "Play");
  const { currentHitPoints } = await state(page);
  await page.getByLabel("Damage or healing amount").fill(String(currentHitPoints + 5));
  await page.getByRole("button", { name: /^Apply (\d+ )?damage$/ }).click();
  await expect.poll(async () => (await state(page)).currentHitPoints).toBe(0);
  expect((await state(page)).activeEffectIds).not.toContain(statusId);
});

test("a Druid replaces one known form with a Long Rest", async ({ page }) => {
  await openApp(page);
  await selectFixture(page, "Druid 5");
  await openSection(page, "Play");
  await page.getByText(/^Known forms · 0 changed/).click();
  const known = page.locator("details").filter({ hasText: "Known forms" });
  await chooseOption(known.getByRole("combobox", { name: "Rat", exact: true }), { label: "Cat" });
  await expect(known).toContainText("Changed 1 of up to 1.");
  await expect(known.getByRole("combobox", { name: "Wolf", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Take a Long Rest", exact: true }).click();
  await expect
    .poll(async () =>
      (await savedCharacter(page)).build.levels
        .flatMap((level) => level.selectedFeatureChoices)
        .flatMap((choice) => choice.optionIds),
    )
    .toContain("srd521.creature.cat");
});
