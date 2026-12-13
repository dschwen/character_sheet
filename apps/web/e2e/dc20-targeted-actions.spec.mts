import { once } from "node:events";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { APIRequestContext } from "@playwright/test";
import { campaignServer, createUser, openDatabase } from "../scripts/campaign-server.mjs";
import { campaignRuleVersions, loadCampaignSystems } from "../scripts/campaign-rules.mjs";
import { installedSystem } from "../src/lib/system-packages.mjs";
import type { CampaignCommand } from "../src/lib/campaign-command";
import { expect, openSection, test } from "./support";

// Characters saved with the first package stay valid in later ones.
const legacy = installedSystem("dc20").rules("1");
const ordered = installedSystem("dc20").rules("9");

test("Heal and Mass Heal use the shared target dialog and refresh recipients' sheets", async ({
  page,
  browser,
}) => {
  const db = openDatabase(":memory:");
  const server = campaignServer(db, { root: resolve("out"), origin: undefined });
  const recipient = await browser.newContext();
  const ally = await browser.newContext();
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test server port");
    const origin = `http://127.0.0.1:${String(address.port)}`;
    const post = async (request: APIRequestContext, path: string, data: object) =>
      request.post(origin + path, { data });
    const send = async <T,>(request: APIRequestContext, path: string, data: object) => {
      const response = await post(request, path, data);
      expect(response.ok(), await response.text()).toBe(true);
      return (await response.json()) as T;
    };
    const draftPage = await browser.newPage();
    const caster = await (async () => {
      try {
        await draftPage.goto(origin);
        await draftPage.getByRole("button", { name: "New character" }).click();
        await draftPage.getByRole("button", { name: "DC20 Beta 0.10", exact: true }).click();
        const builder = draftPage.getByRole("dialog", { name: "Create a DC20 character" });
        await builder.getByLabel("Character name").fill("Aster");
        await builder.getByLabel("Class", { exact: true }).selectOption("Cleric");
        await builder.getByRole("button", { name: "Cleric Order", exact: true }).click();
        await builder.getByLabel("Divine Damage type", { exact: true }).selectOption("Radiant");
        await builder.getByLabel("Domain 1", { exact: true }).selectOption("magic");
        await builder.getByLabel("Spell tag 1", { exact: true }).selectOption("Healing");
        await builder
          .getByLabel("Granted spell 1", { exact: true })
          .selectOption("dc20.spell.heal");
        await builder.getByLabel("Domain 2", { exact: true }).selectOption("peace");
        await builder.getByLabel("Granted defense maneuver", { exact: true }).selectOption("parry");
        await builder.getByRole("button", { name: "Spells", exact: true }).click();
        for (const spell of ["Cleanse", "Mass Heal", "Bless", "Light"]) {
          await builder.getByRole("checkbox", { name: spell, exact: true }).check();
        }
        await builder.getByRole("button", { name: "Equipment & Notes", exact: true }).click();
        await builder.getByLabel("Arsenal item 3", { exact: true }).selectOption("tower-shield");
        await builder.getByLabel("Armor", { exact: true }).selectOption("deflecting-heavy");
        await builder.getByLabel("Off hand", { exact: true }).selectOption("third");
        await builder.getByRole("button", { name: "Review", exact: true }).click();
        await expect(
          builder.getByText("Bless, Cleanse, Light, Mass Heal", { exact: true }),
        ).toBeVisible();
        await builder.getByRole("button", { name: "Create character", exact: true }).click();
        await expect(draftPage).toHaveURL(/\/character-sheet\?browser=/);
        await expect(draftPage.getByRole("heading", { name: "Aster", exact: true })).toBeVisible();
        const download = draftPage.waitForEvent("download");
        await draftPage.getByRole("button", { name: "Export", exact: true }).click();
        return ordered.schema.parse(
          JSON.parse(await readFile(await (await download).path(), "utf8")) as unknown,
        );
      } finally {
        await draftPage.close();
      }
    })();
    await send(page.request, "/api/login", { key: createUser(db, "Morgan") });
    await send(recipient.request, "/api/login", { key: createUser(db, "River") });
    await send(ally.request, "/api/login", { key: createUser(db, "Mars") });
    const { id: campaign } = await send<{ id: string }>(page.request, "/api/campaigns", {
      name: "Healer’s Grove",
      systemId: "dc20",
    });
    const path = `/api/campaigns/${campaign}`;
    await send(
      recipient.request,
      "/api/join",
      await send<{ code: string }>(page.request, path + "/invite", {}),
    );
    await send(
      ally.request,
      "/api/join",
      await send<{ code: string }>(page.request, path + "/invite", {}),
    );

    const defaults = legacy.creation.defaults;
    const target = legacy.makeCharacter("Rush", defaults);
    target.state.health = 1;
    const other = legacy.makeCharacter("Vale", defaults);
    const maximumHealth = other.state.health ?? 0;
    other.state.health = maximumHealth - 1;
    const { id: casterId } = await send<{ id: string }>(page.request, path + "/characters", {
      character: caster,
    });
    const { id: targetId } = await send<{ id: string }>(recipient.request, path + "/characters", {
      character: target,
    });
    const { id: allyId } = await send<{ id: string }>(ally.request, path + "/characters", {
      character: other,
    });
    const { id: legacyId } = await send<{ id: string }>(page.request, path + "/characters", {
      character: legacy.makeCharacter("Legacy Cleric", { ...defaults, className: "Cleric" }),
    });
    const unavailable = await page.request.get(
      `${origin}${path}/characters/${legacyId}/action-options?action=sheet.heal-target`,
    );
    expect(await unavailable.json()).toMatchObject({ choices: [] });
    const unlearned: CampaignCommand = {
      actionId: "sheet.heal-target",
      requestId: randomUUID(),
      actor: { id: legacyId, revision: 1 },
      targets: [{ id: targetId, revision: 1 }],
      inputs: { cast: 1, eligibleConfirmed: true },
    };
    expect((await post(page.request, path + "/commands", unlearned)).status()).toBe(422);
    const href = (id: string) => `${origin}/campaign-sheet?campaign=${campaign}&character=${id}`;
    const targetPage = await recipient.newPage();
    await Promise.all([page.goto(href(casterId)), targetPage.goto(href(targetId))]);
    await expect(page.getByText("Precision defense 15", { exact: true })).toBeVisible();
    await expect(page.getByText("Area defense 14", { exact: true })).toBeVisible();
    await expect(page.getByText("Speed 3 spaces", { exact: true })).toBeVisible();
    await expect(page.getByText("Known maneuver · Parry", { exact: true })).toBeVisible();
    expect(caster.state.mana).toBe(7);
    const health = targetPage.getByRole("spinbutton", { name: /^Health / });
    await expect(health).toHaveValue("1");
    await expect(targetPage.getByText("Live updates", { exact: true })).toBeVisible();
    await openSection(page, "Spellcasting");
    const list = page.getByRole("region", { name: "Known spells", exact: true });
    await list.getByRole("button", { name: "Cast Heal", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Cast Heal" });
    await expect(dialog.getByRole("checkbox", { name: caster.name, exact: true })).toHaveCount(0);
    await dialog.getByRole("checkbox", { name: target.name, exact: true }).check();
    await dialog.getByRole("checkbox", { name: /living target is within 5 spaces/ }).check();
    const requests = page.waitForRequest((request) => request.url().endsWith("/commands"));
    await dialog.getByRole("button", { name: "Roll Spell Check and heal" }).click();
    const command = (await requests).postDataJSON() as CampaignCommand;
    expect(command.actionId).toBe("sheet.heal-target");
    const cast = await send<{ healed: number; total: number }>(
      page.request,
      path + "/commands",
      command,
    );
    expect(cast.healed).toBeGreaterThanOrEqual(2);
    expect(cast.healed).toBeLessThanOrEqual(6);
    await expect(
      page.getByText(
        `Aster restored ${String(cast.healed)} HP to Rush with Heal (Spell Check ${String(cast.total)}).`,
      ),
    ).toBeVisible();
    await expect(health).toHaveValue(String(1 + cast.healed));
    await expect(page.getByRole("spinbutton", { name: /^Mana points / })).toHaveValue(
      String((caster.state.mana ?? 0) - 1),
    );
    expect((await post(recipient.request, path + "/commands", command)).status()).toBe(401);
    expect(
      (
        await post(recipient.request, path + "/commands", { ...command, expectedViewer: undefined })
      ).status(),
    ).toBe(403);
    expect(
      (
        await post(page.request, path + "/commands", { ...command, requestId: randomUUID() })
      ).status(),
    ).toBe(409);
    const saved = ordered.schema.parse(
      await (await page.request.get(origin + path + "/characters/" + casterId)).json(),
    );
    expect(saved.state).toEqual({
      ...caster.state,
      action: (caster.state.action ?? 0) - 1,
      mana: (caster.state.mana ?? 0) - 1,
    });
    const feed = (await (await recipient.request.get(origin + path + "/rolls")).json()) as {
      rolls: { label: string; total: number }[];
    };
    expect(feed.rolls).toHaveLength(1);
    expect(feed.rolls[0]).toMatchObject({ label: "Cast Heal · Spell", total: cast.total });

    const allyPage = await ally.newPage();
    await allyPage.goto(href(allyId));
    const allyHealth = allyPage.getByRole("spinbutton", { name: /^Health / });
    await expect(allyHealth).toHaveValue(String(maximumHealth - 1));
    await expect(allyPage.getByText("Live updates", { exact: true })).toBeVisible();
    const massCommand: CampaignCommand = {
      actionId: "sheet.mass-heal",
      requestId: randomUUID(),
      actor: { id: casterId, revision: 2 },
      targets: [
        { id: targetId, revision: 2 },
        { id: allyId, revision: 99 },
      ],
      inputs: { cast: 1, eligibleConfirmed: true },
    };
    expect((await post(page.request, path + "/commands", massCommand)).status()).toBe(409);
    await expect(health).toHaveValue(String(1 + cast.healed));
    await expect(allyHealth).toHaveValue(String(maximumHealth - 1));
    await expect(page.getByRole("spinbutton", { name: /^Mana points / })).toHaveValue(
      String((caster.state.mana ?? 0) - 1),
    );
    await list.getByRole("button", { name: "Cast Mass Heal", exact: true }).click();
    const massDialog = page.getByRole("dialog", { name: "Cast Mass Heal" });
    await massDialog.getByRole("checkbox", { name: target.name, exact: true }).check();
    await massDialog.getByRole("checkbox", { name: other.name, exact: true }).check();
    await massDialog
      .getByRole("checkbox", { name: /2-space-diameter sphere within 5 spaces/ })
      .check();
    const massRequest = page.waitForRequest((request) => request.url().endsWith("/commands"));
    await massDialog.getByRole("button", { name: "Roll Spell Check and heal" }).click();
    const massPayload = (await massRequest).postDataJSON() as CampaignCommand;
    const mass = await send<{ healed: number; total: number }>(
      page.request,
      path + "/commands",
      massPayload,
    );
    expect(mass.healed).toBeGreaterThanOrEqual(2);
    expect(mass.healed).toBeLessThanOrEqual(4);
    await expect(allyHealth).toHaveValue(String(maximumHealth));
    await expect(health).toHaveValue(String(cast.healed + mass.healed));
    await expect(page.getByRole("spinbutton", { name: /^Mana points / })).toHaveValue(
      String((caster.state.mana ?? 0) - 2),
    );
    const afterMass = ordered.schema.parse(
      await (await page.request.get(origin + path + "/characters/" + casterId)).json(),
    );
    expect(afterMass.state.action).toBe((caster.state.action ?? 0) - 3);
    expect(afterMass.build.spells).toEqual(caster.build.spells);
    const massFeed = (await (
      await ally.request.get(origin + path + "/rolls")
    ).json()) as typeof feed;
    expect(massFeed.rolls).toHaveLength(2);
    expect(massFeed.rolls[0]).toMatchObject({ label: "Cast Mass Heal · Spell", total: mass.total });

    await test.step("Roll a held weapon and spend its Action Point once", async () => {
      await openSection(page, "Combat");
      const equipment = page.getByRole("region", { name: "Equipment", exact: true });
      await expect(
        equipment.getByRole("heading", { name: "Tower Shield", exact: true }),
      ).toBeVisible();
      const attack = equipment.getByRole("button", {
        name: "Attack with Short Sword",
        exact: true,
      });
      await expect(attack).toBeDisabled();
      await equipment.getByLabel("Target PD", { exact: true }).fill("11");
      await equipment.getByLabel("Attack net advantage", { exact: true }).fill("1");
      const attackRequest = page.waitForRequest((request) => request.url().endsWith("/commands"));
      await attack.click();
      const command = (await attackRequest).postDataJSON() as CampaignCommand;
      expect(command.actionId).toBe("sheet.weapon-attack");
      const receipt = await send<{
        revision: number;
        roll: { label: string; total: number; detail: string };
      }>(page.request, path + "/commands", command);
      expect(receipt.roll.label).toBe("Short Sword attack");
      expect(receipt.roll.detail).toContain("PD 11");
      await expect(page.getByRole("spinbutton", { name: /^Action points / })).toHaveValue("0");
      await expect(attack).toBeDisabled();
      const noPoints = {
        ...command,
        requestId: randomUUID(),
        actor: { id: casterId, revision: receipt.revision },
      };
      expect((await post(page.request, path + "/commands", noPoints)).status()).toBe(422);
      const latest = (await (
        await ally.request.get(origin + path + "/rolls")
      ).json()) as typeof feed;
      expect(latest.rolls).toHaveLength(3);
      expect(latest.rolls[0]).toMatchObject({
        label: "Short Sword attack",
        total: receipt.roll.total,
      });

      async function teamCommand(
        actionId: string,
        inputs: Record<string, unknown>,
        actor?: { id: string },
      ) {
        const state = (await (await page.request.get(origin + path + "/encounter")).json()) as {
          revision: number;
        };
        await send(page.request, path + "/commands", {
          actionId,
          inputs,
          actor,
          requestId: randomUUID(),
          encounterRevision: state.revision,
        });
      }
      await teamCommand("team.control", {
        operation: "start",
        characterIds: [casterId],
        difficulty: 13,
      });
      await teamCommand(
        "team.set-initiative",
        { total: 20, critical: "success" },
        { id: casterId },
      );
      await teamCommand("team.control", { operation: "begin" });
      const refreshed = (await (
        await page.request.get(origin + path + "/characters/" + casterId + "/edit")
      ).json()) as {
        revision: number;
        character: typeof caster;
      };
      expect(refreshed.character.state.action).toBe(4);
      const enemyTurn = await post(page.request, path + "/commands", {
        ...command,
        requestId: randomUUID(),
        actor: { id: casterId, revision: refreshed.revision },
      });
      expect(enemyTurn.status()).toBe(409);
      expect(await enemyTurn.text()).toContain("Wait for this character");
      await page.getByRole("checkbox", { name: "Use Inspiration Die (d6)" }).check();
      await expect(
        equipment.getByText("This attack uses Inspiration Die (d6).", { exact: true }),
      ).toBeVisible();
      const actionPoints = page.getByRole("spinbutton", { name: /^Action points / });
      await expect(actionPoints).toHaveValue("4");
      const timing = equipment.getByLabel("Attack timing", { exact: true });
      await timing.selectOption("held");
      const reaction = page.waitForRequest((request) => request.url().endsWith("/commands"));
      await attack.click();
      expect(((await reaction).postDataJSON() as CampaignCommand).inputs).toMatchObject({
        timing: "held",
        benefits: { grants: ["inspiration"] },
      });
      await expect(page.locator(".dice-result")).toContainText(/bonus d6: [1-6]/);
      await expect(actionPoints).toHaveValue("4");
      await expect(timing).toHaveValue("turn");
      await expect(page.getByRole("checkbox", { name: "Use Inspiration Die (d6)" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: /^Recover Stamina/ })).toHaveCount(0);
      await teamCommand("team.control", { operation: "end" });
      await expect(page.getByRole("button", { name: /^Recover Stamina/ })).toBeVisible();
    });

    interface Pin {
      packageVersion: string;
      bundleDigest: string;
    }
    const { dc20 } = loadCampaignSystems() as unknown as { dc20: Pin & { previous: Pin[] } };
    const rules = campaignRuleVersions<Pin>(dc20);
    const withHeal = rules.find(({ packageVersion }) => packageVersion === "5");
    const older = rules.find(({ packageVersion }) => packageVersion === "4");
    if (!withHeal || !older) throw new Error("Missing previous DC20 bundles.");
    db.prepare(
      "UPDATE campaign_rules SET bundle_digest=?,package_version=? WHERE campaign_id=?",
    ).run(withHeal.bundleDigest, withHeal.packageVersion, campaign);
    const oldMass = await page.request.get(
      `${origin}${path}/characters/${legacyId}/action-options?action=sheet.mass-heal`,
    );
    expect(oldMass.status()).toBe(404);
    const oldHeal = await page.request.get(
      `${origin}${path}/characters/${legacyId}/action-options?action=sheet.heal-target`,
    );
    expect(oldHeal.ok()).toBe(true);
    db.prepare(
      "UPDATE campaign_rules SET bundle_digest=?,package_version=? WHERE campaign_id=?",
    ).run(older.bundleDigest, older.packageVersion, campaign);
    const olderOptions = await page.request.get(
      `${origin}${path}/characters/${legacyId}/action-options?action=sheet.heal-target`,
    );
    expect(olderOptions.status()).toBe(404);
    const oldSheet = await page.request.get(`${origin}${path}/characters/${legacyId}/edit`);
    expect(oldSheet.ok()).toBe(true);
    expect(await oldSheet.json()).toMatchObject({
      targetedActions: [],
      bundleDigest: older.bundleDigest,
    });
  } finally {
    await page.close();
    await recipient.close();
    await ally.close();
    const close = once(server, "close");
    server.closeAllConnections();
    server.close();
    await close;
    db.close();
  }
});
