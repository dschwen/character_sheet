import { defaultBuild, makeDc20Character } from "../src/test/dc20-rules.mjs";
import { chooseOption, expect, openApp, openSection, test } from "./support";

test("inventory drives combat, defenses, Undo and edits on a non-caster", async ({ page }) => {
  await openApp(page);
  await page.getByLabel("Import a character JSON file").setInputFiles({
    name: "rook.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(makeDc20Character("Rook", defaultBuild))),
  });
  await expect(page).toHaveURL(/\/character-sheet\?browser=/);
  await openSection(page, "Inventory");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const card = (name: string) =>
    page.getByRole("article").filter({ has: page.getByRole("heading", { name, exact: true }) });
  await expect(button("Hold Longbow")).toBeDisabled();
  await button("Stow Buckler").click();
  await expect(button("Precision defense 12")).toBeVisible();
  await expect(button("Hold Longbow")).toBeDisabled();
  await button("Stow Short Sword").click();
  await button("Hold Longbow").click();
  await expect(button("Hold Buckler")).toBeDisabled();
  await openSection(page, "Combat");
  await expect(button("Attack with Longbow")).toBeVisible();
  await expect(button("Attack with Short Sword")).toHaveCount(0);
  await openSection(page, "Inventory");
  await button("Stow Longbow").click();
  await chooseOption(page.getByLabel("Equipment catalog", { exact: true }), "longsword");
  await page.getByLabel("Quantity", { exact: true }).fill("2");
  await button("Add to inventory").click();
  await expect(card("Longsword")).toContainText("Quantity 2");
  await button("Hold Longsword").click();
  await button("Remove one Longsword").click();
  await expect(button("Remove one Longsword")).toBeDisabled();
  await button("Doff Defensive Light Armor").click();
  await expect(button("Precision defense 11")).toBeVisible();
  await button("Undo").click();
  await expect(button("Precision defense 12")).toBeVisible();
  await button("Edit character").click();
  const edit = page.getByRole("dialog", { name: "Edit DC20 character" });
  await expect(edit.getByText("Starting equipment")).toHaveCount(0);
  await edit.getByLabel("Character name").fill("Rook II");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: "Rook II", exact: true })).toBeVisible();
  await page.reload();
  await openSection(page, "Combat");
  await expect(button("Attack with Longsword")).toBeDisabled();
  await chooseOption(page.getByLabel("Grip", { exact: true }), "two");
  await page.getByLabel("Target PD", { exact: true }).fill("10");
  await expect(button("Attack with Longsword")).toBeEnabled();
  await openSection(page, "Inventory");
  await expect(card("Longsword")).toContainText("Quantity 1");
  await button("Stow Longsword").click();
  await button("Remove one Longsword").click();
  await expect(card("Longsword")).toHaveCount(0);
});
