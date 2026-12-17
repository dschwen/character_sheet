import { once } from "node:events";
import { copyFile, mkdir, readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { characterDocumentSchema } from "../../../packages/rules-core/src/test/dnd/character.js";
import { resolve } from "node:path";
import {
  campaignServer,
  createUser,
  openDatabase,
  revokeUserSessions,
  rotateUserKey,
} from "../scripts/campaign-server.mjs";
import {
  accountAction,
  chooseOption,
  expect,
  expectChosen,
  openSection,
  savedCharacter,
  test,
} from "./support";
import type { APIRequestContext } from "@playwright/test";
import type { CampaignCommand } from "../src/lib/campaign-command";

test("two accounts join a persistent campaign and share an independent character copy", async ({
  page,
  browser,
}, testInfo) => {
  // Two clients animate and replay several rolls before the offline edits and database reopen.
  // Keep each assertion's deadline while allowing enough time for the combined scenario.
  test.setTimeout(120_000);
  await mkdir(testInfo.outputDir, { recursive: true });
  const file = testInfo.outputPath("campaign.sqlite");
  const db = openDatabase(file);
  const server = campaignServer(db, { root: resolve("out"), origin: undefined });
  const gmKey = createUser(db, "Morgan");
  const playerKey = createUser(db, "River");
  const guestKey = createUser(db, "Lee");
  const context = await browser.newContext();
  let pinnedDigest = "";
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing server port");
    const origin = "http://127.0.0.1:" + String(address.port);
    const player = await context.newPage();
    for (const [client, key] of [
      [page, gmKey],
      [player, playerKey],
    ] as const) {
      await client.goto(origin);
      await client.getByRole("button", { name: "Sign in", exact: true }).click();
      await client.getByText("Sign in with a legacy access key", { exact: true }).click();
      await client.getByLabel("Account access key").fill(key);
      await client.getByRole("button", { name: "Sign in with key", exact: true }).click();
      await accountAction(client, "Campaigns");
    }
    await page.getByLabel("Campaign name").fill("Moonwater");
    await chooseOption(page.getByRole("combobox", { name: "Game system", exact: true }), "dnd5e");
    await page.getByRole("button", { name: "Create campaign", exact: true }).click();
    await page.getByRole("button", { name: "Create invitation", exact: true }).click();
    const code = await page.getByLabel(/Single-use invitation/).inputValue();
    await player.getByLabel("Invitation code").fill(code);
    await player.getByRole("button", { name: "Join campaign", exact: true }).click();
    await expect(player.getByRole("heading", { name: "Moonwater" })).toBeVisible();
    await expect(player.getByRole("button", { name: "Create invitation" })).toHaveCount(0);
    const original = await savedCharacter(player);
    await player.getByRole("button", { name: "Import a copy of " + original.name }).click();
    await expect(
      player.getByRole("status").filter({ hasText: "Campaign copy saved" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Refresh roster" }).click();
    await expect(
      page.getByRole("listitem").filter({ hasText: original.name }).filter({ hasText: "River" }),
    ).toBeVisible();
    const home = (await (await page.request.get(origin + "/api/campaigns")).json()) as {
      campaigns: { id: string }[];
    };
    const campaignUrl = origin + "/api/campaigns/" + String(home.campaigns[0]?.id);
    const roster = (await (await page.request.get(campaignUrl)).json()) as {
      characters: { id: string }[];
      rules: { available: boolean; engineVersion: string; bundleDigest: string };
    };
    expect(roster.rules.available).toBe(true);
    expect(roster.rules.engineVersion).toMatch(/^\d+\.\d+\.\d+/);
    expect(roster.rules.bundleDigest).toMatch(/^[a-f0-9]{64}$/);
    pinnedDigest = roster.rules.bundleDigest;
    const sheetUrl = campaignUrl + "/characters/" + String(roster.characters[0]?.id);
    const snapshot = (await (await page.request.get(sheetUrl)).json()) as typeof original;
    expect(snapshot).toEqual({ ...original, id: roster.characters[0]?.id });
    expect(snapshot.id).not.toEqual(original.id);
    const invalid = {
      ...snapshot,
      build: { ...snapshot.build, speciesId: "srd521.species.missing" },
    };
    for (const response of [
      await player.request.post(campaignUrl + "/characters", { data: { character: invalid } }),
      await player.request.post(sheetUrl + "/edit", {
        data: { expectedRevision: 1, character: invalid },
      }),
    ]) {
      expect(response.status()).toBe(422);
      expect(await response.json()).toMatchObject({
        issues: expect.arrayContaining([
          expect.objectContaining({ code: "SPECIES_ENTITY_MISSING" }),
        ]),
      });
    }
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Download sheet" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe(original.name + ".json");
    // Both the GM and the owner start from the same server revision.
    const editors = await Promise.all(
      [page, player].map(async (rosterPage) => {
        const [editor] = await Promise.all([
          rosterPage.context().waitForEvent("page"),
          rosterPage.getByRole("link", { name: "Edit campaign sheet" }).click(),
        ]);
        await expect(editor.getByText("Revision 1 · Saved to campaign")).toBeVisible();
        await openSection(editor, "Play");
        return editor;
      }),
    );
    const [gmEditor, ownerEditor] = editors;
    if (!gmEditor || !ownerEditor) throw new Error("Missing campaign editor");
    const gmDice = page.locator(".campaign-dice");
    const ownerDice = ownerEditor.locator(".campaign-dice");
    await ownerDice.getByText("Campaign dice", { exact: true }).click();
    await gmDice.getByLabel("My dice color").fill("#8b1234");
    await gmDice.getByLabel("d20 text for 20", { exact: true }).fill("MAX");
    await gmDice.getByRole("button", { name: "Save dice settings" }).click();
    await expect(gmDice.getByText("Dice settings saved.")).toBeVisible();
    await ownerDice.getByLabel("My dice color").fill("#124b8b");
    await expect(ownerDice.getByLabel("d20 text for 1", { exact: true })).toHaveValue("1");
    await expect(ownerDice.getByLabel("d20 text for 20", { exact: true })).toHaveValue("20");
    await ownerDice.getByLabel("d20 text for 1", { exact: true }).fill("");
    await ownerDice.getByLabel("d20 text for 20", { exact: true }).fill("CRITICAL HIT");
    await ownerDice.getByRole("button", { name: "Save dice settings" }).click();
    await expect(ownerDice.getByText("Dice settings saved.")).toBeVisible();
    // An empty text returns to the number, and the settings belong to the account.
    await expect(ownerDice.getByLabel("d20 text for 1", { exact: true })).toHaveValue("1");
    const preferences = new URL("/api/dice-preferences", ownerEditor.url()).href;
    const ownStyle = { color: "#124b8b", lowFace: "1", highFace: "CRITICAL HIT" };
    expect(await (await player.request.get(preferences)).json()).toEqual(ownStyle);
    expect(await (await page.request.get(preferences)).json()).toMatchObject({ highFace: "MAX" });
    const tooLong = await player.request.post(preferences, {
      data: { ...ownStyle, highFace: "x".repeat(25) },
    });
    expect(tooLong.status()).toBe(400);
    await ownerEditor.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/unbound-method -- The wrapper calls it with the drawing context.
      const draw = CanvasRenderingContext2D.prototype.fillText;
      const painted = new Set<string>();
      Object.assign(window, { painted });
      CanvasRenderingContext2D.prototype.fillText = function (text, ...position) {
        painted.add(text);
        draw.call(this, text, ...position);
      };
    });
    await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/unbound-method -- The wrapper calls it with the drawing context.
      const draw = CanvasRenderingContext2D.prototype.fillText;
      const zeroLabels = new Set<string>();
      CanvasRenderingContext2D.prototype.fillText = function (
        this: CanvasRenderingContext2D,
        text,
        x,
        y,
        maxWidth,
      ) {
        if (text === "00" || text === "0") zeroLabels.add(text);
        if (zeroLabels.size === 2) {
          document.documentElement.dataset.percentileFaces = "drawn";
          CanvasRenderingContext2D.prototype.fillText = draw;
        }
        draw.call(this, text, x, y, maxWidth);
      };
    });
    // GM rolls are secret until the GM shows them to the players.
    const gmFeed = gmDice.getByRole("list", { name: "Recent campaign rolls" });
    const ownerFeed = ownerDice.getByRole("list", { name: "Recent campaign rolls" });
    await gmDice.getByLabel("Roll expression").fill("d12");
    await gmDice.getByRole("button", { name: "Roll dice" }).click();
    const secretRoll = gmFeed.getByRole("listitem").filter({ hasText: "Morgan · d12" });
    await expect(secretRoll).toContainText("Secret", { timeout: 20000 });
    const showRolls = gmDice.getByLabel("Show my rolls to players");
    await expect(showRolls).not.toBeChecked();
    await showRolls.check();
    await expect(showRolls).toBeChecked();
    await gmDice.getByLabel("Roll expression").fill("d20");
    const quickRoll = gmDice.getByRole("button", { name: "Quick roll", exact: true });
    const quickChoices = gmDice.getByRole("group", { name: "Quick roll dice" });
    // The dice box is busy until the visibility choice is saved.
    await expect(quickRoll).toBeEnabled();
    await quickRoll.press("Enter");
    await expect(quickChoices.getByRole("button")).toHaveText([
      "d4",
      "d6",
      "d8",
      "d10",
      "d12",
      "d20",
      "d100",
    ]);
    expect(
      await quickChoices.evaluate((menu) => {
        const bounds = menu.getBoundingClientRect();
        return bounds.left >= 0 && bounds.right <= window.innerWidth;
      }),
    ).toBe(true);
    await page.keyboard.press("Tab");
    await expect(quickChoices.getByRole("button", { name: "d4", exact: true })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(quickRoll).toBeFocused();
    await expect(quickChoices).toBeHidden();
    await quickRoll.click();
    await gmDice.getByLabel("Roll expression").click();
    await expect(quickChoices).toBeHidden();
    await quickRoll.click();
    await quickChoices.getByRole("button", { name: "d100", exact: true }).click();
    await expect(quickChoices).toBeHidden();
    await expect(gmDice.getByLabel("Roll expression")).toHaveValue("d20");
    await expect(page.locator("canvas").first()).toHaveCSS("position", "fixed");
    await expect(page.locator("html")).toHaveAttribute("data-percentile-faces", "drawn");
    const gmRoll = ownerFeed.getByRole("listitem").filter({ hasText: "Morgan · d100" });
    const percentile = gmRoll.locator(".campaign-die");
    await expect(percentile).toHaveText(/^(?:[1-9]\d?|100)$/, { timeout: 20000 });
    await expect(percentile).toHaveCSS("background-color", "rgb(139, 18, 52)");
    await expect(ownerFeed.getByText("Morgan · d12")).toHaveCount(0);
    await expect(ownerFeed.getByText("Secret")).toHaveCount(0);
    // The player's screen throws the GM's dice too.
    await expect(ownerEditor.locator("canvas").first()).toHaveCSS("position", "fixed");
    const notation = gmDice.getByLabel("Roll expression");
    await notation.fill("2d20,");
    await gmDice.getByRole("button", { name: "Roll dice" }).click();
    await expect(
      gmDice.getByText("Each result needs at least one die", { exact: false }),
    ).toBeVisible();
    await expect(ownerFeed.getByRole("listitem")).toHaveCount(1);
    await notation.fill("2d20+2d8, 3d8+2, d6");
    await notation.press("Enter");
    const typedRolls = ownerFeed.getByRole("listitem");
    await expect(typedRolls).toHaveCount(4, { timeout: 30000 });
    await expect(typedRolls.nth(0)).toContainText("Morgan · d6");
    await expect(typedRolls.nth(1)).toContainText("Morgan · 3d8+2");
    await expect(typedRolls.nth(1)).toContainText(/\d+ \+ 2 = \d+/);
    await expect(typedRolls.nth(2)).toContainText("Morgan · 2d20+2d8");
    await expect(typedRolls.nth(2)).toContainText(/2d20 rolled: \d+, \d+ · 2d8 rolled: \d+, \d+/);
    // The replayed d20s carry the GM's face text. Later replays have no d20 or d100.
    const ownerPainted = () =>
      ownerEditor.evaluate(() => [...(window as unknown as { painted: Set<string> }).painted]);
    await expect.poll(ownerPainted, { timeout: 30000 }).toContain("MAX");
    await ownerEditor.evaluate(() => {
      (window as unknown as { painted: Set<string> }).painted.clear();
    });
    await openSection(ownerEditor, "Overview");
    const saves = ownerEditor.locator(".panel").filter({
      has: ownerEditor.getByRole("heading", { name: "Saving throws", exact: true }),
    });
    const request = ownerEditor.waitForRequest(
      (first) => first.method() === "POST" && first.url().endsWith("/rolls"),
    );
    await saves.getByRole("button", { name: /^Strength\b/u }).click();
    const rollPayload = (await request).postDataJSON() as Record<string, unknown>;
    const ownerRoll = gmFeed.getByRole("listitem").filter({ hasText: `River · ${original.name}` });
    await expect(ownerRoll.locator(".campaign-die")).toHaveCSS(
      "background-color",
      "rgb(18, 75, 139)",
    );
    await expect(ownerRoll).toContainText(/Strength/);
    await expect(ownerEditor.locator(".dice-result .dice-face")).toHaveCSS(
      "background-color",
      "rgb(18, 75, 139)",
    );
    const painted = await ownerEditor.evaluate(() => [
      ...(window as unknown as { painted: Set<string> }).painted,
    ]);
    expect(painted).toEqual(expect.arrayContaining(["1", "19", "CRITICAL", "HIT"]));
    expect(painted).not.toContain("20");
    const rollsUrl = campaignUrl + "/rolls";
    expect((await player.request.post(rollsUrl, { data: rollPayload })).ok()).toBe(true);
    await expect(ownerRoll).toHaveCount(1);
    await gmEditor.getByText("Campaign dice", { exact: true }).click();
    await expect(gmEditor.getByLabel("My dice color")).toHaveValue("#8b1234");
    await openSection(ownerEditor, "Play");
    const editUrl = sheetUrl + "/edit";
    await gmEditor.route(editUrl, async (route) => {
      if (route.request().method() === "POST") await route.abort();
      else await route.continue();
    });
    await gmEditor.getByRole("button", { name: "Charmed", exact: true }).click();
    await ownerEditor.getByRole("button", { name: "Blinded", exact: true }).click();
    await expect(ownerEditor.getByText("Revision 2 · Saved to campaign")).toBeVisible();
    await expect(gmEditor.getByText(/The server has revision 2/)).toBeVisible();
    await gmEditor.unroute(editUrl);
    await expect(
      gmEditor.getByRole("button", { name: "Save to campaign", exact: true }),
    ).toBeDisabled();
    expect(
      (
        await page.request.post(sheetUrl + "/edit", {
          data: { character: snapshot, expectedRevision: 1 },
        })
      ).status(),
    ).toBe(409);
    await expect(gmEditor.getByRole("button", { name: "Charmed", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    gmEditor.once("dialog", (dialog) => void dialog.accept());
    await gmEditor.getByRole("button", { name: "Reload saved sheet" }).click();
    await expect(gmEditor.getByText("Revision 2 · Saved to campaign")).toBeVisible();
    await openSection(gmEditor, "Play");
    await expect(gmEditor.getByRole("button", { name: "Blinded", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(gmEditor.getByRole("button", { name: "Charmed", exact: true })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await gmEditor.getByRole("button", { name: "Charmed", exact: true }).click();
    await expect(gmEditor.getByText("Revision 3 · Saved to campaign")).toBeVisible();
    expect(await savedCharacter(player)).toEqual(original);
    expect((await page.request.post(editUrl, { data: { character: snapshot } })).status()).toBe(
      400,
    );
    expect(
      (
        await page.request.post(editUrl, { data: { expectedRevision: 3, character: original } })
      ).status(),
    ).toBe(400);
    expect(
      (
        await player.request.post(campaignUrl + "/characters", { data: { character: original } })
      ).status(),
    ).toBe(409);
    expect((await player.request.post(campaignUrl + "/invite", { data: {} })).status()).toBe(403);
    await accountAction(player, "Sign out");
    await expect(player.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    expect((await player.request.get(sheetUrl)).status()).toBe(401);
    await player.request.post(origin + "/api/login", { data: { key: guestKey } });
    expect(await (await player.request.get(origin + "/api/campaigns")).json()).toMatchObject({
      campaigns: [],
    });
    expect((await player.request.get(sheetUrl)).status()).toBe(404);
    expect((await player.request.get(rollsUrl)).status()).toBe(404);
    expect((await player.request.get(rollsUrl + "/events")).status()).toBe(404);
    expect((await player.request.post(rollsUrl, { data: rollPayload })).status()).toBe(404);
    expect(
      (
        await player.request.post(editUrl, { data: { expectedRevision: 3, character: snapshot } })
      ).status(),
    ).toBe(404);
    expect((await player.request.post(origin + "/api/join", { data: { code } })).status()).toBe(
      404,
    );
    const invite = (await (
      await page.request.post(campaignUrl + "/invite", { data: {} })
    ).json()) as {
      code: string;
    };
    db.prepare("UPDATE invitations SET expires = 0").run();
    expect(
      (await player.request.post(origin + "/api/join", { data: { code: invite.code } })).status(),
    ).toBe(404);
    const fresh = (await (
      await page.request.post(campaignUrl + "/invite", { data: {} })
    ).json()) as { code: string };
    expect((await player.request.post(origin + "/api/join", { data: fresh })).ok()).toBe(true);
    expect((await player.request.get(sheetUrl)).ok()).toBe(true);
    expect((await player.request.get(editUrl)).status()).toBe(403);
    expect((await player.request.get(editUrl + "/events")).status()).toBe(403);
    expect(
      (
        await player.request.post(editUrl, { data: { expectedRevision: 3, character: snapshot } })
      ).status(),
    ).toBe(403);
    db.prepare("UPDATE campaign_rules SET bundle_digest=?").run("a".repeat(64));
    expect(await (await page.request.get(campaignUrl)).json()).toMatchObject({
      rules: { available: false },
    });
    expect((await page.request.get(editUrl)).status()).toBe(503);
    expect(
      (
        await page.request.post(editUrl, { data: { expectedRevision: 3, character: snapshot } })
      ).status(),
    ).toBe(503);
    expect(
      (
        await page.request.post(campaignUrl + "/characters", { data: { character: original } })
      ).status(),
    ).toBe(503);
    await page.getByRole("button", { name: "Refresh roster" }).click();
    await expect(page.getByRole("link", { name: "Edit campaign sheet" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Download sheet" })).toBeEnabled();
    expect((await page.request.get(sheetUrl)).ok()).toBe(true);
    db.prepare("UPDATE campaign_rules SET bundle_digest=?").run(pinnedDigest);
  } finally {
    await page.goto("about:blank").catch(() => undefined);
    await context.close();
    server.closeAllConnections();
    await new Promise<void>((done) =>
      server.close(() => {
        done();
      }),
    );
    db.close();
  }
  const restoredFile = testInfo.outputPath("restored.sqlite");
  await copyFile(file, restoredFile);
  const reopened = openDatabase(restoredFile);
  try {
    expect(reopened.prepare("SELECT COUNT(*) AS n FROM characters").get()).toEqual({ n: 1 });
    expect(reopened.prepare("SELECT COUNT(*) AS n FROM members").get()).toEqual({ n: 3 });
    expect(reopened.prepare("SELECT revision FROM characters").get()).toEqual({ revision: 3 });
    expect(reopened.prepare("SELECT bundle_digest FROM campaign_rules").get()).toEqual({
      bundle_digest: pinnedDigest,
    });
    const saved = reopened.prepare("SELECT document FROM characters").get();
    expect(reopened.prepare("SELECT COUNT(*) AS n FROM campaign_rolls").get()).toEqual({ n: 6 });
    expect(typeof saved?.document).toBe("string");
    expect(JSON.parse(String(saved?.document))).toMatchObject({
      state: {
        conditionIds: expect.arrayContaining([
          "srd521.condition.blinded",
          "srd521.condition.charmed",
        ]),
      },
    });
  } finally {
    reopened.close();
  }
});

test("Bless spends one slot, applies to another player, and ends by casting source", async ({
  page,
  browser,
}) => {
  // Two clients exercise casting, offline polling, expiry and membership changes in sequence.
  test.setTimeout(120_000);
  const db = openDatabase(":memory:");
  const server = campaignServer(db, { root: resolve("out"), origin: undefined });
  const context = await browser.newContext();
  try {
    const gmKey = createUser(db, "Morgan");
    const playerKey = createUser(db, "River");
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing server port");
    const origin = "http://127.0.0.1:" + String(address.port);
    const post = async (request: APIRequestContext, path: string, data: object) => {
      const response = await request.post(origin + path, { data });
      expect(response.ok(), await response.text()).toBe(true);
      return (await response.json()) as { id: string; code: string; castId: string };
    };
    const fixture = async (file: string) =>
      characterDocumentSchema.parse(
        JSON.parse(
          await readFile(resolve("../../packages/test-fixtures/characters", file), "utf8"),
        ) as unknown,
      );
    await post(page.request, "/api/login", { key: gmKey });
    await post(context.request, "/api/login", { key: playerKey });
    const { id } = await post(page.request, "/api/campaigns", {
      name: "Moonwater",
      systemId: "dnd5e",
    });
    const path = "/api/campaigns/" + id;
    await post(context.request, "/api/join", await post(page.request, path + "/invite", {}));
    const cleric = await fixture("cleric-5.json");
    const initialSpent = cleric.state.expendedSpellSlots["1"] ?? 0;
    const { id: casterId } = await post(page.request, path + "/characters", { character: cleric });
    const { id: otherCaster } = await post(page.request, path + "/characters", {
      character: { ...cleric, id: "another-cleric", name: "Nera" },
    });
    const fighter = await fixture("fighter-1.json");
    const { id: targetId } = await post(context.request, path + "/characters", {
      character: fighter,
    });
    const { id: otherCampaign } = await post(page.request, "/api/campaigns", {
      name: "Elsewhere",
      systemId: "dnd5e",
    });
    const { id: outsider } = await post(
      page.request,
      `/api/campaigns/${otherCampaign}/characters`,
      { character: fighter },
    );
    const command = {
      actionId: "cast-bless",
      requestId: randomUUID(),
      actor: { id: casterId, revision: 1 },
      targets: [{ id: targetId, revision: 1 }],
      inputs: { slotLevel: 1, rangeConfirmed: true },
    };
    expect(
      (await context.request.post(origin + path + "/commands", { data: command })).status(),
    ).toBe(403);
    expect(
      (
        await page.request.post(origin + path + "/commands", {
          data: {
            ...command,
            targets: [...command.targets, { id: outsider, revision: 1 }],
          },
        })
      ).status(),
    ).toBe(404);
    expect(
      (
        await page.request.post(origin + path + "/commands", {
          data: {
            ...command,
            targets: [{ id: targetId, revision: 2 }],
          },
        })
      ).status(),
    ).toBe(409);
    expect(db.prepare("SELECT COUNT(*) AS count FROM campaign_casts").get()).toEqual({ count: 0 });

    await page.goto(origin);
    await openSection(page, "Campaigns");
    await page.getByRole("button", { name: "Moonwater", exact: true }).click();
    const editCaster = page.getByRole("link", {
      name: `Edit campaign sheet for ${cleric.name}`,
      exact: true,
    });
    await expect(editCaster).toHaveText("");
    await expect(page.getByRole("button", { name: /Cast Bless/ })).toHaveCount(0);
    const [casterPage] = await Promise.all([
      page.context().waitForEvent("page"),
      editCaster.click(),
    ]);
    await openSection(casterPage, "Play");
    const spellDialog = casterPage.getByRole("dialog", { name: "Cast Bless" });
    await casterPage.getByRole("button", { name: "Upcast Bless", exact: true }).click();
    await casterPage.getByRole("menuitem", { name: "Cast +1 level", exact: true }).click();
    await expectChosen(spellDialog.getByRole("combobox", { name: "Spell slot" }), "2");
    await spellDialog.getByRole("button", { name: "Close spell dialog" }).click();
    await casterPage.getByRole("button", { name: "Cast Bless", exact: true }).click();
    await expectChosen(spellDialog.getByRole("combobox", { name: "Spell slot" }), "1");
    await spellDialog.getByRole("checkbox", { name: fighter.name, exact: true }).check();
    await spellDialog.getByRole("checkbox", { name: /Targets are within/ }).check();
    const request = casterPage.waitForRequest((request) => request.url().endsWith("/commands"));
    await spellDialog.getByRole("button", { name: "Cast Bless on targets" }).click();
    const firstCommand = (await request).postDataJSON() as CampaignCommand;
    expect(firstCommand.actionId).toBe("cast-bless");
    await expect(
      casterPage.getByText(`${cleric.name} cast Bless on ${fighter.name} using a level 1 slot.`),
    ).toBeVisible();
    const receipt = await post(page.request, path + "/commands", firstCommand);
    expect(await post(page.request, path + "/commands", firstCommand)).toEqual(receipt);
    expect(
      (
        await page.request.post(origin + path + "/commands", {
          data: { ...firstCommand, inputs: { ...firstCommand.inputs, slotLevel: 2 } },
        })
      ).status(),
    ).toBe(409);
    const savedCaster = characterDocumentSchema.parse(
      await (await page.request.get(origin + path + "/characters/" + casterId)).json(),
    );
    expect(savedCaster.state.expendedSpellSlots["1"]).toBe(initialSpent + 1);
    expect(savedCaster.state.concentrationSpellId).toBe("srd521.spell.bless");
    expect(db.prepare("SELECT revision FROM characters WHERE id=?").get(targetId)).toEqual({
      revision: 2,
    });

    const targetPage = await context.newPage();
    await targetPage.goto(`${origin}/campaign-sheet?campaign=${id}&character=${targetId}`);
    await expect(targetPage.getByText(`Blessed from ${cleric.name}`)).toBeVisible();
    await expect(targetPage.getByText("Live updates", { exact: true })).toBeVisible();
    const castAgain = await post(page.request, path + "/commands", {
      ...command,
      actor: { id: otherCaster, revision: 1 },
      targets: [{ id: targetId, revision: 2 }],
    });
    expect(castAgain.castId).not.toEqual(receipt.castId);
    await expect(targetPage.getByText("Blessed from Nera")).toBeVisible();
    const saves = targetPage.locator(".panel").filter({
      has: targetPage.getByRole("heading", { name: "Saving throws", exact: true }),
    });
    await saves.getByRole("button", { name: /^Strength\b/u }).click();
    await expect(targetPage.locator(".dice-result")).toContainText("Blessed 1d4:", {
      timeout: 20000,
    });
    await expect(targetPage.locator(".dice-result").getByText(/Blessed 1d4:/)).toHaveCount(1);

    await expect(casterPage.getByText("Revision 2 · Saved to campaign")).toBeVisible();
    await casterPage.getByRole("button", { name: "End", exact: true }).click();
    await expect(casterPage.getByText("Revision 3 · Saved to campaign")).toBeVisible();
    await casterPage.close();
    await expect(targetPage.getByText("Blessed from Nera")).toBeVisible();
    await expect(targetPage.getByText(`Blessed from ${cleric.name}`)).toHaveCount(0);
    await context.setOffline(true);
    await expect(targetPage.getByText(/Connection lost/)).toBeVisible();
    const rollBeforeReconnect = {
      requestId: randomUUID(),
      label: "Table initiative",
      expression: "11 + 3 = 14",
      detail: "1d20",
      total: 14,
    };
    // The GM shows this roll to the players, who receive it when they reconnect.
    await post(page.request, path + "/rolls/visibility", { public: true });
    await post(page.request, path + "/rolls", rollBeforeReconnect);
    expect(
      await (await page.request.get(origin + `/api/campaigns/${otherCampaign}/rolls`)).json(),
    ).toMatchObject({ rolls: [] });
    const endOther = characterDocumentSchema.parse(
      await (await page.request.get(origin + path + "/characters/" + otherCaster)).json(),
    );
    delete endOther.state.concentrationSpellId;
    await post(page.request, path + "/characters/" + otherCaster + "/edit", {
      character: endOther,
      expectedRevision: 2,
    });
    await expect(targetPage.getByText("Blessed from Nera")).toBeVisible();
    await context.setOffline(false);
    await expect(targetPage.getByText("Revision 5 · Saved to campaign")).toBeVisible();
    await expect(targetPage.getByText(/Blessed from/)).toHaveCount(0);
    await expect(targetPage.locator(".campaign-dice summary")).toContainText(
      "Morgan · Table initiative",
    );

    const pollPage = await context.newPage();
    await pollPage.route("**/api/live-events", async (route) => {
      await route.fulfill({ status: 502, body: "Streaming blocked" });
    });
    await pollPage.goto(`${origin}/campaign-sheet?campaign=${id}&character=${targetId}`);
    await expect(pollPage.getByText("Checking for updates periodically")).toBeVisible();
    await openSection(pollPage, "Play");
    await post(page.request, path + "/commands", {
      ...command,
      requestId: randomUUID(),
      actor: { id: casterId, revision: 3 },
      targets: [{ id: targetId, revision: 5 }],
    });
    await expect(pollPage.getByText(`Blessed from ${cleric.name}`)).toBeVisible({ timeout: 12000 });
    await expect(pollPage.getByRole("button", { name: "Blinded", exact: true })).toBeVisible();
    await pollPage.close();

    const tracker = page.locator(".campaign-encounter");
    await expect(tracker.getByText(/Out of combat · 0 rounds elapsed/)).toBeVisible();
    const encounterPath = path + "/encounter";
    async function advance(action: string) {
      const state = (await (await page.request.get(origin + encounterPath)).json()) as {
        revision: number;
      };
      return post(page.request, path + "/commands", {
        actionId: "update-encounter",
        requestId: randomUUID(),
        encounterRevision: state.revision,
        inputs: { operation: { action } },
      });
    }
    expect(
      (
        await context.request.post(origin + path + "/commands", {
          data: {
            actionId: "update-encounter",
            requestId: randomUUID(),
            encounterRevision: 0,
            inputs: { operation: { action: "pass-round" } },
          },
        })
      ).status(),
    ).toBe(403);
    // The disabled timer does not count downtime that occurred before the GM enables it.
    const roundRequest = page.waitForRequest((request) => request.url().endsWith("/commands"));
    await tracker.getByRole("button", { name: "Pass round", exact: true }).click();
    await expect(tracker.getByText(/Out of combat · 1 round elapsed/)).toBeVisible();
    const passRound = (await roundRequest).postDataJSON() as CampaignCommand;
    expect(passRound.actionId).toBe("update-encounter");
    expect(await post(page.request, path + "/commands", passRound)).toMatchObject({
      encounter: { elapsedRounds: 1 },
    });
    await expect(targetPage.getByText(`Blessed from ${cleric.name}`)).toBeVisible();
    const target = characterDocumentSchema.parse(
      await (await context.request.get(origin + path + "/characters/" + targetId)).json(),
    );
    target.state.activeEffectIds.push("srd521.status.spell.haste");
    await post(context.request, path + "/characters/" + targetId + "/edit", {
      character: target,
      expectedRevision: 6,
    });
    const automaticExpiry = tracker.getByLabel("Expire timed statuses as rounds pass");
    await automaticExpiry.click();
    await expect(automaticExpiry).toBeChecked();
    await tracker.getByLabel("Combatant name").fill("Previous encounter combatant");
    await tracker.getByRole("button", { name: "Add combatant", exact: true }).click();
    await expect(tracker.getByRole("listitem")).toContainText("Previous encounter combatant");
    await openSection(targetPage, "Play");
    const playerRoster = await context.newPage();
    await playerRoster.goto(origin);
    await openSection(playerRoster, "Campaigns");
    await playerRoster.getByRole("button", { name: "Moonwater", exact: true }).click();
    const rosterBanner = playerRoster.locator(".campaign-combat-announcement");
    await expect(rosterBanner.getByText("In combat", { exact: true })).toHaveCount(0);
    await tracker.getByRole("button", { name: "Start combat", exact: true }).click();
    await expect(
      tracker.getByText(/Combat round 1 · 1 round elapsed · Rolling initiative/),
    ).toBeVisible();
    await expect(tracker.getByRole("listitem")).toHaveCount(0);
    await expect(tracker.getByRole("button", { name: "Begin turns", exact: true })).toBeDisabled();
    const banner = targetPage.locator(".campaign-combat-announcement");
    await expect(banner.getByText("In combat", { exact: true })).toBeInViewport();
    await expect(rosterBanner.getByText("In combat", { exact: true })).toBeVisible();
    await playerRoster.close();
    await expect(targetPage.getByRole("button", { name: "Blinded", exact: true })).toBeVisible();
    const initiativeButton = targetPage.getByRole("button", {
      name: /^Roll initiative [+−-]?\d+$/u,
    });
    const initiativePost = () =>
      targetPage.waitForResponse(
        (response) =>
          response.url().endsWith("/commands") && response.request().method() === "POST",
      );
    const rolled = initiativePost();
    await banner.getByRole("button", { name: "Roll initiative", exact: true }).click();
    const result = (await (await rolled).json()) as {
      initiative: { recorded: boolean; score: number };
    };
    expect(result.initiative.recorded).toBe(true);
    await expect(
      banner.getByText(`Initiative recorded · ${String(result.initiative.score)}`),
    ).toBeVisible();
    const score = tracker.getByRole("spinbutton", { name: `Initiative for ${fighter.name}` });
    await expect(score).toHaveValue(String(result.initiative.score));
    const rerolled = initiativePost();
    await initiativeButton.click();
    const duplicate = await rerolled;
    expect(await duplicate.json()).toEqual({
      initiative: { recorded: false, score: result.initiative.score },
    });
    const rerollRequest = duplicate.request().postDataJSON() as CampaignCommand;
    expect(rerollRequest.actionId).toBe("record-initiative");
    await expect(targetPage.getByText(/Initiative is already set to/)).toBeVisible();
    await expect(score).toHaveValue(String(result.initiative.score));
    const rosterRolls = page.getByRole("list", { name: "Recent campaign rolls" });
    await expect(
      rosterRolls.getByRole("listitem").filter({ hasText: `River · ${fighter.name} · Initiative` }),
    ).toHaveCount(1);
    await score.fill("12");
    const playerRow = tracker.getByRole("listitem").filter({ hasText: fighter.name });
    await playerRow.getByRole("button", { name: "Update", exact: true }).click();
    await tracker.getByLabel("Combatant name").fill("Goblin scout");
    await tracker.getByLabel("Initiative", { exact: true }).fill("18");
    await tracker.getByRole("button", { name: "Add combatant", exact: true }).click();
    await tracker.getByRole("button", { name: "Begin turns", exact: true }).click();
    await banner.getByRole("button", { name: "View Combat", exact: true }).click();
    const playerTracker = targetPage.locator(".campaign-encounter");
    await expect(
      playerTracker.getByText(/Combat round 1 · 1 round elapsed · Turn: Goblin scout/),
    ).toBeVisible();
    await expect(playerTracker.getByRole("button", { name: "Next turn" })).toHaveCount(0);
    await expect(tracker.getByRole("button", { name: "Pass round" })).toHaveCount(0);
    await score.fill("30");
    await playerRow.getByRole("button", { name: "Update", exact: true }).click();
    await expect(playerTracker.getByRole("listitem").first()).toContainText(fighter.name);
    await expect(
      playerTracker.getByText(/Combat round 1 · 1 round elapsed · Turn: Goblin scout/),
    ).toBeVisible();
    await tracker.getByRole("button", { name: "Next turn" }).click();
    await expect(
      playerTracker.getByText(`Combat round 1 · 1 round elapsed · Turn: ${fighter.name}`),
    ).toBeVisible();
    await score.fill("10");
    await playerRow.getByRole("button", { name: "Update", exact: true }).click();
    await expect(playerTracker.getByRole("listitem").first()).toContainText("Goblin scout");
    await expect(
      playerTracker.getByText(`Combat round 1 · 1 round elapsed · Turn: ${fighter.name}`),
    ).toBeVisible();
    await tracker.getByRole("button", { name: "Next turn" }).click();
    await expect(
      playerTracker.getByText(/Combat round 2 · 2 rounds elapsed · Turn: Goblin scout/),
    ).toBeVisible();
    await tracker.getByRole("button", { name: "End combat" }).click();
    await expect(banner.getByText("In combat", { exact: true })).toHaveCount(0);
    for (let i = 0; i < 8; i += 1) await advance("pass-round");
    await expect(playerTracker.getByText(/Out of combat · 10 rounds elapsed/)).toBeVisible();
    await expect(targetPage.getByText(`Blessed from ${cleric.name}`)).toBeVisible();
    await tracker.getByRole("button", { name: "Pass round", exact: true }).click();
    await expect(targetPage.getByText(/Blessed from/)).toHaveCount(0);
    await expect(playerTracker.getByText(/Out of combat · 11 rounds elapsed/)).toBeVisible();
    const expired = characterDocumentSchema.parse(
      await (await context.request.get(origin + path + "/characters/" + targetId)).json(),
    );
    expect(expired.state.activeEffectIds).toContain("srd521.status.spell.haste-lethargy");
    expect(expired.state.activeEffectIds).not.toContain("srd521.status.spell.haste");
    expect(
      (await (await page.request.get(origin + path + "/characters/" + casterId)).json()) as unknown,
    ).toMatchObject({ state: { expendedSpellSlots: { "1": initialSpent + 2 } } });
    page.once("dialog", (dialog) => void dialog.accept());
    await tracker.getByRole("button", { name: "Clear initiative", exact: true }).click();
    await expect(playerTracker.getByRole("listitem")).toHaveCount(0);
    expect(
      await (
        await context.request.post(origin + path + "/commands", { data: rerollRequest })
      ).json(),
    ).toEqual({ initiative: { recorded: false, score: result.initiative.score } });
    await expect(playerTracker.getByRole("listitem")).toHaveCount(0);
    expect(
      await (
        await context.request.post(origin + path + "/commands", {
          data: {
            ...rerollRequest,
            requestId: randomUUID(),
            inputs: { ...rerollRequest.inputs, total: 17 },
          },
        })
      ).json(),
    ).toMatchObject({ initiative: { recorded: true, score: 17 } });
    await expect(playerTracker.getByRole("listitem")).toContainText("17");

    const newKey = String(rotateUserKey(db, "River"));
    expect((await context.request.get(origin + encounterPath)).status()).toBe(401);
    expect(
      (await context.request.post(origin + "/api/login", { data: { key: playerKey } })).status(),
    ).toBe(401);
    await post(context.request, "/api/login", { key: newKey });
    expect(revokeUserSessions(db, "River")).toBe(1);
    expect((await context.request.get(origin + path + "/rolls")).status()).toBe(401);
    await post(context.request, "/api/login", { key: newKey });
    expect((await context.request.get(origin + path + "/characters/" + targetId)).ok()).toBe(true);
    const members = (await (await page.request.get(origin + path)).json()) as {
      members: { id: string; name: string }[];
    };
    const gm = members.members.find(({ name }) => name === "Morgan");
    if (!gm) throw new Error("Missing campaign GM.");
    await page.getByText("Manage campaign members", { exact: true }).click();
    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "Make River GM", exact: true }).click();
    await expect(page.getByText("River is now the GM.")).toBeVisible();
    expect((await page.request.post(origin + path + "/invite", { data: {} })).status()).toBe(403);
    await page.goto("about:blank");
    await post(context.request, path + "/members/" + gm.id, { action: "remove" });
    expect((await page.request.get(origin + encounterPath)).status()).toBe(404);
    expect((await page.request.get(origin + path + "/rolls")).status()).toBe(404);
    expect((await context.request.get(origin + path + "/characters/" + casterId)).ok()).toBe(true);
  } finally {
    await page.goto("about:blank").catch(() => undefined);
    await context.close();
    server.closeAllConnections();
    await new Promise<void>((done) => {
      server.close(() => {
        done();
      });
    });
    db.close();
  }
});
