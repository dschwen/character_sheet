import { defaultBuild, makeDc20Character } from "../src/test/dc20-rules.mjs";
import { chooseOption, expect, openApp, openSection, test } from "./support";

test("damage, Death Saves and a split Long Rest use the generated sheet", async ({ page }) => {
  await openApp(page);
  await page.getByLabel("Import a character JSON file").setInputFiles({
    name: "rook.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(makeDc20Character("Rook", defaultBuild))),
  });
  await expect(page).toHaveURL(/\/character-sheet\?browser=/);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const field = (name: string) => page.getByLabel(name, { exact: true });
  const hp = field("Health (11 max)");
  await field("Temporary HP").fill("2");
  await field("Incoming damage").fill("13");
  await button("Apply damage").click();
  await expect(hp).toHaveValue("0");
  await expect(field("Temporary HP")).toHaveValue("0");
  await expect(field("Action points (1 max)")).toHaveValue("1");
  await openSection(page, "Combat");
  await field("Grit for advantage").fill("1");
  await button("Roll Death Save").click();
  await expect(page.locator(".dice-result")).toContainText("Death Save", { timeout: 15000 });
  await button("Undo").click();
  await expect(hp).toHaveValue("0");
  await chooseOption(field("Rest type"), "half");
  await field("Spend before refill").fill("3");
  await field("Spend after refill").fill("2");
  await expect(page.getByText(/After rest · 5 HP · 9 Rest Points/)).toBeVisible();
  await button("Take Half Long Rest").click();
  await expect(hp).toHaveValue("5");
  await expect(field("Action points (4 max)")).toHaveValue("4");
  await expect(field("Rest points (11 max)")).toHaveValue("9");
  await page.reload();
  await chooseOption(field("Rest type"), "long");
  await expect(field("First four hours")).toHaveCount(0);
  await field("Rest Points to spend").fill("1");
  await button("Finish Long Rest").click();
  await expect(hp).toHaveValue("6");
  await expect(field("Rest points (11 max)")).toHaveValue("8");
  await expect(button("Take Long Rest")).toBeDisabled();
  await chooseOption(field("Rest type"), "day");
  await button("Reset daily limits").click();
  await chooseOption(field("Rest type"), "long");
  await chooseOption(field("First four hours"), "light");
  await button("Finish Long Rest · Might save DC 10").click();
  await expect(page.locator(".dice-result")).toContainText("Might save", { timeout: 15000 });
  await expect(field("Rest points (11 max)")).toHaveValue("11");
});
