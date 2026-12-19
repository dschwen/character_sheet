import { once } from "node:events";
import { resolve } from "node:path";
import { campaignServer, createUser, openDatabase } from "../scripts/campaign-server.mjs";
import type { CampaignCommand } from "../src/lib/campaign-command";
import { chooseOption, expect, openApp, openSection, test } from "./support";

test("GUMSHOE separates core clues, spends, tests and case recovery", async ({ page }) => {
  await openApp(page);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("New character").click();
  await button("GUMSHOE SRD").click();
  const form = page.getByRole("dialog", { name: "Create a GUMSHOE investigator" });
  await form.getByLabel("Character name").fill("Alex North");
  await form.getByRole("button", { name: "Investigative", exact: true }).click();
  await form.getByLabel("Research", { exact: true }).fill("4");
  await form.getByRole("button", { name: "Review", exact: true }).click();
  await expect(form.getByRole("alert")).toContainText("excess rating");
  await form.getByRole("button", { name: "Investigative", exact: true }).click();
  await form.getByLabel("Research", { exact: true }).fill("1");
  await form.getByRole("button", { name: "Review", exact: true }).click();
  await button("Create character").click();
  await expect(page.getByRole("heading", { name: "Alex North" })).toBeVisible();
  await page.getByLabel("Athletics spend", { exact: true }).fill("2");
  await button("Test Athletics").click();
  await expect(page.getByText(/Rolled [1-6] \+ 2 spent/).first()).toBeVisible({ timeout: 15000 });
  await expect(page.getByText("Pool 6 / 8 · p. 34")).toBeVisible();
  await chooseOption(page.getByLabel("Weapon", { exact: true }), "heavy-gun-close");
  await button("Roll damage").click();
  await expect(page.getByText(/Rolled [1-6] \+ 3 for [4-9] damage/).first()).toBeVisible({
    timeout: 15000,
  });
  await openSection(page, "Investigation");
  await button("Spend 1 Research").click();
  await expect(button("Spend 1 Research")).toBeDisabled();
  await expect(page.getByText(/core information/)).toBeVisible();
  await page.reload();
  await openSection(page, "Investigation");
  await expect(button("Spend 1 Research")).toBeDisabled();
  await openSection(page, "General");
  await button("Take damage").click();
  await expect(page.getByText("8 / 9", { exact: true })).toBeVisible();
  await button("New case").click();
  await expect(page.getByText("Pool 6 / 8 · p. 34")).toBeVisible();
  await button("Athletics").click();
  await expect(page.getByText("Pool 8 / 8 · p. 34")).toBeVisible();
  await expect(page.getByText("8 / 9", { exact: true })).toBeVisible();
  await openSection(page, "Investigation");
  await expect(button("Spend 1 Research")).toBeEnabled();
});

test("a GUMSHOE campaign resolves tests once without initiative", async ({ page }) => {
  const db = openDatabase(":memory:");
  const server = campaignServer(db, { root: resolve("out"), origin: undefined });
  try {
    const key = createUser(db, "Sam");
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test port");
    const origin = "http://127.0.0.1:" + String(address.port);
    expect((await page.request.post(origin + "/api/login", { data: { key } })).ok()).toBe(true);
    const encounters: string[] = [];
    page.context().on("request", (req) => {
      if (req.url().includes("/encounter")) encounters.push(req.url());
    });
    await page.goto(origin);
    await openSection(page, "Campaigns");
    await page.getByLabel("Campaign name").fill("The case files");
    await chooseOption(page.getByRole("combobox", { name: "Game system", exact: true }), "gumshoe");
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await button("Create campaign").click();
    await expect(page.getByText("GUMSHOE SRD · Rules package 0.1.0")).toBeVisible();
    await button("Create character").click();
    await button("GUMSHOE SRD").click();
    await page.getByLabel("Character name").fill("Sam Taylor");
    const form = page.getByRole("dialog", { name: "Create a GUMSHOE investigator" });
    await form.getByRole("button", { name: "Review", exact: true }).click();
    await form.getByRole("button", { name: "Create character", exact: true }).click();
    await chooseOption(page.getByLabel("Campaign for Sam Taylor"), { label: "The case files" });
    await button("Assign Sam Taylor").click();
    const [editor] = await Promise.all([
      page.context().waitForEvent("page"),
      page.getByRole("link", { name: "Edit campaign sheet for Sam Taylor" }).click(),
    ]);
    await editor.getByLabel("Athletics spend", { exact: true }).fill("3");
    const sent = editor.waitForResponse((res) => res.url().endsWith("/commands"));
    await editor.getByRole("button", { name: "Test Athletics", exact: true }).click();
    const response = await sent;
    expect(response.ok(), await response.text()).toBe(true);
    const command = response.request().postDataJSON() as CampaignCommand;
    await expect(editor.locator(".dice-result")).toContainText(/Rolled [1-6] \+ 3 spent/);
    await expect(editor.getByText("Pool 5 / 8 · p. 34")).toBeVisible();
    const replay = await page.request.post(response.url(), { data: command });
    expect(await replay.json()).toEqual(await response.json());
    expect(db.prepare("SELECT count(*) AS rolls FROM campaign_rolls").get()).toMatchObject({
      rolls: 1,
    });
    await editor.reload();
    await expect(editor.getByText("Pool 5 / 8 · p. 34")).toBeVisible();
    await expect(editor.getByRole("heading", { name: "Initiative tracker" })).toHaveCount(0);
    expect(encounters).toEqual([]);
    await editor.close();
  } finally {
    server.closeAllConnections();
    server.close();
    db.close();
  }
});
