import { dc20Document } from "../src/test/dc20-rules.mjs";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { campaignServer, createUser, openDatabase } from "../scripts/campaign-server.mjs";
import type { CampaignCommand } from "../src/lib/campaign-command";
import { accountAction, chooseOption, expect, openSection, test } from "./support";

test("chooses DC20, opens its sheet, syncs to the shared library and keeps D&D campaigns separate", async ({
  page,
}) => {
  const db = openDatabase(":memory:");
  const server = campaignServer(db, { root: resolve("out"), origin: undefined });
  try {
    const key = createUser(db, "Morgan");
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing server port");
    const origin = "http://127.0.0.1:" + String(address.port);
    await page.goto(origin);
    await page.getByRole("button", { name: "New character", exact: true }).click();
    const systems = page.getByRole("dialog", { name: "Choose a game system" });
    await expect(systems.getByRole("button", { name: "D&D 5e (2024)" })).toBeVisible();
    await systems.getByRole("button", { name: "DC20 Beta 0.10" }).click();
    const builder = page.getByRole("dialog", { name: "Create a DC20 character" });
    await builder.getByLabel("Character name").fill("Rook");
    const steps = builder.getByRole("navigation", { name: "Character creation steps" });
    await steps.getByRole("button", { name: "Proficiencies" }).click();
    await builder.getByRole("checkbox", { name: "Athletics" }).check();
    const adept = builder.getByRole("group", { name: "Adept skills (2 more points each)" });
    await adept.getByRole("checkbox", { name: "Athletics" }).check();
    await expect(builder.getByText(/Unspent: 2 skill points/)).toBeVisible();
    await builder.getByText("Trades", { exact: true }).click();
    await chooseOption(builder.getByLabel("Blacksmithing", { exact: true }), "2");
    await builder.getByText("Languages", { exact: true }).click();
    await chooseOption(builder.getByLabel("Elvish", { exact: true }), "2");
    const conversion = builder.getByRole("spinbutton", {
      name: "Trade points converted to languages",
    });
    await conversion.fill("1");
    await steps.getByRole("button", { name: "Review" }).click();
    await expect(builder.getByRole("alert")).toContainText("Trade mastery and conversions exceed");
    await expect(builder.getByRole("button", { name: "Create character" })).toBeDisabled();
    await steps.getByRole("button", { name: "Proficiencies" }).click();
    await conversion.fill("0");
    await steps.getByRole("button", { name: "Review" }).click();
    await builder.getByRole("button", { name: "Create character" }).click();
    await expect(page).toHaveURL(/\/character-sheet\?browser=/);
    await expect(page.getByRole("heading", { name: "Rook" })).toBeVisible();
    const localDice = page.locator(".campaign-dice");
    await localDice.getByText("Dice", { exact: true }).click();
    await localDice.getByLabel("Roll expression").fill("d6");
    await localDice.getByRole("button", { name: "Roll dice", exact: true }).click();
    await expect(localDice.getByRole("status")).toHaveText(/^d6 = [1-6]$/i);

    await expect(
      page.getByRole("button", { name: "Precision defense 13", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Area defense 13", exact: true })).toBeVisible();
    await expect(page.getByText("Trades: Blacksmithing (Adept)")).toBeVisible();
    await expect(page.getByText("Languages: Common (Fluent), Elvish (Fluent)")).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Attributes" }).getByRole("button", { name: "Might +3" }),
    ).toBeVisible();
    const athletics = page.getByRole("button", { name: "Athletics MIG +7", exact: true });
    await expect(athletics.locator(".prof-dot")).toHaveClass(/expertise/);
    const sheetSections = page.getByRole("navigation", { name: "Character sheet sections" });
    await sheetSections.getByRole("button", { name: "Combat", exact: true }).click();
    await expect(
      page
        .getByRole("region", { name: "Combat checks" })
        .getByRole("button", { name: /^Martial check / }),
    ).toBeEnabled();
    await sheetSections.getByRole("button", { name: "Spellcasting", exact: true }).click();
    await expect(
      page
        .getByRole("region", { name: "Casting resources" })
        .getByRole("spinbutton", { name: /^Mana points / }),
    ).toBeVisible();
    await page.getByRole("button", { name: /^Spell check / }).click();
    await expect(page.locator(".dice-result")).toContainText("Spell · Normal");
    await sheetSections.getByRole("button", { name: "Overview", exact: true }).click();
    const health = page.getByRole("spinbutton", { name: "Health (11 max)" });
    await expect(health).toHaveValue("11");
    const heal = page.getByRole("button", { name: "Spend a Rest Point to heal" });
    const rest = page.getByRole("spinbutton", { name: "Rest points (11 max)" });
    await expect(heal).toBeDisabled();
    const localRecord = () =>
      page.evaluate(() => {
        const id = new URL(location.href).searchParams.get("browser");
        if (!id) throw new Error("Missing browser character key.");
        return JSON.parse(
          localStorage.getItem("dnd-character-manager.browser-character." + id) ?? "null",
        ) as {
          character: object;
          revision: number;
          createdAt: string;
          updatedAt: string;
        };
      });
    const before = await localRecord();
    const invalidState = { ...before.character, state: null };
    await page.getByLabel("Import a character JSON file").setInputFiles({
      name: "invalid.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(invalidState)),
    });
    await expect(page.getByText("Supply the character’s resource values.")).toBeVisible();
    expect(await localRecord()).toEqual(before);
    await health.fill("7");
    await heal.click();
    const after = await localRecord();
    expect(after.character).not.toHaveProperty("metadata");
    expect(after.revision).toBe(before.revision + 2);
    expect(after.createdAt).toBe(before.createdAt);
    expect(Date.parse(after.updatedAt)).toBeGreaterThanOrEqual(Date.parse(before.updatedAt));
    await expect(health).toHaveValue("8");
    await expect(rest).toHaveValue("10");
    await page.getByRole("spinbutton", { name: "Net advantage" }).fill("2");
    await athletics.click();
    const result = page.locator(".dice-result");
    // The WebGL roller alone can take seven seconds to settle on a busy host.
    await expect(result).toContainText("Athletics · Advantage", { timeout: 15_000 });
    await expect(result).toContainText(/3d20 rolled: \d+, \d+, \d+/);
    await page.reload();
    await expect(health).toHaveValue("8");
    await expect(rest).toHaveValue("10");
    await page.getByRole("button", { name: "Edit character", exact: true }).click();
    const editor = page.getByRole("dialog", { name: "Edit DC20 character" });
    await chooseOption(editor.getByLabel("Second ancestry", { exact: true }), "Elf");
    await editor.getByRole("button", { name: "Save changes" }).click();
    await expect(editor).toHaveCount(0);
    await expect(page.getByText(/Human \/ Elf/)).toBeVisible();
    await expect(health).toHaveValue("8");

    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByText("Sign in with a legacy access key", { exact: true }).click();
    await page.getByLabel("Account access key").fill(key);
    await page.getByRole("button", { name: "Sign in with key", exact: true }).click();
    await expect(page).toHaveURL(/\/campaign-sheet\?character=/);
    const id = new URL(page.url()).searchParams.get("character");
    if (!id) throw new Error("Missing character ID");
    await expect(page.getByText("Revision 1 · Saved to My characters")).toBeVisible();
    await expect(health).toHaveValue("8");
    await health.fill("7");
    await expect(page.getByText("Revision 2 · Saved to My characters")).toBeVisible();
    const path = origin + "/api/characters/" + id;
    const { character: input } = (await (await page.request.get(path + "/edit")).json()) as {
      character: unknown;
    };
    const character = dc20Document.parse(input);
    expect(character.state.health).toBe(7);
    const invalid = await page.request.post(path + "/edit", {
      data: {
        expectedRevision: 2,
        character: { ...character, build: { ...character.build, tradeConversions: 1 } },
      },
    });
    // The document has the saved shape, and the rules reject its build.
    expect(invalid.status()).toBe(422);
    expect(await invalid.text()).toContain("Trade mastery and conversions exceed");
    const campaign = await page.request.post(origin + "/api/campaigns", {
      data: { name: "D&D table", systemId: "dnd5e" },
    });
    const { id: campaignId } = (await campaign.json()) as { id: string };
    expect(
      (
        await page.request.post(path + "/assign", {
          data: { expectedRevision: 2, campaignId },
        })
      ).status(),
    ).toBe(409);
    await chooseOption(page.getByLabel("Switch character"), "/");
    await chooseOption(page.getByLabel("Switch character"), { label: "Rook · DC20" });
    await expect(health).toHaveValue("7");
  } finally {
    await page.goto("about:blank").catch(() => undefined);
    server.closeAllConnections();
    await new Promise<void>((done) => {
      server.close(() => {
        done();
      });
    });
    db.close();
  }
});

test("pins a DC20 campaign and moves, shares, and protects compatible sheets", async ({
  page,
  browser,
}) => {
  const db = openDatabase(":memory:");
  const server = campaignServer(db, { root: resolve("out"), origin: undefined });
  const member = await browser.newContext();
  try {
    const gmKey = createUser(db, "Morgan");
    const memberKey = createUser(db, "River");
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing server port");
    const origin = "http://127.0.0.1:" + String(address.port);
    const post = async (path: string, data: object) => {
      const response = await page.request.post(origin + path, { data });
      expect(response.ok(), await response.text()).toBe(true);
      return (await response.json()) as { id: string; code: string };
    };
    await post("/api/login", { key: gmKey });
    await post("/api/campaigns", { name: "D&D table", systemId: "dnd5e" });
    await page.goto(origin);
    await openSection(page, "Campaigns");
    await page.getByLabel("Campaign name").fill("Moonwater");
    await chooseOption(page.getByRole("combobox", { name: "Game system", exact: true }), "dc20");
    await page.getByRole("button", { name: "Create campaign", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Moonwater" })).toBeVisible();
    await expect(page.getByText("DC20 Beta 0.10 · Rules package 16")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Initiative tracker" })).toHaveCount(0);
    const pin = db
      .prepare(
        `SELECT r.system_id,r.edition,r.bundle_digest,c.id FROM campaign_rules r
      JOIN campaigns c ON c.id=r.campaign_id WHERE c.name='Moonwater'`,
      )
      .get();
    expect(pin).toMatchObject({
      system_id: "dc20",
      edition: "0.10",
      bundle_digest: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    const id = String(pin?.id);
    const path = "/api/campaigns/" + id;
    await page.getByRole("button", { name: "Create character", exact: true }).click();
    await page.getByRole("button", { name: "DC20 Beta 0.10", exact: true }).click();
    await page.getByLabel("Character name").fill("Rook");
    const builder = page.getByRole("dialog", { name: "Create a DC20 character" });
    await builder.getByRole("button", { name: "Review", exact: true }).click();
    await builder.getByRole("button", { name: "Create character" }).click();
    const choices = page.getByLabel("Campaign for Rook");
    await expect(choices.getByRole("option", { name: "D&D table" })).toHaveCount(0);
    const original = db
      .prepare("SELECT created_at FROM personal_characters WHERE name='Rook'")
      .get();
    expect(original?.created_at).toEqual(expect.any(String));
    await chooseOption(choices, { label: "Moonwater" });
    await page.getByRole("button", { name: "Assign Rook" }).click();
    const row = page.locator(".campaign-character-list li").filter({ hasText: "Rook" });
    await expect(row).toBeVisible();
    const sheet = await post(path + "/invite", {});
    expect(
      (await member.request.post(origin + "/api/login", { data: { key: memberKey } })).ok(),
    ).toBe(true);
    expect(
      (await member.request.post(origin + "/api/join", { data: { code: sheet.code } })).ok(),
    ).toBe(true);

    const [editor] = await Promise.all([
      page.context().waitForEvent("page"),
      row.getByRole("link", { name: "Edit campaign sheet for Rook" }).click(),
    ]);
    await expect(editor).toHaveURL(/campaign=/);
    const characterId = new URL(editor.url()).searchParams.get("character");
    if (!characterId) throw new Error("Missing character ID");
    const sheetPath = path + "/characters/" + characterId;
    const health = editor.getByRole("spinbutton", { name: "Health (11 max)" });
    await expect(health).toHaveValue("11");
    const healing = editor.getByRole("button", { name: "Spend a Rest Point to heal" });
    await expect(healing).toBeDisabled();
    await health.fill("8");
    await expect(editor.getByText("Revision 3 · Saved to campaign")).toBeVisible();
    const downloaded = await member.request.get(origin + sheetPath);
    expect(dc20Document.parse(await downloaded.json()).state.health).toBe(8);
    expect((await member.request.get(origin + sheetPath + "/edit")).status()).toBe(403);
    const sent = editor.waitForRequest((request) => request.url().endsWith("/commands"));
    await healing.click();
    const command = (await sent).postDataJSON() as CampaignCommand;
    expect(command.actionId).toBe("sheet.heal-from-rest");
    await expect(editor.getByText("Revision 4 · Saved to campaign")).toBeVisible();
    await expect(health).toHaveValue("9");
    await expect(editor.getByRole("spinbutton", { name: "Rest points (11 max)" })).toHaveValue(
      "10",
    );
    expect(await post(path + "/commands", command)).toEqual({ revision: 4 });
    const commandPath = origin + path + "/commands";
    expect(
      (
        await page.request.post(commandPath, { data: { ...command, requestId: randomUUID() } })
      ).status(),
    ).toBe(409);
    expect(
      (
        await member.request.post(commandPath, {
          data: { ...command, expectedViewer: undefined, requestId: randomUUID() },
        })
      ).status(),
    ).toBe(403);
    expect(await (await member.request.get(origin + sheetPath)).json()).toMatchObject({
      state: { health: 9, rest: 10 },
    });

    await editor.getByRole("button", { name: "Athletics MIG +3" }).click();
    // The GM's roll is secret: the player does not see it.
    await expect
      .poll(
        async () => {
          const response = await page.request.get(origin + path + "/rolls");
          return (await response.json()) as unknown;
        },
        { timeout: 15_000 },
      )
      .toMatchObject({ rolls: [{ label: "Athletics", character: "Rook", secret: true }] });
    expect(await (await member.request.get(origin + path + "/rolls")).json()).toMatchObject({
      rolls: [],
    });
    expect(
      (
        await page.request.post(origin + path + "/commands", {
          data: { actionId: "cast-bless", requestId: randomUUID() },
        })
      ).status(),
    ).toBe(409);
    expect(await (await page.request.get(origin + path + "/encounter")).json()).toMatchObject({
      teamEncounter: { phase: "idle" },
    });

    const fighter = JSON.parse(
      await readFile(resolve("../../packages/test-fixtures/characters/fighter-1.json"), "utf8"),
    ) as unknown;
    expect(
      (
        await page.request.post(origin + path + "/characters", { data: { character: fighter } })
      ).status(),
    ).toBe(409);
    const personal = await post("/api/characters", { character: fighter });
    expect(
      (
        await page.request.post(origin + "/api/characters/" + personal.id + "/assign", {
          data: { campaignId: id, expectedRevision: 1 },
        })
      ).status(),
    ).toBe(409);

    await openSection(editor, "Inventory");
    await editor.getByRole("button", { name: "Stow Buckler" }).click();
    await expect(editor.getByText("Revision 5 · Saved to campaign")).toBeVisible();
    const savedGear = dc20Document.parse(
      await (await member.request.get(origin + sheetPath)).json(),
    );
    expect(savedGear.state.loadout.held).toEqual(["short-sword"]);
    const copy = {
      ...dc20Document.parse(await (await page.request.get(origin + sheetPath)).json()),
      id: "dc20-copy",
      name: "Bramble",
    };
    const createdCopy = await post(path + "/characters", { character: copy });
    await accountAction(editor, "Campaigns");
    await expect(editor.getByRole("heading", { name: "Moonwater" })).toBeVisible();
    editor.once("dialog", (dialog) => void dialog.accept());
    await editor.getByRole("button", { name: "Unassign Rook" }).click();
    await expect(editor).toHaveURL(/\/campaign-sheet\?character=[^&]+#campaigns$/);
    expect((await page.request.get(origin + sheetPath)).status()).toBe(404);
    const unassigned = await page.request.get(origin + "/api/characters/" + characterId + "/edit");
    expect(await unassigned.json()).toMatchObject({
      revision: 6,
      character: {
        system: "dc20",
        state: { health: 9, rest: 10, loadout: savedGear.state.loadout },
      },
    });
    const moved = db
      .prepare("SELECT created_at,updated_at FROM personal_characters WHERE id=?")
      .get(characterId);
    expect(moved?.created_at).toBe(original?.created_at);
    expect(Date.parse(String(moved?.updated_at))).toBeGreaterThan(
      Date.parse(String(original?.created_at)),
    );
    await editor.close();
    await page.goto("about:blank");

    const copyPath = path + "/characters/" + createdCopy.id;
    db.prepare("UPDATE campaign_rules SET bundle_digest=? WHERE campaign_id=?").run(
      "b".repeat(64),
      id,
    );
    try {
      expect((await page.request.get(origin + copyPath + "/edit")).status()).toBe(503);
      expect((await member.request.get(origin + copyPath)).ok()).toBe(true);
    } finally {
      db.prepare("UPDATE campaign_rules SET bundle_digest=? WHERE campaign_id=?").run(
        String(pin?.bundle_digest),
        id,
      );
    }
  } finally {
    await page.goto("about:blank").catch(() => undefined);
    await member.close();
    server.closeAllConnections();
    await new Promise<void>((done) => {
      server.close(() => {
        done();
      });
    });
    db.close();
  }
});
