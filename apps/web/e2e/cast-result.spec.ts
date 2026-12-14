import type { Page } from "@playwright/test";
import { expect, openApp, openSection, selectFixture, test } from "./support";

const row = (page: Page, name: string) =>
  page
    .locator(".play-spell-list > div")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });

test("a Cleric attacks with Guiding Bolt and then rolls its damage once", async ({ page }) => {
  await openApp(page);
  await selectFixture(page, "Cleric 5");
  await openSection(page, "Play");
  await row(page, "Guiding Bolt").getByRole("button", { name: "Cast", exact: true }).click();
  const result = page.locator(".cast-feedback");
  await expect(result).toBeInViewport();
  await expect(result).toContainText("Level 1 slot spent");
  const attack = result.getByRole("button", { name: /^Attack \+/ });
  const damage = result.getByRole("button", { name: /radiant damage$/ });
  await expect(damage).toBeDisabled();
  await attack.click();
  await expect(attack).toBeDisabled({ timeout: 20000 });
  const text = (await result.textContent()) ?? "";
  if (text.includes("natural 1:")) await expect(damage).toBeDisabled();
  else {
    await expect(damage).toHaveText(
      text.includes("Critical Hit") ? /^Critical: roll 8d6/ : /^Roll 4d6/,
    );
    await damage.click();
    await expect(result).toContainText(/\d+ radiant damage/, { timeout: 20000 });
    await expect(damage).toBeDisabled();
  }
  await page.getByRole("button", { name: /Undo last state change/ }).click();
  await expect(result).toHaveCount(0);
});

test("a Warlock rolls each Eldritch Blast beam, and the Spells tab shows the result", async ({
  page,
}) => {
  await openApp(page);
  await selectFixture(page, "Warlock 5");
  await openSection(page, "Spells");
  await page
    .locator(".spell-list > div")
    .filter({ has: page.getByRole("heading", { name: "Eldritch Blast", exact: true }) })
    .getByRole("button", { name: "Cast", exact: true })
    .click();
  const result = page.locator(".cast-feedback");
  await expect(result).toBeInViewport();
  const second = result.getByRole("group", { name: "Eldritch Blast attack 2" });
  await second.getByRole("button", { name: /^Attack \+/ }).click();
  await expect(second).toContainText(/Attack \d+( · natural|\. Roll damage)/, { timeout: 20000 });
  const first = result.getByRole("group", { name: "Eldritch Blast attack 1" });
  await expect(first.getByRole("button", { name: /force damage$/ })).toBeDisabled();
  await expect(first.getByRole("button", { name: /^Attack \+/ })).toBeEnabled();
  await result.getByRole("button", { name: "Done", exact: true }).click();
  await expect(result).toHaveCount(0);
});
