import { once } from "node:events";
import { resolve } from "node:path";
import { campaignServer, createUser, openDatabase } from "../scripts/campaign-server.mjs";
import { defaultBuild, makeDc20Character } from "../src/test/dc20-rules.mjs";
import { chooseOption, expect, openApp, openSection, test } from "./support";

test("sources stack independently, persist and expire on the GM clock", async ({
  page,
  browser,
}) => {
  const db = openDatabase(":memory:");
  const server = campaignServer(db, { root: resolve("out"), origin: undefined });
  const player = await browser.newContext();
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing server address");
    const origin = "http://127.0.0.1:" + String(address.port);
    const post = async (request: typeof page.request, path: string, data: object) => {
      const response = await request.post(origin + path, { data });
      expect(response.ok(), await response.text()).toBe(true);
      return (await response.json()) as { id: string; code: string };
    };
    await post(page.request, "/api/login", { key: createUser(db, "Morgan") });
    await post(player.request, "/api/login", { key: createUser(db, "River") });
    const { id: campaign } = await post(page.request, "/api/campaigns", {
      name: "Dawn",
      systemId: "dc20",
    });
    const base = "/api/campaigns/" + campaign;
    const { code } = await post(page.request, base + "/invite", {});
    await post(player.request, "/api/join", { code });
    const { id } = await post(player.request, base + "/characters", {
      character: makeDc20Character("Rook", defaultBuild),
    });
    const sheet = await player.newPage();
    await sheet.goto(origin + "/campaign-sheet?campaign=" + campaign + "&character=" + id);
    await openSection(sheet, "Conditions");
    const form = sheet.getByRole("region", { name: "Add condition" });
    await chooseOption(form.getByRole("combobox", { name: "Condition", exact: true }), {
      label: "Stunned",
    });
    const active = sheet.getByRole("region", { name: "Active conditions" });
    for (const [source, duration, revision] of [
      ["Trap", "1", 2],
      ["Roar", "2", 3],
    ] as const) {
      await form.getByLabel("Source (optional)").fill(source);
      await form.getByLabel("Rounds remaining").fill(duration);
      await form.getByRole("button", { name: "Apply condition" }).click();
      await expect(active).toContainText(source);
      await expect(
        sheet.getByText(`Revision ${String(revision)} · Saved to campaign`),
      ).toBeVisible();
    }
    await expect(active).toContainText("2 total");
    await sheet.reload();
    await openSection(sheet, "Overview");
    await expect(sheet.getByRole("spinbutton", { name: "Action points (2 max)" })).toHaveValue("2");
    await page.goto(origin);
    await openSection(page, "Campaigns");
    await page.getByRole("button", { name: "Dawn", exact: true }).click();
    const tracker = page
      .locator(".campaign-encounter")
      .filter({ has: page.getByRole("heading", { name: "DC20 encounter" }) });
    const expiry = tracker.getByRole("checkbox", { name: "Expire timed statuses as rounds pass" });
    const pass = tracker.getByRole("button", { name: "Pass round" });
    await pass.click();
    await expect(tracker).toContainText("1 round elapsed");
    await expect(active).toContainText("2 total");
    await expiry.click();
    await expect(expiry).toBeChecked();
    await pass.click();
    await expect(active).not.toContainText("Trap");
    await expect(active).toContainText("Roar · 1 round left");
    await expect(sheet.getByRole("spinbutton", { name: "Action points (3 max)" })).toHaveValue("3");
    await pass.click();
    await expect(sheet.getByRole("spinbutton", { name: "Action points (4 max)" })).toHaveValue("4");
    await expect(active).toHaveCount(0);
  } finally {
    await page.goto("about:blank").catch(() => undefined);
    await player.close();
    server.closeAllConnections();
    server.close();
    db.close();
  }
});

test("local turn damage, manual expiry, Undo and healing use the same saved conditions", async ({
  page,
}) => {
  await openApp(page);
  await page.getByLabel("Import a character JSON file").setInputFiles({
    name: "rook.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(makeDc20Character("Rook", defaultBuild))),
  });
  await expect(page).toHaveURL(/\/character-sheet\?browser=/);
  await openSection(page, "Conditions");
  await page.getByLabel("Stacks", { exact: true }).fill("2");
  await page.getByLabel("Rounds remaining").fill("1");
  await page.getByRole("button", { name: "Apply condition" }).click();
  await page.getByRole("button", { name: "Apply 2 start-of-turn damage" }).click();
  await openSection(page, "Overview");
  const health = page.getByRole("spinbutton", { name: "Health (11 max)" });
  await expect(health).toHaveValue("9");
  await openSection(page, "Conditions");
  const active = page.getByRole("region", { name: "Active conditions" });
  await page.getByRole("button", { name: "Advance my conditions one round" }).click();
  await expect(active).toContainText("No conditions are active.");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await active.getByRole("button", { name: "Remove one stack of Bleeding" }).click();
  await expect(active).toContainText("Bleeding 1");
  await openSection(page, "Overview");
  await health.fill("10");
  await openSection(page, "Conditions");
  await expect(active).toContainText("No conditions are active.");
});
