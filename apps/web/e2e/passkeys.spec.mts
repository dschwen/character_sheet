import { randomBytes } from "node:crypto";
import { totp } from "../scripts/campaign-factor.mjs";
import { once } from "node:events";
import { resolve } from "node:path";
import { campaignServer, createUser, openDatabase } from "../scripts/campaign-server.mjs";
import { accountAction, expect, test } from "./support";

for (const withFactor of [false, true])
  test(
    "register, sign in with a discoverable passkey and remove it " +
      (withFactor ? "with an authenticator code" : "without a second factor"),
    async ({ page, context }) => {
      const db = openDatabase(":memory:");
      const server = campaignServer(db, {
        root: resolve("out"),
        origin: undefined,
        loopback: "localhost",
      });
      const key = createUser(db, "River");
      const cdp = await context.newCDPSession(page);
      try {
        await cdp.send("WebAuthn.enable");
        await cdp.send("WebAuthn.addVirtualAuthenticator", {
          options: {
            protocol: "ctap2",
            transport: "internal",
            hasResidentKey: true,
            hasUserVerification: true,
            isUserVerified: true,
            automaticPresenceSimulation: true,
          },
        });
        server.listen(0, "127.0.0.1");
        await once(server, "listening");
        const address = server.address();
        if (!address || typeof address === "string") throw new Error("Server did not start");
        const origin = "http://localhost:" + String(address.port);
        expect((await page.request.post(origin + "/api/login", { data: { key } })).ok()).toBe(true);
        await page.goto(origin);
        await accountAction(page, "Account security");
        const dialog = page.getByRole("dialog", { name: "Account security" });
        await dialog.getByRole("button", { name: "Add passkey" }).click();
        await dialog.getByLabel("Passkey name").fill("Laptop");
        await dialog.getByLabel("Confirm access key").fill(key);
        await dialog.getByRole("button", { name: "Create passkey" }).click();
        const remove = dialog.getByRole("button", { name: "Remove passkey Laptop" });
        await expect(remove).toBeVisible();
        await dialog.getByRole("button", { name: "Close account security" }).click();
        const secret = randomBytes(20);
        if (withFactor)
          db.prepare("INSERT INTO authenticators SELECT id,?,1,0,-1 FROM users").run(secret);
        await accountAction(page, "Sign out");
        await page.getByRole("button", { name: "Sign in", exact: true }).click();
        const step = Math.floor(Date.now() / 30000);
        if (withFactor)
          await page
            .getByLabel("Authenticator code (if enabled)", { exact: true })
            .fill(totp(secret, step));
        const assertion = page.waitForRequest(
          (req) => req.url() === origin + "/api/passkeys/login",
        );
        await page.getByRole("button", { name: "Sign in with a passkey" }).click();
        await expect(page.getByRole("button", { name: "Account menu for River" })).toBeVisible();
        const request = await assertion;
        const replay = await page.request.post(origin + "/api/passkeys/login", {
          data: request.postData() ?? "",
          headers: {
            "Content-Type": "application/json",
            cookie: (await request.headerValue("cookie")) ?? "",
          },
        });
        expect(replay.status()).toBe(401);
        await accountAction(page, "Account security");
        await remove.click();
        await dialog.getByLabel("Confirm access key").fill(key);
        if (withFactor)
          await dialog.getByLabel("Passkey authenticator code").fill(totp(secret, step + 1));
        await dialog.getByRole("button", { name: "Confirm removal" }).click();
        await expect(dialog.getByText(/Passkey removed/)).toBeVisible();
        expect(db.prepare("SELECT COUNT(*) AS n FROM passkeys").get()?.n).toBe(0);
      } finally {
        await cdp.detach();
        await page.goto("about:blank");
        server.closeAllConnections();
        server.close();
        db.close();
      }
    },
  );
