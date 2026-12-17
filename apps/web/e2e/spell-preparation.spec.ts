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
import { preparedSpells } from "../../../packages/rules-core/src/test/starting-class";

const detect = "srd521.spell.detect-magic";
const lightning = "srd521.spell.lightning-bolt";

/** The collapsed list of prepared spells that the next rest can replace. */
async function openPreparation(page: Page, className: string) {
  const list = page.locator("details").filter({
    has: page.locator("summary", { hasText: `${className} prepared spells` }),
  });
  await list.locator("summary").click();
  return list;
}

test("a Wizard changes prepared spells with a rest, undoably and persistently", async ({
  page,
}) => {
  await openApp(page);
  await selectFixture(page, "Wizard 5");
  const before = await savedCharacter(page);
  await openSection(page, "Spells");
  const control = page.getByRole("region", { name: "Spell preparation" });
  await expect(control).toContainText("9 / 9 chosen");
  await expect(control).toContainText("Selected from this character’s spellbook");
  await expect(control).toContainText("any prepared spells when finishing a Long Rest");
  await expect(control.getByRole("button", { name: /preparation/ })).toHaveCount(0);

  await openSection(page, "Play");
  const lightningCast = page
    .locator(".play-spell-list > div")
    .filter({ has: page.getByText("Lightning Bolt", { exact: true }) })
    .getByRole("button", { name: "Cast", exact: true });
  await expect(lightningCast).toBeDisabled();
  const list = await openPreparation(page, "Wizard");
  await expect(list).toContainText("Long Rest (up to 9) or Short Rest (up to 1)");
  await expect(list.getByRole("combobox")).toHaveCount(9);
  const picker = list.getByRole("combobox", { name: "Detect Magic", exact: true });
  await expect(picker.locator("option", { hasText: /Wish|Healing Word|Fire Bolt/ })).toHaveCount(0);
  await chooseOption(picker, { label: "Lightning Bolt" });
  await expect(list.locator("summary")).toContainText("1 changed");
  expect(await savedCharacter(page)).toEqual(before);

  // Memorize Spell replaces one spell on a Short Rest, but not two.
  const second = list.getByRole("combobox").last();
  const original = await second.inputValue();
  await chooseOption(second, { index: 1 });
  await page.getByRole("button", { name: "Take a Short Rest", exact: true }).click();
  await expect(page.locator(".notice")).toContainText("Replace no more than 1");
  expect((await savedCharacter(page)).state.loadout).toEqual(before.state.loadout);
  await chooseOption(picker, { label: "Lightning Bolt" });
  await chooseOption(second, original);
  await page.getByRole("button", { name: "Take a Short Rest", exact: true }).click();
  await expect(page.locator(".notice")).toContainText("Short Rest applied");
  await expect(lightningCast).toBeEnabled();
  const after = await savedCharacter(page);
  expect(preparedSpells(after)).toEqual(
    preparedSpells(before).map((id) => (id === detect ? lightning : id)),
  );
  expect(after.build).toEqual(before.build);
  await page.getByRole("button", { name: /Undo last state change/ }).click();
  await expect(lightningCast).toBeDisabled();
  expect(await savedCharacter(page)).toEqual(before);
  await chooseOption(picker, { label: "Lightning Bolt" });
  await page.getByRole("button", { name: "Take a Long Rest", exact: true }).click();
  await expect(lightningCast).toBeEnabled();
  const saved = await savedCharacter(page);
  await page.reload();
  expect(await savedCharacter(page)).toEqual(saved);
  expect(preparedSpells(saved)).toContain(lightning);
});

test("a Cleric chooses from the full list and keeps always-prepared spells outside its budget", async ({
  page,
}) => {
  await openApp(page);
  await selectFixture(page, "Cleric 5");
  await openSection(page, "Spells");
  const before = await savedCharacter(page);
  const control = page.getByRole("region", { name: "Spell preparation" });
  await expect(control).toContainText("9 / 9 chosen");
  await expect(control).toContainText("6 additional always prepared");
  await openSection(page, "Play");
  const list = await openPreparation(page, "Cleric");
  const bane = list.getByRole("combobox", { name: "Bane", exact: true });
  await expect(bane.locator("option", { hasText: /^Bless$|Wish|Fireball|Fire Bolt/ })).toHaveCount(
    0,
  );
  await chooseOption(bane, { label: "Sanctuary" });
  await page.getByRole("button", { name: "Take a Long Rest", exact: true }).click();
  await expect(page.locator(".notice")).toContainText("Long Rest applied");
  const after = await savedCharacter(page);
  expect(preparedSpells(after)).toEqual(
    preparedSpells(before).map((id) =>
      id === "srd521.spell.bane" ? "srd521.spell.sanctuary" : id,
    ),
  );
});

test("an incomplete preparation can be corrected without a rest", async ({ page }) => {
  await openApp(page);
  await selectFixture(page, "Wizard 5");
  const character = await savedCharacter(page);
  character.state.loadout.preparedSpells["srd521.class.wizard"] = preparedSpells(character).filter(
    (id) => id !== detect,
  );
  await page.locator('input[type="file"]').setInputFiles({
    name: "incomplete.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(character)),
  });
  await openSection(page, "Spells");
  const control = page.getByRole("region", { name: "Spell preparation" });
  await expect(control).toContainText("8 / 9 chosen");
  await control.getByRole("button", { name: "Correct preparation", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Correct preparation" });
  const save = editor.getByRole("button", { name: "Save preparation", exact: true });
  await expect(save).toBeDisabled();
  await editor.getByRole("button", { name: /Lightning Bolt/ }).click();
  await save.click();
  await expect(editor).toHaveCount(0);
  await expect(control).toContainText("9 / 9 chosen");
  await expect(control.getByRole("button", { name: "Correct preparation" })).toHaveCount(0);
  expect(preparedSpells(await savedCharacter(page))).toContain(lightning);
});

for (const className of ["Bard", "Sorcerer"]) {
  test(`${className} cannot bypass level-up-only preparation rules on the sheet`, async ({
    page,
  }) => {
    await openApp(page);
    await selectFixture(page, `${className} 5`);
    await openSection(page, "Spells");
    const control = page.getByRole("region", { name: "Spell preparation" });
    await expect(control).toContainText("when gaining");
    await expect(control.getByRole("button", { name: /preparation/ })).toHaveCount(0);
    await openSection(page, "Play");
    await expect(page.locator("summary", { hasText: "prepared spells" })).toHaveCount(0);
  });
}
