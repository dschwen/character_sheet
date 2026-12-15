import {
  expect,
  expectChosen,
  openApp,
  openSection,
  selectFixture,
  test,
  toggleButton,
} from "./support";

test("long option lists filter as you type and accept with the keyboard", async ({ page }) => {
  await openApp(page);
  await selectFixture(page, "Cleric 5");
  await openSection(page, "Play");
  await toggleButton(page, "Guided").click();
  const skill = page.getByRole("combobox", { name: "Guided skill" });
  const list = page.getByRole("listbox", { name: "Matching options" });

  await skill.click();
  await expect(list.getByRole("option")).toHaveCount(19);
  await skill.pressSequentially("perc");
  await expect(list.getByRole("option")).toHaveText(["Perception"]);
  await skill.press("Enter");
  await expect(list).toHaveCount(0);
  await expectChosen(skill, "skill.perception");
  await expect(skill).toHaveValue("Perception");

  await skill.press("ArrowDown");
  await expect(list.getByRole("option", { selected: true })).toHaveText("Perception");
  await skill.press("ArrowDown");
  await skill.press("ArrowDown");
  await skill.press("Enter");
  await expectChosen(skill, "skill.persuasion");

  await skill.click();
  await skill.pressSequentially("zzz");
  await expect(page.getByText("No matches", { exact: true })).toBeVisible();
  await skill.press("Escape");
  await expectChosen(skill, "skill.persuasion");
  await expect(skill).toHaveValue("Persuasion");

  await skill.click();
  await list.getByRole("option", { name: "Stealth" }).click();
  await expectChosen(skill, "skill.stealth");
});
