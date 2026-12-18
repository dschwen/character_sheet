import { defaultBuild, makeDc20Character } from "../src/test/dc20-rules.mjs";
import { chooseOption, expect, openApp, openSection, test } from "./support";

test("advance through the shared form, undo, edit and reload the advanced character", async ({
  page,
}) => {
  await openApp(page);
  const rook = makeDc20Character("Rook", defaultBuild);
  rook.state.health = 7;
  rook.state.stamina = 1;
  await page.getByLabel("Import a character JSON file").setInputFiles({
    name: "rook.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(rook)),
  });
  await expect(page).toHaveURL(/\/character-sheet\?browser=/);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const form = page.getByRole("dialog", { name: "Level up" });
  const select = (name: string, id: string) =>
    chooseOption(form.getByLabel(name, { exact: true }), id);
  const advance = form.getByRole("button", { name: "Advance to level 2" });
  await button("Level up").click();
  await expect(advance).toBeDisabled();
  await select("Character path", "martial");
  await select("General talent", "attributes");
  await select("First attribute +1", "Might");
  await select("Second attribute +1", "Agility");
  await form.getByRole("checkbox", { name: "Heroic Bash" }).check();
  await expect(form.getByRole("alert")).toContainText("cannot exceed 3");
  await select("First attribute +1", "Agility");
  await advance.click();
  await expect(page.getByLabel("Health (13 max)")).toHaveValue("9");
  await expect(page.getByLabel("Stamina points (3 max)")).toHaveValue("2");
  await expect(page.getByRole("heading", { name: "Adaptive Tactics" })).toBeVisible();
  await expect(button("Level up")).toBeDisabled();
  await button("Undo").click();
  await expect(page.getByLabel("Health (11 max)")).toHaveValue("7");
  await button("Level up").click();
  await select("Character path", "spellcaster");
  await select("General talent", "ancestry");
  await select("Spell list class", "Cleric");
  await form.getByRole("checkbox", { name: "Heal", exact: true }).check();
  await advance.click();
  await expect(page.getByLabel("Mana points (3 max)")).toHaveValue("3");
  await button("Edit character").click();
  const editor = page.getByRole("dialog", { name: "Edit DC20 character" });
  await editor.getByLabel("Character name").fill("Rook II");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: "Rook II", exact: true })).toBeVisible();
  await page.reload();
  await expect(button("Level up")).toBeDisabled();
  await openSection(page, "Spellcasting");
  await expect(page.getByRole("heading", { name: "Heal", exact: true })).toBeVisible();
});
