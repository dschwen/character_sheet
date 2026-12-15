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

const action = (page: Page, name: string) =>
  page.locator(".play-action-list > div").filter({ has: page.getByText(name, { exact: true }) });
const state = async (page: Page) => (await savedCharacter(page)).state;
const notice = (page: Page) => page.locator(".notice").first();
const waiting = { timeout: 25000 };

test("a Cleric chooses an effect of Divine Spark and rolls Sear Undead", async ({ page }) => {
  const uses = "srd521.resource.cleric.channel-divinity";
  await openApp(page);
  await selectFixture(page, "Cleric 5");
  await openSection(page, "Play");
  const before = (await state(page)).expendedResources[uses] ?? 0;
  const spark = action(page, "Divine Spark");
  await expect(spark).toContainText("Hit Points restored: 1d8 + 3");
  await chooseOption(spark.getByRole("combobox", { name: "Effect" }), "radiant");
  await spark.getByRole("button", { name: "Use & roll" }).click();
  await expect(notice(page)).toContainText(
    /Radiant damage: \d+ · DC 14 Constitution saving throw, half on a success/,
    waiting,
  );
  await expect(notice(page)).not.toContainText("Necrotic");
  expect((await state(page)).expendedResources[uses]).toBe(before + 1);
  // A Short Rest returns a use for the second effect.
  await page.getByRole("button", { name: "Take a Short Rest", exact: true }).click();
  await expect(notice(page)).toContainText("Short Rest applied");
  await action(page, "Turn Undead").getByRole("button", { name: "Use & roll" }).click();
  await expect(notice(page)).toContainText(
    /Sear Undead Radiant damage on a failed save: \d+/,
    waiting,
  );
  expect((await state(page)).expendedResources[uses]).toBe(before + 1);
  await expect(spark.getByRole("button", { name: "Use & roll" })).toBeDisabled();
});

test("a Druid rolls both the damage and the healing of Land's Aid", async ({ page }) => {
  await openApp(page);
  await selectFixture(page, "Druid 5");
  await openSection(page, "Play");
  await action(page, "Land’s Aid").getByRole("button", { name: "Use & roll" }).click();
  await expect(notice(page)).toContainText(
    /Necrotic damage: \d+ · DC 14 Constitution saving throw, half on a success · Hit Points for one creature: \d+/,
    waiting,
  );
});

test("a Monk reduces damage with Deflect Attacks without a cost", async ({ page }) => {
  await openApp(page);
  await selectFixture(page, "Monk 5");
  await openSection(page, "Play");
  const before = await state(page);
  await action(page, "Deflect Attacks").getByRole("button", { name: "Use & roll" }).click();
  await expect(notice(page)).toContainText(/Damage reduction: (1\d)/, waiting);
  expect(await state(page)).toEqual(before);
});

test("a Warlock gains Temporary Hit Points from Dark One's Blessing", async ({ page }) => {
  await openApp(page);
  await selectFixture(page, "Warlock 5");
  await openSection(page, "Play");
  await action(page, "Dark One’s Blessing")
    .getByRole("button", { name: "Use", exact: true })
    .click();
  await expect(notice(page)).toContainText("You have 8 Temporary Hit Points.");
  expect((await state(page)).temporaryHitPoints).toBe(8);
});

test("a Ranger rolls Colossus Slayer after a confirmed hit", async ({ page }) => {
  await openApp(page);
  await selectFixture(page, "Ranger 5");
  await openSection(page, "Play");
  const card = action(page, "Colossus Slayer");
  const roll = card.getByRole("button", { name: "Roll extra damage" });
  await expect(roll).toBeDisabled();
  await card.getByLabel("This attack hit a creature").check();
  await card.getByLabel("This benefit is unused this turn").check();
  await expect(roll).toBeDisabled();
  await card.getByLabel(/missing hit points/i).check();
  await roll.click();
  await expect(page.locator(".dice-result")).toContainText(/Colossus Slayer/, waiting);
  await expect(roll).toBeDisabled();
});
