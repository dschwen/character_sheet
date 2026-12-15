import { totp } from "../scripts/campaign-factor.mjs";
import { once } from "node:events";
import { resolve } from "node:path";
import { campaignServer, createUser, openDatabase } from "../scripts/campaign-server.mjs";
import { makeAdmin } from "../scripts/campaign-accounts.mjs";
import {
  accountAction,
  chooseOption,
  expect,
  openSection,
  savedCharacter,
  test,
  walkBuilderSteps,
} from "./support";

test("the header library keeps new and browser characters, automatically syncs edits, and manages saved sheets", async ({
  page,
  context,
  browser,
}) => {
  const db = openDatabase(":memory:");
  const server = campaignServer(db, { root: resolve("out"), origin: undefined });
  try {
    const key = createUser(db, "River");
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Server did not start.");
    const origin = "http://127.0.0.1:" + String(address.port);

    async function build(name: string) {
      await page.getByRole("button", { name: "New character", exact: true }).click();
      await page.getByRole("button", { name: "D&D 5e (2024)", exact: true }).click();
      const builder = page.getByRole("dialog", { name: /Create/ });
      await builder.getByLabel("Character name").fill(name);
      await walkBuilderSteps(builder);
    }
    const switcher = page.getByLabel("Switch character");

    await page.goto(origin);
    await expect(page.getByText("Browser storage", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("dnd-character-manager.document.v1")))
      .toBeTruthy();
    const legacy = { ...(await savedCharacter(page)), id: "legacy-browser-sheet", name: "Ash" };
    await page.evaluate((document) => {
      localStorage.setItem("dnd-character-manager.document.v1", JSON.stringify(document));
    }, legacy);
    await page.reload();
    await expect(switcher.locator("option:checked")).toHaveText("Ash · Browser");
    await build("Juniper");
    await expect(switcher.locator("option:checked")).toHaveText("Juniper · Browser");
    await build("Cedar");
    await chooseOption(switcher, { label: "Juniper · Browser" });
    await page.reload();
    await expect(switcher.locator("option:checked")).toHaveText("Juniper · Browser");
    await expect(switcher.getByRole("option", { name: "Cedar · Browser" })).toHaveCount(1);

    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByText("Sign in with a legacy access key", { exact: true }).click();
    await page.getByLabel("Account access key").fill(key);
    await page.getByRole("button", { name: "Sign in with key", exact: true }).click();
    await expect(page).toHaveURL(/\/campaign-sheet\?character=/);
    await expect(page.getByText("Server storage", { exact: true })).toBeVisible();
    await accountAction(page, "Settings");
    await expect(page.getByRole("heading", { name: "Character settings" })).toBeVisible();
    await expect(switcher.locator("option:checked")).toHaveText("Juniper");
    await expect(switcher.getByRole("option", { name: "Cedar", exact: true })).toHaveCount(1);
    await expect(switcher.getByRole("option", { name: "Ash", exact: true })).toHaveCount(1);

    await build("Alder");
    await expect(switcher.locator("option:checked")).toHaveText("Alder");
    const alder = new URL(page.url()).searchParams.get("character");
    if (!alder) throw new Error("Missing server character ID");
    const alderPath = origin + `/api/characters/${alder}/edit`;
    const bookmark = await browser.newPage();
    try {
      await bookmark.goto(page.url());
      await bookmark.getByRole("button", { name: "Sign in", exact: true }).click();
      await bookmark.getByText("Sign in with a legacy access key", { exact: true }).click();
      await bookmark.getByLabel("Account access key").fill(key);
      await bookmark.getByRole("button", { name: "Sign in with key", exact: true }).click();
      await expect(bookmark.getByRole("heading", { name: "Alder", level: 1 })).toBeVisible();
    } finally {
      await bookmark.close();
    }
    await openSection(page, "Play");
    await context.setOffline(true);
    await page.getByRole("button", { name: "Blinded", exact: true }).click();
    await expect(page.getByText(/Waiting to sync/)).toBeVisible();
    expect(await (await page.request.get(alderPath)).json()).toMatchObject({
      revision: 1,
      character: { state: { conditionIds: [] } },
    });
    await page.goto("about:blank");
    await context.setOffline(false);
    await page.goto(origin);
    await chooseOption(switcher, { label: "Juniper" });
    await expect(switcher.locator("option:checked")).toHaveText("Juniper");
    await expect
      .poll(async () => (await (await page.request.get(alderPath)).json()) as unknown)
      .toMatchObject({
        revision: 2,
        character: { state: { conditionIds: ["srd521.condition.blinded"] } },
      });
    await chooseOption(switcher, { label: "Alder" });
    await expect(switcher.locator("option:checked")).toHaveText("Alder");
    page.once("dialog", (dialog) => void dialog.accept("Sorrel"));
    await page.getByRole("button", { name: "Rename character", exact: true }).click();
    await expect(page.getByText("Revision 3 · Saved to My characters")).toBeVisible();
    await page.reload();
    await expect(switcher.locator("option:checked")).toHaveText("Sorrel");

    await accountAction(page, "Campaigns");
    await page.getByLabel("Campaign name").fill("Moonwater");
    await chooseOption(page.getByRole("combobox", { name: "Game system", exact: true }), "dnd5e");
    await page.getByRole("button", { name: "Create campaign", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Moonwater" })).toBeVisible();
    await openSection(page, "Play");
    await page.getByRole("button", { name: "Charmed", exact: true }).click();
    await openSection(page, "Campaigns");
    await chooseOption(page.getByLabel("Campaign for Sorrel"), { label: "Moonwater" });
    await page.getByRole("button", { name: "Assign Sorrel", exact: true }).click();
    await expect(page).toHaveURL(/campaign=.+#campaigns$/);
    const moved = new URL(page.url());
    expect(moved.searchParams.get("character")).toBe(alder);
    const campaignId = moved.searchParams.get("campaign");
    if (!campaignId) throw new Error("Missing campaign ID");
    await expect(switcher.locator("option:checked")).toHaveText("Sorrel · Moonwater");
    await expect(page.getByRole("heading", { name: "Moonwater" })).toBeVisible();
    const attached: unknown = await (
      await page.request.get(origin + `/api/campaigns/${campaignId}/characters/${alder}/edit`)
    ).json();
    expect(attached).toMatchObject({
      revision: 5,
      character: {
        state: { conditionIds: ["srd521.condition.blinded", "srd521.condition.charmed"] },
      },
    });
    expect((await page.request.get(alderPath)).status()).toBe(404);

    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "Unassign Sorrel", exact: true }).click();
    await expect(page).toHaveURL(`${origin}/campaign-sheet?character=${alder}#campaigns`);
    await expect(switcher.locator("option:checked")).toHaveText("Sorrel");
    await expect(page.getByText("Revision 6 · Saved to My characters")).toBeVisible();

    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "Delete character", exact: true }).click();
    await expect(switcher.getByRole("option", { name: "Juniper", exact: true })).toHaveCount(1);
    await expect(switcher.getByRole("option", { name: "Sorrel", exact: true })).toHaveCount(0);
    expect((await page.request.get(alderPath)).status()).toBe(404);
    const result: unknown = await (await page.request.get(origin + "/api/characters")).json();
    expect(result).toMatchObject({
      characters: [{ name: "Ash" }, { name: "Cedar" }, { name: "Juniper" }],
    });
  } finally {
    await context.setOffline(false);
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

test("invite-only accounts manage private and campaign characters, reset passwords and revoke deleted users", async ({
  page,
  browser,
}) => {
  const db = openDatabase(":memory:");
  const server = campaignServer(db, { root: resolve("out"), origin: undefined });
  const playerContext = await browser.newContext();
  const oldSession = await browser.newContext();
  try {
    const key = createUser(db, "Morgan");
    makeAdmin(db, "Morgan");
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Server did not start.");
    const origin = "http://127.0.0.1:" + String(address.port);
    expect((await page.request.post(origin + "/api/login", { data: { key } })).ok()).toBe(true);
    const player = await playerContext.newPage();
    const playerPassword = "river-original-password";
    expect(
      (
        await player.request.post(origin + "/api/register", {
          data: { username: "River", password: playerPassword, code: "a".repeat(43) },
        })
      ).status(),
    ).toBe(400);
    await page.goto(origin);
    await accountAction(page, "Admin");
    await expect(page.getByRole("heading", { name: "Account administration" })).toBeVisible();
    await page.getByRole("button", { name: "Invite a new user" }).click();
    const invite = await page.getByLabel(/Registration link/).inputValue();
    await player.goto(invite);
    await player.getByLabel("Username").fill("River");
    await player.getByLabel("New password").fill(playerPassword);
    await player.getByRole("button", { name: "Create account", exact: true }).click();
    const playerAccount = player.getByRole("button", { name: "Account menu for River" });
    await expect(playerAccount).toBeVisible();
    await playerAccount.click();
    const playerMenu = player.getByRole("navigation", { name: "Account menu" });
    await expect(playerMenu.getByRole("button", { name: "Admin", exact: true })).toHaveCount(0);
    await playerMenu.getByRole("button", { name: "Campaigns", exact: true }).click();
    expect((await player.request.get(origin + "/api/admin/accounts")).status()).toBe(403);
    expect(
      (
        await oldSession.request.post(origin + "/api/login", {
          data: { username: "river", password: playerPassword },
        })
      ).ok(),
    ).toBe(true);
    const codes = new URLSearchParams(new URL(invite).hash.slice(1));
    expect(
      (
        await oldSession.request.post(origin + "/api/register", {
          data: {
            username: "Outsider",
            password: playerPassword,
            code: codes.get("register"),
          },
        })
      ).status(),
    ).toBe(400);

    await player.getByRole("button", { name: "Create character", exact: true }).click();
    await player.getByRole("button", { name: "D&D 5e (2024)", exact: true }).click();
    const builder = player.getByRole("dialog", { name: /Create/ });
    await builder.getByLabel("Character name").fill("Asha");
    await walkBuilderSteps(builder);
    const library = player.locator(".character-library");
    const openCharacter = library.getByRole("link", { name: /^Open / });
    await expect(openCharacter).toHaveCount(1);
    player.once("dialog", (dialog) => void dialog.accept("Mara"));
    await library.getByRole("button", { name: /^Rename / }).click();
    const mara = library.getByRole("link", { name: "Open Mara" });
    await expect(mara).toBeVisible();
    const personalUrl = await mara.getAttribute("href");
    const id = new URL(personalUrl ?? "", origin).searchParams.get("character");
    if (!id) throw new Error("Missing character ID");
    expect((await page.request.get(origin + `/api/characters/${id}/edit`)).status()).toBe(404);
    const [sheet] = await Promise.all([playerContext.waitForEvent("page"), mara.click()]);
    await expect(sheet.getByText("Revision 2 · Saved to My characters")).toBeVisible();
    await openSection(sheet, "Play");
    await sheet.getByRole("button", { name: "Blinded", exact: true }).click();
    await expect(sheet.getByText("Revision 3 · Saved to My characters")).toBeVisible();
    await sheet.close();
    await library.getByRole("button", { name: "Refresh characters" }).click();

    const hidden = await page.request.post(origin + "/api/campaigns", {
      data: { name: "Elsewhere", systemId: "dnd5e" },
    });
    const { id: hiddenId } = (await hidden.json()) as { id: string };
    expect(
      (
        await player.request.post(origin + `/api/characters/${id}/assign`, {
          data: { expectedRevision: 3, campaignId: hiddenId },
        })
      ).status(),
    ).toBe(404);
    await player.getByLabel("Campaign name").fill("Moonwater");
    await chooseOption(player.getByRole("combobox", { name: "Game system", exact: true }), "dnd5e");
    await player.getByRole("button", { name: "Create campaign", exact: true }).click();
    await chooseOption(library.getByRole("combobox", { name: "Campaign for Mara" }), {
      label: "Moonwater",
    });
    await library.getByRole("button", { name: "Assign Mara" }).click();
    await expect(library.getByText("Assigned Mara to the campaign.")).toBeVisible();
    await expect(player.getByRole("link", { name: "Edit campaign sheet" })).toBeVisible();
    expect((await player.request.get(origin + `/api/characters/${id}/edit`)).status()).toBe(404);
    player.once("dialog", (dialog) => void dialog.accept());
    await library.getByRole("button", { name: "Unassign Mara", exact: true }).click();
    await expect(library.getByText("Mara moved to My characters.")).toBeVisible();
    await expect(player.getByRole("link", { name: "Edit campaign sheet" })).toHaveCount(0);
    await chooseOption(library.getByRole("combobox", { name: "Campaign for Mara" }), {
      label: "Moonwater",
    });
    await library.getByRole("button", { name: "Assign Mara" }).click();
    await expect(player.getByRole("link", { name: "Edit campaign sheet" })).toBeVisible();
    await library.getByRole("button", { name: "Save open character", exact: true }).click();
    await chooseOption(library.getByRole("combobox", { name: "Campaign for Kara" }), {
      label: "Moonwater",
    });
    await library.getByRole("button", { name: "Assign Kara", exact: true }).click();
    const deleteKara = player.getByRole("button", {
      name: "Delete campaign character Kara",
      exact: true,
    });
    player.once("dialog", (dialog) => void dialog.accept());
    await deleteKara.click();
    await expect(deleteKara).toHaveCount(0);
    await expect(library.getByRole("link", { name: "Open Kara", exact: true })).toHaveCount(0);
    const blocked = await page.request.post(
      origin +
        "/api/admin/accounts/" +
        String(db.prepare("SELECT id FROM users WHERE name='River'").get()?.id) +
        "/delete",
      { data: { confirm: "River" } },
    );
    expect(blocked.status()).toBe(409);
    player.once("dialog", (dialog) => void dialog.accept());
    await player.getByRole("button", { name: "Delete campaign", exact: true }).click();
    await expect(player.getByText("Deleted campaign Moonwater.")).toBeVisible();
    await expect(library.getByRole("link", { name: "Open Mara" })).toHaveAttribute(
      "href",
      `/campaign-sheet?character=${id}`,
    );
    expect(
      await (await player.request.get(origin + `/api/characters/${id}/edit`)).json(),
    ).toMatchObject({
      character: { state: { conditionIds: ["srd521.condition.blinded"] } },
    });
    player.once("dialog", (dialog) => void dialog.accept());
    await library.getByRole("button", { name: "Delete Mara" }).click();
    await expect(library.getByRole("link", { name: "Open Mara" })).toHaveCount(0);

    await page.getByRole("button", { name: "Refresh accounts", exact: true }).click();
    await page.getByRole("button", { name: "Reset password for River" }).click();
    const reset = await page.getByLabel(/Password reset link for River/).inputValue();
    await player.goto(reset);
    await player.getByLabel("New password").fill("river-replacement-password");
    await player.getByRole("button", { name: "Reset password", exact: true }).click();
    await expect(player.getByRole("button", { name: "Reset password", exact: true })).toHaveCount(
      0,
    );
    await expect(playerAccount).toBeVisible();
    const resetCode = new URLSearchParams(new URL(reset).hash.slice(1)).get("reset");
    expect(
      (
        await oldSession.request.post(origin + "/api/reset-password", {
          data: { code: resetCode, password: playerPassword },
        })
      ).status(),
    ).toBe(400);
    expect((await oldSession.request.get(origin + "/api/campaigns")).status()).toBe(401);
    expect(
      (
        await oldSession.request.post(origin + "/api/login", {
          data: { username: "River", password: playerPassword },
        })
      ).status(),
    ).toBe(401);
    await accountAction(player, "Sign out");
    await player.getByRole("button", { name: "Sign in", exact: true }).click();
    const login = player.getByRole("dialog", { name: "Sign in" });
    await login.getByLabel("Username").fill("River");
    await login.getByLabel("Password", { exact: true }).fill("river-replacement-password");
    await login.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(playerAccount).toBeVisible();
    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByRole("button", { name: "Delete account River" }).click();
    await expect(page.getByText("Deleted account River.")).toBeVisible();
    expect((await player.request.get(origin + "/api/campaigns")).status()).toBe(401);
    expect(
      (
        await oldSession.request.post(origin + "/api/login", {
          data: { username: "River", password: "river-replacement-password" },
        })
      ).status(),
    ).toBe(401);
  } finally {
    await page.goto("about:blank").catch(() => undefined);
    await playerContext.close();
    await oldSession.close();
    server.closeAllConnections();
    await new Promise<void>((done) => {
      server.close(() => {
        done();
      });
    });
    db.close();
  }
});

test("account security enables an authenticator and signs out another session", async ({
  page,
  browser,
}) => {
  const db = openDatabase(":memory:");
  const server = campaignServer(db, { root: resolve("out"), origin: undefined });
  const other = await browser.newContext();
  try {
    const key = createUser(db, "Sky");
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing server port");
    const origin = "http://127.0.0.1:" + String(address.port);
    for (const client of [page, other])
      expect((await client.request.post(origin + "/api/login", { data: { key } })).ok()).toBe(true);
    await page.goto(origin);
    await accountAction(page, "Account security");
    const dialog = page.getByRole("dialog", { name: "Account security" });
    await dialog.getByRole("button", { name: "Revoke", exact: true }).click();
    await expect(dialog.getByText("Account security updated.")).toBeVisible();
    expect((await other.request.get(origin + "/api/characters")).status()).toBe(401);
    await dialog.getByLabel("Current access key").fill(key);
    await dialog.getByRole("button", { name: "Start setup" }).click();
    await expect(dialog.locator("code")).toHaveText(/^[A-Z2-7]{32}$/);
    const secret = db.prepare("SELECT secret FROM authenticators").get()?.secret;
    if (!(secret instanceof Uint8Array)) throw new Error("Missing setup key");
    await dialog
      .getByLabel("Authenticator code")
      .fill(totp(secret, Math.floor(Date.now() / 30000)));
    await dialog.getByRole("button", { name: "Enable authenticator" }).click();
    await expect(dialog.getByRole("button", { name: "Disable authenticator" })).toBeVisible();
    expect((await other.request.post(origin + "/api/login", { data: { key } })).status()).toBe(401);
  } finally {
    await other.close();
    await page.goto("about:blank");
    server.closeAllConnections();
    server.close();
    db.close();
  }
});
