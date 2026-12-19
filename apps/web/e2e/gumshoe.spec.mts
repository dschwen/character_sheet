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
    const coverage = page.locator(".party-coverage");
    await coverage.getByText("20 / 40 covered").click();
    await expect(coverage.locator("dl div").filter({ hasText: "Research" })).toContainText(
      "Sam Taylor",
    );
    await coverage.getByLabel("Show gaps only").check();
    await expect(coverage.locator("dt")).toHaveCount(20);
    await expect(coverage.getByText("Research", { exact: true })).toHaveCount(0);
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

test("the case board keeps GM drafts private and streams shared clues", async ({
  page,
  browser,
}) => {
  const db = openDatabase(":memory:");
  const server = campaignServer(db, { root: resolve("out"), origin: undefined });
  const context = await browser.newContext();
  try {
    const player = await context.newPage();
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing port");
    const origin = "http://127.0.0.1:" + String(address.port);
    for (const [client, name] of [
      [page, "Keeper"],
      [player, "Detective"],
    ] as const) {
      const key = createUser(db, name);
      expect((await client.request.post(origin + "/api/login", { data: { key } })).ok()).toBe(true);
      await client.goto(origin);
      await openSection(client, "Campaigns");
    }
    const click = async (name: string) => page.getByRole("button", { name, exact: true }).click();
    await page.getByLabel("Campaign name").fill("Night Train");
    await chooseOption(page.getByRole("combobox", { name: "Game system", exact: true }), "gumshoe");
    await click("Create campaign");
    await click("Create invitation");
    await player
      .getByLabel("Invitation code")
      .fill(await page.getByLabel(/Single-use invitation/).inputValue());
    await player.getByRole("button", { name: "Join campaign", exact: true }).click();
    await expect(player.getByText("No clues shared yet.")).toBeVisible();
    await expect(player.getByRole("button", { name: "New clue" })).toHaveCount(0);
    await click("New clue");
    await page.getByLabel("Clue title").fill("Carriage 7");
    await page.getByLabel("Clue details").fill("A ticket punched twice.");
    const saving = page.waitForResponse(
      (r) => r.url().endsWith("/board/gm") && r.request().method() === "POST",
    );
    await click("Save for GM");
    const response = await saving;
    expect(response.ok(), await response.text()).toBe(true);
    const url = response.url().slice(0, -3);
    const data = response.request().postDataJSON() as Record<string, unknown>;
    await expect(page.getByText("GM only", { exact: true })).toBeVisible();
    expect(await (await player.request.get(url)).json()).toEqual({ revision: 0, entries: [] });
    expect((await player.request.get(url + "/gm")).status()).toBe(403);
    expect(
      (await player.request.post(url, { data: { ...data, expectedViewer: undefined } })).status(),
    ).toBe(403);
    expect((await page.request.post(url, { data })).status()).toBe(409);
    await click("Edit Carriage 7");
    await page.getByLabel("Share with players").check();
    await click("Save and share");
    await expect(player.getByText("A ticket punched twice.")).toBeVisible();
    await player.reload();
    await openSection(player, "Campaigns");
    await player.getByRole("button", { name: "Night Train", exact: true }).click();
    await expect(player.getByText("A ticket punched twice.")).toBeVisible();
    await click("Edit Carriage 7");
    await page.getByLabel("Share with players").uncheck();
    await click("Save for GM");
    await expect(player.getByText("No clues shared yet.")).toBeVisible();
    expect(await (await player.request.get(url)).json()).toEqual({ revision: 2, entries: [] });
    page.once("dialog", (dialog) => void dialog.accept());
    await click("Delete Carriage 7");
    await expect(page.getByText("No clues shared yet.")).toBeVisible();
    const home = (await (await player.request.get(origin + "/api/campaigns")).json()) as {
      user: { id: string };
    };
    const removal = await page.request.post(url.replace(/\/board$/, "/members/" + home.user.id), {
      data: { action: "remove" },
    });
    expect(removal.ok()).toBe(true);
    expect((await player.request.get(url)).status()).toBe(404);
    expect(
      (
        await player.request.post(url, { data: { ...data, expectedViewer: home.user.id } })
      ).status(),
    ).toBe(404);
  } finally {
    await context.close();
    server.closeAllConnections();
    server.close();
    db.close();
  }
});
