import type { Locator, Page } from "@playwright/test";
import {
  CHARACTER_NAME,
  chooseOption,
  expect,
  openApp,
  openSection,
  savedCharacter,
  test,
} from "./support";

const invocation = (dialog: Locator, name: string) =>
  dialog.getByRole("button", { name: new RegExp(`^Eldritch Invocation ${name}`) });

async function startWarlock(page: Page, level: number) {
  await openApp(page);
  await page.getByRole("button", { name: "New character", exact: true }).click();
  await page.getByRole("button", { name: "D&D 5e (2024)", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Create a character" });
  await dialog.getByLabel("Character name").fill(CHARACTER_NAME);
  await dialog
    .getByRole("button", { name: /^Starting class Warlock/i })
    .first()
    .click();
  await chooseOption(dialog.getByLabel("Starting level"), String(level));
  return dialog;
}

test("a Warlock aims invocations at a cantrip and an Origin feat", async ({ page }) => {
  const dialog = await startWarlock(page, 2);
  for (const name of [
    "Devil’s Sight",
    "Fiendish Vigor",
    "Agonizing Blast: Eldritch Blast",
    "Lessons of the First Ones: Skilled",
  ])
    await invocation(dialog, name).click();
  await dialog.getByRole("button", { name: "Proficiencies", exact: true }).click();
  await expect(dialog.getByText("Skilled origin proficiency choices")).toBeVisible();
  await dialog.getByRole("button", { name: "Review", exact: true }).click();
  await dialog.getByRole("button", { name: "Create character", exact: true }).click();
  await expect(dialog).toBeHidden();

  expect((await savedCharacter(page)).build.featIds).toContain("srd521.feat.origin.skilled");
  await openSection(page, "Spells");
  await page
    .getByRole("button", { name: /Roll force damage/ })
    .first()
    .click();
  await expect(
    page.getByText(/Eldritch Blast · force damage · Agonizing Blast/).first(),
  ).toBeVisible();
});

test("a Book of Shadows gives spells and changes on a Short Rest", async ({ page }) => {
  const dialog = await startWarlock(page, 1);
  await invocation(dialog, "Pact of the Tome").click();
  await dialog.getByRole("button", { name: "Spells & Equipment", exact: true }).click();
  await expect(dialog.getByText("Book of Shadows cantrips", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Review", exact: true }).click();
  await dialog.getByRole("button", { name: "Create character", exact: true }).click();
  await expect(dialog).toBeHidden();

  const rituals = "srd521.option.warlock.invocation.pact-of-the-tome.choice.rituals";
  const picks = async () =>
    (await savedCharacter(page)).build.choices.find(({ choiceId }) => choiceId === rituals)
      ?.optionIds;
  const before = await picks();
  expect(before).toHaveLength(2);
  await openSection(page, "Spells");
  await expect(page.getByText("From your Book of Shadows rituals.").first()).toBeVisible();

  await openSection(page, "Play");
  const book = page.getByRole("group", { name: "Book of Shadows rituals", exact: true });
  await chooseOption(book.getByRole("combobox").first(), { label: "Unseen Servant" });
  await page.getByRole("button", { name: /Take a Short Rest/ }).click();
  await expect.poll(picks).toContain("srd521.spell.unseen-servant");
  expect(await picks()).not.toEqual(before);
});
