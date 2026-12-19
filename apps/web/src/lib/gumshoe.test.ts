import { DatabaseSync } from "node:sqlite";
import { loadRosterPanels } from "../../scripts/campaign-board.mjs";
import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { openRules } from "@dnd/rules-core";
import program from "../../../../packages/content-gumshoe-srd/index.mjs";
import { packageForms, completeForm, openPackageForm } from "./package-forms";
import { loadRulesPackages } from "./server-data";
import { loadCampaignSystems, parseRulesCharacter } from "../../scripts/campaign-rules.mjs";
import { bindSheet } from "./declared-sheet";
import type { SheetRuntime } from "./sheet-content";
const installed = loadRulesPackages().gumshoe;
if (!installed) throw new Error("Missing GUMSHOE");
const pkg = installed;
const rules = loadCampaignSystems().gumshoe;
const engine = openRules(program.rules);
const create = packageForms(pkg).form("create");
function investigator() {
  const options = { id: randomUUID() };
  const draft = create.act(create.start(options), "name", { value: "Alex" }, options);
  return completeForm(pkg, "create", draft, options);
}
describe("GUMSHOE", () => {
  it("creates and edits a level-free investigator", () => {
    const c = investigator();
    expect(parseRulesCharacter(rules, c).character).toEqual(c);
    const form = openPackageForm(pkg, "edit", { character: c, id: c.id });
    expect(form.describe(() => undefined).issues).toEqual([]);
    expect(form.complete()).toEqual(c);
    expect(engine.evaluate({ character: c, packages: [pkg] }).facts).toMatchObject({
      hitThreshold: 4,
      health: 9,
      generalUnspent: 0,
      investigativeUnspent: 2,
    });
  });
  it("renders every generated panel", () => {
    const sheet = bindSheet(investigator(), pkg);
    for (const view of sheet.views)
      expect(sheet.content({ values: {} } as SheetRuntime, view.id).subtitle).toContain("GUMSHOE");
  });
});
const build = engine.read<{
  concept: string;
  players: string;
  ratings: Record<string, number>;
  sessions: number;
  notes: string;
}>("defaultBuild");
const base = investigator();
function actor(spent: Record<string, number> = {}, updates: Partial<typeof build> = {}) {
  return {
    ...base,
    build: { ...build, ...updates },
    state: { spent, stable: false, priorDamage: 0, discharged: false },
  };
}
function read(id: string, args: unknown[] = [], character = actor()) {
  return engine.read<unknown>(id, args, { character, packages: [pkg] });
}
function update(c: ReturnType<typeof actor>, kind: string, id = "health", amount = 1) {
  const plan = engine.read<{ available: boolean; changes: Partial<typeof c.state> }>(
    "poolAction",
    [{ kind, id, amount }],
    { character: c, packages: [pkg] },
  );
  expect(plan.available).toBe(true);
  const next = { ...c, state: { ...c.state, ...plan.changes } };
  expect(parseRulesCharacter(rules, next).character).toEqual(next);
  return next;
}
function testPlan(c: ReturnType<typeof actor>, id: string, spend = 0, difficulty = 0) {
  return read("testProposal", [{ id, spend, difficulty }], c);
}
describe("GUMSHOE rules", () => {
  it("scales only the investigative budget with regular players", () => {
    for (const [players, limit] of Object.entries({ "2": 32, "3": 24, "4": 22, "5+": 20 })) {
      const c = actor({}, { players });
      expect(read("investigativeLimit", [], c)).toBe(limit);
      expect(read("generalLeft", [], c)).toBe(0);
      expect(read("buildIssues", [], c)).toEqual([]);
    }
  });
  it("keeps starting budgets separate and shares earned points", () => {
    const ratings = { ...build.ratings, athletics: 9, research: 4 };
    expect(() =>
      parseRulesCharacter(rules, actor({}, { ratings: { ...ratings, research: 0 } })),
    ).toThrow();
    expect(() =>
      parseRulesCharacter(rules, actor({}, { ratings: { ...ratings, athletics: 0 } })),
    ).toThrow();
    const advanced = actor({}, { ratings, sessions: 1 });
    expect(read("available", [], advanced)).toBe(0);
    expect(parseRulesCharacter(rules, advanced).character).toEqual(advanced);
    expect(() =>
      parseRulesCharacter(rules, actor({}, { ratings: { health: 1, athletics: 8, shooting: 3 } })),
    ).toThrow();
    expect(
      read("threshold", [], actor({}, { ratings: { health: 1, athletics: 6, shooting: 3 } })),
    ).toBe(3);
  });
  it("rejects invented ratings, negative spends, impossible injuries and unknown fields", () => {
    for (const c of [
      actor({ research: 2 }),
      actor({ shooting: -1 }),
      actor({ health: 22 }),
      actor({ athletics: 0.5 }),
      actor({ fake: 0 }),
      actor({}, { ratings: { health: 1, fake: 3 } }),
      { ...base, build: { ...build, level: 6 } },
      { ...actor(), state: { ...actor().state, stable: true } },
    ]) {
      expect(() => parseRulesCharacter(rules, c)).toThrow();
    }
  });
  it("preserves spent pools through edits and never charges for core clues", () => {
    const c = update(actor(), "spend", "research");
    const form = openPackageForm(pkg, "edit", { character: c, id: c.id });
    expect(form.complete()).toEqual(c);
    expect(read("rating", ["research"], c)).toBe(1);
    expect(read("pool", ["research"], c)).toBe(0);
    expect(read("poolAction", [{ kind: "spend", id: "research", amount: 1 }], c)).toMatchObject({
      available: false,
    });
    expect(testPlan(c, "research")).toMatchObject({ available: false });
  });
  it("allows depleted tests but never pays more than the pool", () => {
    const c = actor({ athletics: 8 });
    for (const cost of [1, -1, 0.5])
      expect(testPlan(c, "athletics", cost)).toMatchObject({ available: false });
    const hidden = testPlan(c, "athletics");
    expect(hidden).toMatchObject({ available: true });
    expect(read("testResult", [hidden, [3]])).toMatchObject({
      label: "Athletics · GM adjudicates",
      total: 3,
    });
    const tie = testPlan(actor(), "athletics", 2, 4);
    expect(read("testResult", [tie, [2]])).toMatchObject({
      label: "Athletics · Success",
      total: 4,
    });
    const hurt = actor({ health: 9 });
    expect(read("poolAction", [{ kind: "spend", id: "research", amount: 1 }], hurt)).toMatchObject({
      available: false,
    });
    expect(read("testResult", [testPlan(hurt, "athletics", 2, 4), [2]])).toMatchObject({
      label: "Athletics · Failure",
      total: 4,
    });
  });
  it("distinguishes a zero rating from a depleted combat pool", () => {
    const untrained = actor({}, { ratings: { health: 1, medic: 1 } });
    expect(testPlan(untrained, "athletics")).toMatchObject({ available: false });
    const shot = testPlan(untrained, "shooting");
    expect(shot).toMatchObject({ available: true });
    expect(read("testResult", [shot, [1]])).toMatchObject({
      label: "Shooting · Accidental hit on self or ally",
    });
    const weapon = { weapon: "heavy-gun-close" };
    const damage = read("damageProposal", [weapon], untrained);
    expect(damage).toMatchObject({ available: true, modifier: 1 });
    expect(read("damageResult", [damage, [6]])).toMatchObject({ total: 7 });
    expect(read("damageProposal", [weapon], actor({ shooting: 4 }))).toMatchObject({ modifier: 3 });
    expect(read("damageResult", [read("damageProposal", [{ weapon: "fist" }]), [1]])).toMatchObject(
      { total: 0 },
    );
    expect(read("damageProposal", [{ weapon: "invented" }])).toMatchObject({ available: false });
  });
  it("resolves strain against the deficit before spending and gates hospital recovery", () => {
    const injured = update(actor(), "damage", "health", 13);
    expect(testPlan(injured, "consciousness", 2)).toMatchObject({
      available: true,
      difficulty: 4,
      changes: { spent: { health: 15 } },
    });
    expect(read("poolAction", [{ kind: "discharge" }], injured)).toMatchObject({
      available: false,
    });
    const wound = update(injured, "damage", "health", 2);
    expect(read("condition", [], wound)).toBe("Seriously wounded");
    expect(testPlan(wound, "scuffling")).toMatchObject({ available: false });
    expect(read("poolAction", [{ kind: "hospital" }], wound)).toMatchObject({ available: false });
    const discharged = update(update(wound, "stabilize"), "hospital");
    expect(read("health", [], discharged)).toBe(5);
    expect(read("health", [], update(discharged, "discharge"))).toBe(9);
    const dead = update(wound, "damage", "health", 99);
    expect(read("health", [], dead)).toBe(-12);
    expect(testPlan(dead, "medic")).toMatchObject({ available: false });
  });
  it("limits self aid to the latest injury and protects Health on refresh", () => {
    const injured = update(actor({ health: 2, athletics: 2, research: 1 }), "damage");
    expect(update(injured, "treated").state.spent.health).toBe(2);
    expect(update(injured, "case").state.spent).toEqual({ health: 3, athletics: 2 });
    const treated = update(injured, "aid");
    expect(treated.state.spent).toMatchObject({ health: 2, medic: 1 });
    expect(read("poolAction", [{ kind: "aid" }], treated)).toMatchObject({ available: false });
    const day = update(treated, "day", "athletics");
    expect(day.state.spent).toMatchObject({ athletics: 0, research: 1, medic: 1 });
    const fresh = update(day, "case");
    expect(fresh.state.spent).toEqual({ health: 2 });
    expect(read("health", [], update(fresh, "rest"))).toBe(9);
  });
});

it("counts rated investigators with empty pools and excludes dead or unrelated characters", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("CREATE TABLE characters(id TEXT, name TEXT, campaign_id TEXT, document TEXT)");
    const insert = db.prepare("INSERT INTO characters VALUES(?,?,?,?)");
    for (const [id, campaign, c] of [
      ["live", "one", actor({ research: 1 })],
      ["dead", "one", actor({ health: 21 })],
      ["other", "two", actor()],
    ] as const)
      insert.run(id, c.name, campaign, JSON.stringify({ ...c, id }));
    const panels = loadRosterPanels(program.roster, pkg);
    const result = panels?.render(db, "one");
    expect(result?.coverage?.items).toContainEqual({
      group: "Academic",
      label: "Research",
      members: ["live"],
    });
    expect(result?.coverage?.items).toContainEqual({
      group: "Academic",
      label: "Botany",
      members: [],
    });
  } finally {
    db.close();
  }
});
