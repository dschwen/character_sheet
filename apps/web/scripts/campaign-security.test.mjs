import { readBoard, updateBoard } from "./campaign-board.mjs";
import { strict as assert } from "node:assert";
import { randomUUID, scryptSync } from "node:crypto";
import { once, EventEmitter } from "node:events";
import { resolve } from "node:path";
import { test } from "node:test";
import { campaignServer, createUser, openDatabase } from "./campaign-server.mjs";
import { authenticateAccount, makeAdmin } from "./campaign-accounts.mjs";
import { checkStructure, clientAddress, trafficLimits } from "./campaign-security.mjs";
import { totp } from "./campaign-factor.mjs";
import {
  appendCampaignRoll,
  listCampaignRolls,
  saveDiceStyle,
  saveGmRollVisibility,
} from "./campaign-rolls.mjs";

test("only a trusted peer supplies the client IP, using the last forwarded address", () => {
  const proxy = "192.0.2.1";
  const req = {
    socket: { remoteAddress: proxy },
    headers: { "x-forwarded-for": "192.0.2.4, 192.0.2.5" },
  };
  assert.equal(clientAddress(req, proxy), "192.0.2.5");
  req.socket.remoteAddress = "192.0.2.7";
  assert.throws(() => clientAddress(req, proxy), { status: 403 });
  assert.equal(clientAddress(req), req.socket.remoteAddress);
});

test("limits depth, width and text before schema evaluation", () => {
  checkStructure({ character: { build: [], name: "River" } });
  assert.throws(() => checkStructure({ text: "a".repeat(16385) }), { status: 413 });
  assert.throws(() => checkStructure(Array(513).fill(0)), { status: 413 });
  let tree = {};
  for (let i = 0; i < 26; i++) tree = { tree };
  assert.throws(() => checkStructure(tree), { status: 413 });
});

test("throttling expires and streams free their capacity on close", () => {
  let time = 1;
  const limits = trafficLimits(() => time);
  for (let i = 0; i < 4; i++) limits.login(" River ");
  assert.throws(() => limits.login("river"), { status: 429 });
  for (let i = 0; i < 6; i++) {
    time += 32000;
    limits.login(" River ");
  }
  assert.throws(() => limits.login("river"), { status: 429 });
  time += 300001;
  limits.login("River");
  const streams = Array.from({ length: 24 }, () => new EventEmitter());
  for (const response of streams) limits.stream(response, "River");
  assert.throws(() => limits.stream(new EventEmitter(), "River"), { status: 429 });
  streams[0].emit("close");
  limits.stream(new EventEmitter(), "River");
});

test("password hashes are upgraded after successful verification", async (t) => {
  const db = openDatabase(":memory:");
  t.after(() => db.close());
  createUser(db, "River");
  const salt = "a".repeat(32);
  const password = "a long test password";
  const hash = salt + ":" + scryptSync(password, salt, 64).toString("hex");
  db.prepare("INSERT INTO account_auth(user_id,password_hash) SELECT id,? FROM users").run(hash);
  const stored = () => db.prepare("SELECT password_hash FROM account_auth").get().password_hash;
  assert.equal(
    await authenticateAccount(db, { username: "River", password: "incorrect passphrase" }),
    undefined,
  );
  assert.equal(stored(), hash);
  assert.ok(await authenticateAccount(db, { username: "River", password }));
  assert.match(stored(), /^scrypt-v2:/);
  assert.ok(await authenticateAccount(db, { username: "River", password }));
});

