import type { Page } from "@playwright/test";
import {
  chooseOption,
  expect,
  expectChosen,
  openApp,
  openSection,
  savedCharacter,
  selectFixture,
  test,
} from "./support";

const action = (page: Page, name: string) =>
  page.locator(".play-action-list > div").filter({ has: page.getByText(name, { exact: true }) });
const state = async (page: Page) => (await savedCharacter(page)).state;

test("a Sorcerer trades spell slots and Sorcery Points", async ({ page }) => {
  const points = "srd521.resource.sorcerer.sorcery-points";
  await openApp(page);
  await selectFixture(page, "Sorcerer 5");
  await openSection(page, "Play");
  const before = await state(page);
  const spent = before.expendedResources[points] ?? 0;
  const create = action(page, "Font of Magic: create a spell slot");
  await chooseOption(create.getByRole("combobox", { name: "Spell slot" }), "1");
  await create.getByRole("button", { name: "Use", exact: true }).click();
  await expect(page.locator(".notice")).toContainText("Gained a level 1 spell slot");
  const richer = await state(page);
  expect(richer.expendedResources[points]).toBe(spent + 2);
  expect(richer.expendedSpellSlots["1"]).toBe((before.expendedSpellSlots["1"] ?? 0) - 1);
  const convert = action(page, "Font of Magic: spell slot to Sorcery Points");
  await chooseOption(convert.getByRole("combobox", { name: "Spell slot" }), "1");
  await convert.getByRole("button", { name: "Use", exact: true }).click();
  await expect(page.locator(".notice")).toContainText("Spent a level 1 spell slot");
  const back = await state(page);
  expect(back.expendedResources[points]).toBe(spent + 1);
  expect(back.expendedSpellSlots["1"]).toBe(before.expendedSpellSlots["1"] ?? 0);
  await page.reload();
  expect(await state(page)).toEqual(back);
});

test("a Druid summons a Fey familiar with Wild Companion until a Long Rest", async ({ page }) => {
  const wildShape = "srd521.resource.druid.wild-shape";
  await openApp(page);
  await selectFixture(page, "Druid 5");
  await openSection(page, "Spells");
  const before = await state(page);
  const card = page
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: "Find Familiar", exact: true }) });
  await chooseOption(card.getByRole("combobox", { name: "Familiar form" }), "Owl");
  await expectChosen(card.getByRole("combobox", { name: "Familiar creature type" }), "fey");
  await expect(card.getByRole("button", { name: "Ritual" })).toHaveCount(0);
  await expect(card.getByRole("button", { name: /^Cast/ }).first()).toBeEnabled();
  await card.getByRole("button", { name: /Spend Wild Shape/ }).click();
  await expect.poll(async () => (await state(page)).familiar?.form).toBe("Owl");
  const summoned = await state(page);
  expect(summoned.familiar).toMatchObject({ creatureType: "fey", endsOnLongRest: true });
  expect(summoned.expendedResources[wildShape]).toBe(
    (before.expendedResources[wildShape] ?? 0) + 1,
  );
  expect(summoned.expendedSpellSlots).toEqual(before.expendedSpellSlots);
  await openSection(page, "Play");
  await page.getByRole("button", { name: "Take a Long Rest", exact: true }).click();
  await expect(page.locator(".notice")).toContainText("Long Rest applied");
  expect((await state(page)).familiar).toBeUndefined();
});

test("a Monk regains Focus Points and Hit Points with Uncanny Metabolism", async ({ page }) => {
  const focus = "srd521.resource.monk.focus-points";
  await openApp(page);
  await selectFixture(page, "Monk 5");
  await openSection(page, "Play");
  await action(page, "Flurry Of Blows").getByRole("button", { name: "Use", exact: true }).click();
  await expect
    .poll(async () => (await state(page)).expendedResources[focus] ?? 0)
    .toBeGreaterThan(0);
  const use = action(page, "Uncanny Metabolism").getByRole("button", { name: "Use & roll" });
  await use.click();
  await expect
    .poll(async () => (await state(page)).expendedResources[focus], { timeout: 20000 })
    .toBe(0);
  await expect(use).toBeDisabled();
});
