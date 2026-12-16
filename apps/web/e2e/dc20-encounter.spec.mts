import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { resolve } from "node:path";
import type { APIRequestContext } from "@playwright/test";
import { campaignServer, createUser, openDatabase } from "../scripts/campaign-server.mjs";
import type { CampaignCommand } from "../src/lib/campaign-command";
import { chooseOption, expect, openSection, test } from "./support";
import { characterDocumentShape } from "../../../packages/system-workflows/character-document.mjs";
import { defaultBuild, makeDc20Character } from "../src/test/dc20-rules.mjs";

// A saved DC20 character.
const dc20Document = characterDocumentShape({
  systemId: "dc20",
  edition: "0.10",
  schemaVersion: "0.1.0",
});

test("runs DC20 initiative, one-use benefits and alternating turns across three accounts", async ({
  page,
  browser,
}) => {
  const db = openDatabase(":memory:");
  const server = campaignServer(db, { root: resolve("out"), origin: undefined });
  const first = await browser.newContext();
  const second = await browser.newContext();
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing server address");
    const origin = "http://127.0.0.1:" + String(address.port);
    async function post(request: APIRequestContext, path: string, data: object) {
      const response = await request.post(origin + path, { data });
      expect(response.ok(), await response.text()).toBe(true);
      return (await response.json()) as { id: string; code: string };
    }
    await post(page.request, "/api/login", { key: createUser(db, "Morgan") });
    const { id: campaign } = await post(page.request, "/api/campaigns", {
      name: "Moonwater",
      systemId: "dc20",
    });
    const base = "/api/campaigns/" + campaign;
    const tracker = page
      .locator(".campaign-encounter")
      .filter({ has: page.getByRole("heading", { name: "DC20 encounter" }) });
    const players = await Promise.all(
      [
        { context: first, name: "Rook", action: 1 },
        { context: second, name: "Bramble", action: 2 },
      ].map(async ({ context, name, action }) => {
        await post(context.request, "/api/login", { key: createUser(db, name) });
        const { code } = await post(page.request, base + "/invite", {});
        await post(context.request, "/api/join", { code });
        const character = makeDc20Character(name, defaultBuild);
        character.state.action = action;
        const { id } = await post(context.request, base + "/characters", { character });
        const sheet = await context.newPage();
        const eventStreams: string[] = [];
        sheet.on("request", (request) => {
          if (request.resourceType() === "eventsource")
            eventStreams.push(new URL(request.url()).pathname);
        });
        await sheet.goto(`${origin}/campaign-sheet?campaign=${campaign}&character=${id}`);
        await expect(sheet.getByRole("spinbutton", { name: "Action points (4 max)" })).toHaveValue(
          String(action),
        );
        return {
          id,
          sheet,
          eventStreams,
          actionPoints: sheet.getByRole("spinbutton", { name: "Action points (4 max)" }),
        };
      }),
    );
    const [rook, bramble] = players;
    if (!rook || !bramble) throw new Error("Missing encounter participants");
    await page.goto(origin);
    await openSection(page, "Campaigns");
    await page.getByRole("button", { name: "Moonwater", exact: true }).click();
    await expect(tracker.getByRole("spinbutton", { name: "Encounter DC" })).toHaveValue("13");
    await tracker.getByRole("button", { name: "Start combat" }).click();
    await expect(tracker.getByText("Encounter DC 13 · Rolling initiative")).toBeVisible();
    await expect(tracker.getByRole("button", { name: "Begin turns" })).toBeDisabled();
    for (const { sheet } of players) {
      await expect(
        sheet.locator(".campaign-combat-announcement").getByText("In combat"),
      ).toBeVisible();
    }

    await Promise.all(
      players.map(({ sheet }) =>
        sheet.getByRole("button", { name: "Roll initiative", exact: true }).click(),
      ),
    );
    const party = tracker.getByRole("list", { name: "Party initiative" });
    await expect(party.getByText(/Waiting for initiative/)).toHaveCount(0);
    await expect
      .poll(async () => {
        const rolls = (await (await page.request.get(origin + base + "/rolls")).json()) as {
          rolls: unknown[];
        };
        return rolls.rolls.length;
      })
      .toBe(2);
    expect(
      (
        await first.request.post(origin + base + "/commands", {
          data: {
            actionId: "team.control",
            requestId: randomUUID(),
            encounterRevision: 0,
            inputs: { operation: "end" },
          },
        })
      ).status(),
    ).toBe(403);

    for (const [name, value] of [
      ["Rook", "13"],
      ["Bramble", "12"],
    ] as const) {
      const row = party.getByRole("listitem").filter({ hasText: name });
      await row.getByRole("spinbutton", { name: "Initiative for " + name }).fill(value);
      await chooseOption(
        row.getByRole("combobox", { name: "Natural result for " + name }),
        name === "Rook" ? "success" : "failure",
      );
      await row.getByRole("button", { name: "Set initiative" }).click();
      await expect(
        row.getByText(`${name} · ${value} (${name === "Rook" ? "success" : "failure"})`),
      ).toBeVisible();
    }
    await tracker.getByRole("button", { name: "Begin turns" }).click();
    await expect(tracker.getByText("PC team won initiative.")).toBeVisible();
    await expect(tracker.getByText("Encounter DC 13 · Round 1 · PC turn")).toBeVisible();
    await expect(rook.actionPoints).toHaveValue("4");
    await expect(bramble.actionPoints).toHaveValue("4");

    const duplicate = await first.newPage();
    const duplicateStreams: string[] = [];
    duplicate.on("request", (request) => {
      if (request.resourceType() === "eventsource")
        duplicateStreams.push(new URL(request.url()).pathname);
    });
    await duplicate.goto(rook.sheet.url());
    await expect(duplicate.locator(".campaign-dice summary")).toContainText("Campaign dice");
    await expect(duplicate.getByRole("list", { name: "Turn order" })).toBeVisible();
    await expect.poll(() => duplicateStreams).toEqual(["/api/live-events"]);
    expect(rook.eventStreams).toEqual(["/api/live-events"]);

    const received: string[] = [];
    await rook.sheet.route(origin + base + "/commands", async (route) => {
      const command = route.request().postDataJSON() as CampaignCommand;
      if (command.actionId !== "team.roll-with-benefits") {
        await route.continue();
        return;
      }
      received.push(command.requestId);
      if (received.length > 2) {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      expect(response.ok(), await response.text()).toBe(true);
      await route.fulfill({ contentType: "text/plain", body: "Confirmation unavailable" });
    });

    const inspiration = rook.sheet.getByRole("checkbox", { name: "Use Inspiration Die (d6)" });
    const firstRound = rook.sheet.getByRole("checkbox", { name: "Use First-round advantage" });
    await inspiration.check();
    await firstRound.check();
    await rook.sheet.getByRole("spinbutton", { name: "Net advantage", exact: true }).fill("-1");
    const boostedRequest = rook.sheet.waitForRequest((request) =>
      request.url().endsWith("/commands"),
    );
    await rook.sheet.getByRole("button", { name: "Athletics MIG +3", exact: true }).click();
    const boosted = (await boostedRequest).postDataJSON() as CampaignCommand;
    expect(boosted.actionId).toBe("team.roll-with-benefits");
    const retry = rook.sheet.getByRole("button", { name: "Retry roll confirmation" });
    await expect(retry).toBeVisible();
    await expect(duplicate.locator(".campaign-dice summary")).toContainText("Athletics");
    await retry.click();
    await expect(retry).toHaveCount(0);
    expect(received).toEqual([boosted.requestId, boosted.requestId, boosted.requestId]);
    await duplicate.close();
    const result = rook.sheet.locator(".dice-result");
    await expect(result.getByText("Athletics", { exact: true })).toBeVisible();
    await expect(result).toContainText("bonus d6:");
    await result.getByRole("button", { name: "Dismiss dice result", exact: true }).click();
    await expect(inspiration).toHaveCount(0);
    await expect(firstRound).toHaveCount(0);
    expect(await post(first.request, base + "/commands", boosted)).toMatchObject({
      roll: { expression: "1d20+3+d6" },
    });
    expect(
      (
        await first.request.post(origin + base + "/commands", {
          data: { ...boosted, requestId: randomUUID() },
        })
      ).status(),
    ).toBe(409);
    await expect
      .poll(async () => {
        const rolls = (await (await page.request.get(origin + base + "/rolls")).json()) as {
          rolls: unknown[];
        };
        return rolls.rolls.length;
      })
      .toBe(3);

    const incoming = bramble.sheet.getByRole("list", { name: "Incoming attack advantages" });
    await expect(incoming).toContainText("Bramble · Advantage on the first incoming attack");
    await tracker.getByRole("button", { name: "Mark first attack on Bramble resolved" }).click();
    await expect(incoming).toHaveCount(0);

    const order = tracker.getByRole("list", { name: "Turn order" });
    const choose = tracker.getByRole("group", { name: "Choose who takes this turn" });
    await choose.getByRole("checkbox", { name: "Bramble" }).check();
    await choose.getByRole("button", { name: "Assign turn" }).click();
    await expect(order.getByRole("listitem").first()).toContainText("PC turn 1 · Bramble");
    const enemy = order.getByRole("listitem").filter({ hasText: "Enemy turn 1" });
    await enemy.getByRole("textbox", { name: "Group for Enemy turn 1" }).fill("Goblin scouts");
    await enemy.getByRole("button", { name: "Assign group" }).click();
    await expect(enemy).toContainText("Goblin scouts");
    await bramble.actionPoints.fill("1");
    await rook.actionPoints.fill("2");
    for (const { sheet } of players)
      await expect(sheet.getByText("Revision 3 · Saved to campaign")).toBeVisible();
    await tracker.getByRole("button", { name: "Next turn" }).click();
    await expect(bramble.actionPoints).toHaveValue("4");
    await expect(rook.actionPoints).toHaveValue("2");
    await expect(tracker.getByText("Encounter DC 13 · Round 1 · Enemy turn")).toBeVisible();

    await first.setOffline(true);
    await tracker.getByRole("button", { name: "Next turn" }).click();
    await choose.getByRole("checkbox", { name: "Rook" }).check();
    await choose.getByRole("button", { name: "Assign turn" }).click();
    await expect(order.getByRole("listitem").nth(2)).toContainText("Rook");
    await tracker.getByRole("button", { name: "Next turn" }).click();
    await expect(order.getByRole("listitem").nth(3)).toHaveAttribute("aria-current", "step");
    const request = page.waitForRequest((request) => request.url().endsWith("/commands"));
    await tracker.getByRole("button", { name: "Next turn" }).click();
    const advance = (await request).postDataJSON() as CampaignCommand;
    await expect(tracker.getByText("Encounter DC 13 · Round 2 · PC turn")).toBeVisible();
    await post(page.request, base + "/commands", advance);
    await expect(order.getByRole("listitem").first()).toHaveAttribute("aria-current", "step");
    await first.setOffline(false);
    await expect(
      rook.sheet.locator(".campaign-combat-announcement").getByText("Round 2 · PC turn"),
    ).toBeVisible();
    await expect(rook.actionPoints).toHaveValue("4");
    await tracker.getByRole("button", { name: "End combat" }).click();
    await expect(rook.sheet.locator(".campaign-combat-announcement")).toHaveCount(0);

    await test.step("delays a solo turn and then leaves a shared turn without recovering early", async () => {
      const readEncounter = async () =>
        (await (await page.request.get(origin + base + "/encounter")).json()) as {
          revision: number;
          teamEncounter: { id: string };
        };
      const actionPoints = async (id: string) =>
        dc20Document.parse(
          await (await page.request.get(origin + base + "/characters/" + id)).json(),
        ).state.action;
      const nextTurn = tracker.getByRole("button", { name: "Next turn" });

      await tracker.getByRole("button", { name: "Start combat" }).click();
      for (const [actor, total] of [
        [rook, 17],
        [bramble, 15],
      ] as const) {
        await post(page.request, base + "/commands", {
          actionId: "team.set-initiative",
          requestId: randomUUID(),
          encounterRevision: (await readEncounter()).revision,
          actor: { id: actor.id },
          inputs: { total },
        });
      }
      await tracker.getByRole("button", { name: "Begin turns" }).click();
      await choose.getByRole("checkbox", { name: "Rook" }).check();
      await choose.getByRole("button", { name: "Assign turn" }).click();
      const captain = order.getByRole("listitem").filter({ hasText: "Enemy turn 2" });
      await captain.getByRole("textbox", { name: "Group for Enemy turn 2" }).fill("Goblin captain");
      await captain.getByRole("button", { name: "Assign group" }).click();
      await expect(captain).toContainText("Goblin captain");
      await order
        .getByRole("listitem")
        .filter({ hasText: "Enemy turn 1" })
        .getByRole("textbox", { name: "Group for Enemy turn 1" })
        .fill("Goblin scouts");
      await order
        .getByRole("listitem")
        .filter({ hasText: "Enemy turn 1" })
        .getByRole("button", { name: "Assign group" })
        .click();
      await rook.actionPoints.fill("1");
      await expect.poll(() => actionPoints(rook.id)).toBe(1);
      const firstDelay = rook.sheet.waitForRequest((request) =>
        request.url().endsWith("/commands"),
      );
      await chooseOption(rook.sheet.getByRole("combobox", { name: "Delay destination for Rook" }), {
        label: "PC turn 2",
      });
      await rook.sheet.getByRole("button", { name: "Delay turn for Rook" }).click();
      const delay = (await firstDelay).postDataJSON() as CampaignCommand;
      await expect(order.getByRole("listitem").nth(1)).toHaveAttribute("aria-current", "step");
      await post(first.request, base + "/commands", delay);
      await expect(order.getByRole("listitem").nth(1)).toHaveAttribute("aria-current", "step");
      await expect(rook.actionPoints).toHaveValue("1");
      await nextTurn.click();
      await expect(order.getByRole("listitem").nth(2)).toContainText("PC turn 2 · Rook");
      await expect(nextTurn).toBeDisabled();
      await choose.getByRole("checkbox", { name: "Bramble" }).check();
      await choose.getByRole("button", { name: "Assign turn" }).click();
      await expect(order.getByRole("listitem").nth(2)).toContainText(
        /PC turn 2.*(?:Rook, Bramble|Bramble, Rook)/,
      );
      await nextTurn.click();
      await expect(rook.actionPoints).toHaveValue("4");
      await nextTurn.click();
      await expect(tracker.getByText("Encounter DC 13 · Round 2 · Enemy turn")).toBeVisible();
      await nextTurn.click();
      await expect(order.getByRole("listitem").nth(2)).toHaveAttribute("aria-current", "step");

      await rook.actionPoints.fill("1");
      await bramble.actionPoints.fill("2");
      await expect.poll(() => actionPoints(rook.id)).toBe(1);
      await expect.poll(() => actionPoints(bramble.id)).toBe(2);
      const current = await readEncounter();
      const unconfirmed = {
        actionId: "team.delay-turn",
        requestId: randomUUID(),
        actor: { id: rook.id },
        encounterRevision: current.revision,
        inputs: { encounterId: current.teamEncounter.id, slot: 3, destination: "after-opposition" },
      };
      expect(
        (await first.request.post(origin + base + "/commands", { data: unconfirmed })).status(),
      ).toBe(422);
      expect(
        (
          await first.request.post(origin + base + "/commands", {
            data: { ...unconfirmed, actor: { id: bramble.id } },
          })
        ).status(),
      ).toBe(403);
      await chooseOption(rook.sheet.getByRole("combobox", { name: "Delay destination for Rook" }), {
        label: "After Enemy turn 2 · Goblin captain",
      });
      await rook.sheet
        .getByRole("checkbox", { name: "I can see an enemy taking that turn." })
        .check();
      await rook.sheet.getByRole("button", { name: "Delay turn for Rook" }).click();
      await expect(order.getByRole("listitem").nth(2)).toContainText("PC turn 2 · Bramble");
      await expect(order.getByRole("listitem").nth(2)).toHaveAttribute("aria-current", "step");
      await expect(order.getByRole("listitem").nth(4)).toContainText("PC turn 3 · Rook");
      await first.setOffline(true);
      await nextTurn.click();
      await expect(bramble.actionPoints).toHaveValue("4");
      await expect.poll(() => actionPoints(rook.id)).toBe(1);
      await nextTurn.click();
      await first.setOffline(false);
      const rookOrder = rook.sheet.getByRole("list", { name: "Turn order" });
      await expect(rookOrder.getByRole("listitem").nth(4)).toHaveAttribute("aria-current", "step");
      await expect(rook.actionPoints).toHaveValue("1");
      await nextTurn.click();
      await expect(rook.actionPoints).toHaveValue("4");
      await expect(tracker.getByText("Encounter DC 13 · Round 3 · Enemy turn")).toBeVisible();
      await expect(order.getByRole("listitem").nth(4)).toContainText("PC turn 3 · Rook");
    });
  } finally {
    await page.goto("about:blank").catch(() => undefined);
    await Promise.all([first.close(), second.close()]);
    server.closeAllConnections();
    await new Promise<void>((done) => {
      server.close(() => {
        done();
      });
    });
    db.close();
  }
});
