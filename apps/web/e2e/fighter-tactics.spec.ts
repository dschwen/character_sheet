import { expect, openApp, openSection, savedCharacter, selectFixture, test } from "./support";

const secondWind = "srd521.resource.fighter.second-wind";

test("Tactical Mind raises a failed check and keeps Second Wind when it still fails", async ({
  page,
}) => {
  await openApp(page);
  await selectFixture(page, "Fighter 5");
  const spent = async () => (await savedCharacter(page)).state.expendedResources[secondWind] ?? 0;
  const before = await spent();
  const card = page
    .locator(".play-action-list > div")
    .filter({ has: page.getByText("Tactical Mind", { exact: true }) });
  await openSection(page, "Play");
  const use = card.getByRole("button", { name: "Use & roll", exact: true });
  await expect(use).toBeDisabled();
  await openSection(page, "Overview");
  await page
    .getByRole("button", { name: /Athletics/ })
    .first()
    .click();
  await openSection(page, "Play");
  await expect(use).toBeEnabled({ timeout: 20000 });
  await use.click();
  await expect.poll(spent, { timeout: 20000 }).toBe(before + 1);
  await expect(use).toBeDisabled();
  const refund = card.getByRole("button", { name: "Check still failed: keep the use" });
  await refund.click();
  await expect.poll(spent).toBe(before);
  await expect(refund).toHaveCount(0);
  await expect(page.locator(".notice")).toContainText("its use is kept");
  // Tactical Shift is part of Second Wind rather than an action of its own.
  await expect(page.getByRole("heading", { name: "Tactical Shift", exact: true })).toHaveCount(0);
});
