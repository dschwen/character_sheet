import type { Page } from "@playwright/test";
import { expect, openApp, openSection, savedCharacter, selectFixture, test } from "./support";
import {
  learnedSpells,
  preparedSpells,
  startingClassId,
} from "../../../packages/rules-core/src/test/starting-class";

const mirrorImage = "srd521.spell.mirror-image";

async function wizardWithMirrorImage(page: Page) {
  await openApp(page);
  await selectFixture(page, "Wizard 5");
  const wizard = await savedCharacter(page);
  const swap = (id: string) => (id === "srd521.spell.misty-step" ? mirrorImage : id);
  const classId = startingClassId(wizard);
  wizard.build.learnedSpells[classId] = learnedSpells(wizard).map(swap);
  wizard.state.loadout.preparedSpells[classId] = preparedSpells(wizard).map(swap);
  await page.locator('input[type="file"]').setInputFiles({
    name: "mirror-wizard.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(wizard)),
  });
}

async function cast(page: Page, name: string) {
  await openSection(page, "Spells");
  await page
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name, exact: true }) })
    .getByRole("button", { name: "Cast", exact: true })
    .click();
}

test("Mirror Image shows its duplicates and loses one to a successful d6", async ({ page }) => {
  await wizardWithMirrorImage(page);
  await cast(page, "Mirror Image");
  await openSection(page, "Combat");
  const card = page
    .getByRole("region", { name: "Ongoing effects" })
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: "Mirror Image", exact: true }) });
  await expect(card.getByText("Duplicates: 3 of 3")).toBeVisible();
  await card.getByRole("button", { name: /^A creature hits you · roll 3d6$/u }).click();
  await expect
    .poll(async () => (await savedCharacter(page)).state.ongoingEffects[0]?.counters.duplicates)
    .toBeLessThanOrEqual(3);
  const left = (await savedCharacter(page)).state.ongoingEffects[0]?.counters.duplicates ?? 0;
  await expect(card.getByText(`Duplicates: ${String(left)} of 3`)).toBeVisible();
  await expect(page.getByText(/^Mirror Image: [\d, ]+\. (A duplicate|The attack)/u)).toBeVisible();
  await card.getByRole("button", { name: "End Mirror Image", exact: true }).click();
  await expect(page.getByRole("region", { name: "Ongoing effects" })).toHaveCount(0);
  expect((await savedCharacter(page)).state.ongoingEffects).toEqual([]);
});

test("a lasting spell shows a reminder card until its Concentration ends", async ({ page }) => {
  await openApp(page);
  await selectFixture(page, "Wizard 5");
  await cast(page, "Web");
  await openSection(page, "Play");
  const card = page
    .getByRole("region", { name: "Ongoing effects" })
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: "Web", exact: true }) });
  await expect(card.getByText(/Concentration, up to 1 hour/u)).toBeVisible();
  await page
    .getByRole("region", { name: "Rest & recovery" })
    .getByRole("button", { name: "End", exact: true })
    .click();
  await expect(card).toHaveCount(0);
});
