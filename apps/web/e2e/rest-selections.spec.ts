import {
  chooseOption,
  expect,
  openApp,
  openSection,
  savedCharacter,
  selectFixture,
  test,
} from "./support";

const wizard = "srd521.class.wizard";

test("a Long Rest replaces one Wizard cantrip and supports Undo and reload", async ({ page }) => {
  await openApp(page);
  await selectFixture(page, "Wizard 5");
  await openSection(page, "Play");
  const before = await savedCharacter(page);
  const group = page.getByRole("group", { name: /^Wizard cantrips/ });
  const pickers = group.getByRole("combobox");
  await expect(pickers).toHaveCount(4);
  await chooseOption(pickers.first(), { label: "True Strike" });
  await expect(group).toContainText("Changed 1 of up to 1.");
  await expect(pickers.nth(1)).toBeDisabled();
  expect(await savedCharacter(page)).toEqual(before);
  await page.getByRole("button", { name: /Take a Long Rest/ }).click();
  await expect(group).toContainText("Changed 0 of up to 1.");
  const after = await savedCharacter(page);
  expect(after.build.learnedSpells[wizard]).toContain("srd521.spell.true-strike");
  expect({ ...after.build, learnedSpells: {} }).toEqual({ ...before.build, learnedSpells: {} });
  await page.getByRole("button", { name: /Undo last state change/ }).click();
  await expect
    .poll(async () => (await savedCharacter(page)).build.learnedSpells)
    .toEqual(before.build.learnedSpells);
  await chooseOption(pickers.first(), { label: "True Strike" });
  await page.getByRole("button", { name: /Take a Long Rest/ }).click();
  await expect(group).toContainText("Changed 0 of up to 1.");
  await page.reload();
  expect((await savedCharacter(page)).build.learnedSpells).toEqual(after.build.learnedSpells);
});

test("a Long Rest changes a Fighter's Weapon Mastery, and level up records a rolled Hit Die", async ({
  page,
}) => {
  await openApp(page);
  await selectFixture(page, "Fighter 1");
  await openSection(page, "Play");
  const before = await savedCharacter(page);
  const group = page.getByRole("group", { name: /^Weapon Mastery/ });
  await chooseOption(group.getByRole("combobox").first(), { label: "Maul" });
  await page.getByRole("button", { name: /Take a Short Rest/ }).click();
  await expect(page.locator(".notice")).toContainText("Short Rest applied");
  expect((await savedCharacter(page)).state.loadout).toEqual(before.state.loadout);
  await chooseOption(group.getByRole("combobox").first(), { label: "Maul" });
  await page.getByRole("button", { name: /Take a Long Rest/ }).click();
  await expect
    .poll(async () => (await savedCharacter(page)).state.loadout.selectedWeaponMasteryIds)
    .toContain("srd521.equipment.weapon.maul");

  await page.getByRole("button", { name: "Level up", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Level up character" });
  await chooseOption(dialog.getByRole("combobox", { name: "Fighter 2 Hit Points" }), "9");
  await dialog.getByRole("button", { name: "Review level up", exact: true }).click();
  await dialog.getByRole("button", { name: "Apply level 2", exact: true }).click();
  await expect(dialog).toBeHidden();
  expect((await savedCharacter(page)).build.levels[1]).toMatchObject({
    hitPointChoice: "rolled",
    hitPointRoll: 9,
  });
});