test("proxy mode requires the configured origin and protects sign-in, sessions and reset with TOTP", async (t) => {
  assert.equal(totp(Buffer.from("12345678901234567890"), 1), "287082");
  const db = openDatabase(":memory:");
  const key = createUser(db, "Morgan");
  makeAdmin(db, "Morgan");
  const origin = "https://example.test";
  const app = campaignServer(db, { root: resolve("apps/web/out"), origin, proxy: "192.0.2.1" });
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => {
    app.closeAllConnections();
    app.close();
    db.close();
  });
  const base = "http://127.0.0.1:" + app.address().port + "/api/";
  const send = async (path, body, cookie = "", source = origin) => {
    const res = await globalThis.fetch(base + path, {
      method: body ? "POST" : "GET",
      headers: {
        "content-type": "application/json",
        cookie,
        ...(source ? { origin: source } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return {
      status: res.status,
      headers: res.headers,
      data: await res.json(),
      cookie: res.headers.get("set-cookie")?.split(";")[0],
    };
  };
  assert.equal((await send("login", { key }, "", "")).status, 403);
  assert.equal((await send("login", { key }, "", "https://elsewhere.test")).status, 403);
  const publicOptions = await send("passkeys/options", {});
  assert.equal(publicOptions.data.rpId, "example.test");
  assert.equal(publicOptions.data.userVerification, "required");
  assert.equal(publicOptions.data.allowCredentials, undefined);
  assert.match(
    publicOptions.headers.get("set-cookie"),
    /^__Host-campaign_passkey=.*HttpOnly.*Secure/,
  );
  assert.equal((await send("security/passkeys/options", { key, label: "Phone" })).status, 401);
  const first = await send("login", { key });
  for (const flag of ["HttpOnly", "Secure", "SameSite=Strict"])
    assert.ok(first.headers.get("set-cookie").includes(flag));
  assert.equal(first.headers.get("X-Frame-Options"), "DENY");
  const other = await send("login", { key });
  const security = (body) => send("security", body, first.cookie);
  const sessions = (await security()).data.sessions;
  assert.equal(sessions.length, 2);
  assert.equal(
    (await security({ action: "revoke", sessionId: sessions.find((s) => !s.current).id })).status,
    200,
  );
  assert.equal((await send("characters", undefined, other.cookie)).status, 401);
  assert.equal((await security({ action: "begin", key: "wrong" })).status, 401);
  assert.match((await security({ action: "begin", key })).data.secret, /^[A-Z2-7]{32}$/);
  const secret = db.prepare("SELECT secret FROM authenticators").get().secret;
  const step = Math.floor(Date.now() / 30000);
  const previous = totp(secret, step - 1);
  assert.equal((await security({ action: "enable", key, otp: previous })).status, 200);
  assert.equal(
    (await send("security/passkeys/options", { key, label: "Phone" }, first.cookie)).status,
    401,
  );
  assert.equal((await send("login", { key })).status, 401);
  assert.equal((await send("login", { key, otp: previous })).status, 401);
  assert.equal((await send("login", { key, otp: totp(secret, step) })).status, 200);
  const id = db.prepare("SELECT id FROM users").get().id;
  db.prepare("INSERT INTO passkeys VALUES (?,?,?,?,?,?)").run(
    "test-key",
    id,
    "Phone",
    Buffer.from([0]),
    0,
    Date.now(),
  );
  const neighbourKey = createUser(db, "Rowan");
  const neighbour = await send("login", { key: neighbourKey });
  assert.deepEqual((await send("security", undefined, neighbour.cookie)).data.passkeys, []);
  assert.equal(
    (
      await send(
        "security/passkeys/remove",
        { key: neighbourKey, id: "test-key" },
        neighbour.cookie,
      )
    ).status,
    404,
  );
  assert.equal((await security()).data.passkeys.length, 1);
  const reset = await send("admin/accounts/" + id + "/reset", {}, first.cookie);
  const code = reset.data.link.split("=")[1];
  assert.equal((await send("reset-password", { code, password: "example password" })).status, 401);
  assert.equal(
    (
      await send("reset-password", {
        code,
        password: "example password",
        otp: totp(secret, step + 1),
      })
    ).status,
    200,
  );
  assert.equal((await security()).status, 401);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM passkeys").get().n, 0);
});

test("GM rolls stay secret from players unless the GM shows them", () => {
  const db = openDatabase(":memory:");
  for (const name of ["Morgan", "River"]) createUser(db, name);
  const [gm, player] = db.prepare("SELECT id,name FROM users ORDER BY name").all();
  db.prepare("INSERT INTO campaigns VALUES ('c','Burning Sky')").run();
  db.prepare("INSERT INTO members VALUES ('c',?,'gm'),('c',?,'player')").run(gm.id, player.id);
  saveDiceStyle(db, player.id, { color: "#124b8b", lowFace: "oops", highFace: "CRIT" });
  const roll = (user, requestId, dice) =>
    appendCampaignRoll(db, "c", user, requestId, null, {
      label: "d20",
      expression: "20",
      detail: "",
      total: 20,
      dice,
    });
  const twenty = [{ size: 20, values: [20] }];
  roll(gm, randomUUID(), twenty);
  roll(player, randomUUID(), twenty);
  roll(player, randomUUID(), [{ size: 20, values: [21] }]);
  const seenBy = (user, role) => listCampaignRolls(db, "c", user.id, role);

  const forPlayer = seenBy(player, "player");
  assert.equal(forPlayer.rolls.length, 2);
  assert.equal(forPlayer.revision, 3);
  assert.equal(forPlayer.gmRollsPublic, undefined);
  assert.deepEqual(forPlayer.rolls[1], {
    ...forPlayer.rolls[1],
    mine: true,
    secret: false,
    lowFace: "oops",
    highFace: "CRIT",
    dice: twenty,
  });
  // Dice that cannot be replayed are dropped, but the roll is kept.
  assert.equal(forPlayer.rolls[0].dice, undefined);

  const forGm = seenBy(gm, "gm");
  assert.equal(forGm.rolls.length, 3);
  assert.deepEqual(
    forGm.rolls.map(({ secret, mine }) => [secret, mine]),
    [
      [false, false],
      [false, false],
      [true, true],
    ],
  );
  assert.equal(forGm.gmRollsPublic, false);

  assert.throws(() => saveGmRollVisibility(db, "c", gm.id, { public: "yes" }), { status: 400 });
  saveGmRollVisibility(db, "c", gm.id, { public: true });
  roll(gm, randomUUID(), twenty);
  assert.equal(seenBy(player, "player").rolls.length, 3);
  assert.equal(seenBy(gm, "gm").gmRollsPublic, true);
});

test("boards isolate campaigns, reject invalid edits and remove all entries on deletion", (t) => {
  const db = openDatabase(":memory:");
  t.after(() => db.close());
  db.exec("INSERT INTO campaigns VALUES ('one','One'),('two','Two')");
  const entry = { action: "save", title: "A title", text: "Some text", published: false };
  const request = { expectedViewer: randomUUID(), revision: 0, edit: entry };
  for (const invalid of [
    { title: "  " },
    { text: "a".repeat(2001) },
    { published: "false" },
    { revision: 1 },
  ]) {
    assert.throws(
      () => updateBoard(db, "one", "gm", { ...request, edit: { ...entry, ...invalid } }),
      { status: 400 },
    );
  }
  assert.throws(() => updateBoard(db, "one", "player", request), { status: 403 });
  const { snapshot } = updateBoard(db, "one", "gm", request);
  assert.deepEqual(readBoard(db, "one", "gm"), snapshot);
  assert.throws(() => updateBoard(db, "one", "gm", request), { status: 409 });
  assert.deepEqual(readBoard(db, "one", "player"), { revision: 0, entries: [] });
  assert.deepEqual(readBoard(db, "two", "gm"), { revision: 0, entries: [] });
  const shared = updateBoard(db, "one", "gm", {
    ...request,
    revision: 1,
    edit: { ...entry, title: "Public", published: true },
  });
  assert.equal(shared.publishedChange, true);
  assert.deepEqual(
    readBoard(db, "one", "player").entries.map((item) => item.title),
    ["Public"],
  );
  db.prepare("DELETE FROM campaigns WHERE id=?").run("one");
  assert.equal(db.prepare("SELECT count(*) AS n FROM campaign_boards").get().n, 0);
});
