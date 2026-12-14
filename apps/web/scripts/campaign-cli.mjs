import { isIP } from "node:net";
import { logSecurity } from "./campaign-security.mjs";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import {
  campaignServer,
  createUser,
  openDatabase,
  revokeUserSessions,
  rotateUserKey,
  transaction,
} from "./campaign-server.mjs";
import {
  campaignPin,
  loadCampaignSystems,
  parseRulesCharacter,
  resolveCampaignPin,
  writeCampaignPin,
} from "./campaign-rules.mjs";
import { makeAdmin } from "./campaign-accounts.mjs";
process.umask(0o077);
const directory = resolve(process.env.CAMPAIGN_DATA_DIR ?? ".campaign-data");
const root = resolve("apps/web/out");
if (directory === root || directory.startsWith(root + "/"))
  throw new Error("Store campaign data outside the web export.");
mkdirSync(directory, { recursive: true, mode: 0o700 });
const db = openDatabase(resolve(directory, "campaign.sqlite"));
const operationName = process.argv[2];
if (
  operationName &&
  ![
    "disable-mfa",
    "create-user",
    "make-admin",
    "revoke-sessions",
    "rotate-key",
    "upgrade-rules",
  ].includes(operationName)
)
  throw new Error("Unknown command.");
if (operationName) logSecurity("cli." + operationName, {});
if (operationName === "disable-mfa") {
  transaction(db, () => {
    revokeUserSessions(db, process.argv[3]);
    db.prepare("DELETE FROM authenticators WHERE user_id=(SELECT id FROM users WHERE name=?)").run(
      process.argv[3],
    );
    db.prepare("DELETE FROM account_tokens WHERE user_id=(SELECT id FROM users WHERE name=?)").run(
      process.argv[3],
    );
  });
  console.log("Authenticator removed and sessions revoked.");
  db.close();
} else if (process.argv[2] === "create-user" || process.argv[2] === "rotate-key") {
  const operation = process.argv[2] === "create-user" ? createUser : rotateUserKey;
  console.log(operation(db, process.argv[3]));
  db.close();
} else if (process.argv[2] === "make-admin") {
  makeAdmin(db, process.argv[3]?.trim());
  console.log("Account admin access granted.");
  db.close();
} else if (process.argv[2] === "revoke-sessions") {
  console.log("Sessions revoked", revokeUserSessions(db, process.argv[3]));
  db.close();
} else if (process.argv[2] === "upgrade-rules") {
  const id = process.argv[3];
  if (!id) {
    for (const campaign of db.prepare("SELECT id,name FROM campaigns ORDER BY name,id").all())
      console.log(campaign.id, campaign.name);
  } else {
    const apply = process.argv[4] === "--apply";
    if (process.argv[4] && !apply) throw new Error("Use upgrade-rules CAMPAIGN_ID [--apply].");
    const systems = loadCampaignSystems();
    const prior = campaignPin(db, id);
    if (!prior) throw new Error("Campaign not found.");
    const { systemId, edition } = prior;
    const rules = Object.hasOwn(systems, systemId) ? systems[systemId] : undefined;
    if (rules?.edition !== edition)
      throw new Error("Install the campaign's game system and edition before upgrading its rules.");
    if (resolveCampaignPin(systems, prior) === rules) {
      console.log("The campaign already uses the installed rules build.");
    } else {
      const backup = resolve(directory, "before-rules-upgrade-" + Date.now() + ".sqlite");
      if (apply) {
        db.prepare("VACUUM INTO ?").run(backup);
        console.log("Saved database backup to", backup);
      }
      transaction(db, () => {
        const characters = db
          .prepare("SELECT name,document FROM characters WHERE campaign_id=?")
          .all(id);
        for (const row of characters) {
          try {
            parseRulesCharacter(rules, JSON.parse(row.document));
          } catch (error) {
            throw new Error(`${row.name}: ${error.message}`);
          }
        }
        if (apply) {
          writeCampaignPin(db, id, rules);
          db.prepare("UPDATE characters SET revision=revision+1 WHERE campaign_id=?").run(id);
        }
        console.log(
          apply ? "Campaign now uses" : "All sheets validated against",
          rules.label,
          rules.packageVersion,
          rules.bundleDigest,
        );
      });
    }
  }
  db.close();
} else {
  const host = process.env.CAMPAIGN_HOST ?? "0.0.0.0";
  const configuredPort = process.env.CAMPAIGN_PORT ?? process.env.PORT ?? "9991";
  const port = Number(configuredPort);
  if (!/^\d+$/.test(configuredPort) || port < 1 || port > 65535)
    throw new Error("CAMPAIGN_PORT must be an integer from 1 to 65535.");
  const publicUrl = new URL(process.env.CAMPAIGN_ORIGIN ?? "https://rpg.schwen.de");
  if (
    !["https:", "http:"].includes(publicUrl.protocol) ||
    publicUrl.username ||
    publicUrl.password ||
    publicUrl.pathname !== "/" ||
    publicUrl.search ||
    publicUrl.hash
  )
    throw new Error(
      "CAMPAIGN_ORIGIN must be an HTTP or HTTPS origin, such as https://rpg.schwen.de.",
    );

  const proxy = process.env.CAMPAIGN_PROXY;
  if (proxy !== undefined && !isIP(proxy))
    throw new Error("CAMPAIGN_PROXY must be a single IP address.");
  if (process.env.NODE_ENV === "production" && (!proxy || publicUrl.protocol !== "https:"))
    throw new Error("Production requires CAMPAIGN_PROXY and an HTTPS origin.");
  campaignServer(db, { origin: publicUrl.origin, root, proxy }).listen(port, host, () =>
    console.log(`Campaign server listening on ${host}:${port} for ${publicUrl.origin}`),
  );
}
