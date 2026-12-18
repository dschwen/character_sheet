import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  campaignCommandDefinitions,
  runCampaignCommand,
} from "../../scripts/campaign-commands.mjs";
import { loadEncounter } from "../../scripts/campaign-encounters.mjs";
import { loadCampaignSystems, writeCampaignPin } from "../../scripts/campaign-rules.mjs";
import { openDatabase } from "../../scripts/campaign-server.mjs";
import { defaultBuild, makeDc20Character, type Dc20Character } from "../test/dc20-rules.mjs";

const spells = ["heal", "mass-heal", "bless", "light"].map((id) => "dc20.spell." + id);
const order = {
  divineDamage: "Radiant",
  first: { domain: "life" },
  second: { domain: "peace", maneuver: "parry" },
};
type Character = Dc20Character;

function table(healerBuild: Record<string, unknown> = { className: "Cleric", spells, order }) {
  const db = openDatabase(":memory:");
  const { dc20: rules } = loadCampaignSystems() as unknown as { dc20: object };
  const definitions = campaignCommandDefinitions(rules);
  const user = { id: randomUUID(), name: "Morgan" };
  const campaignId = randomUUID();
  db.prepare("INSERT INTO users VALUES (?,?,?)").run(user.id, user.name, "key");
  db.prepare("INSERT INTO campaigns VALUES (?,?)").run(campaignId, "Grove");
  writeCampaignPin(db, campaignId, rules);
  db.prepare("INSERT INTO members VALUES (?,?,'gm')").run(campaignId, user.id);
  const healer = makeDc20Character("Aster", {
    ...defaultBuild,
    ...healerBuild,
  });
  const patient = makeDc20Character("Rook", defaultBuild);
  patient.state = { ...patient.state, health: 5, stamina: 0 };
  const insert = db.prepare(
    "INSERT INTO characters (id,campaign_id,owner_id,source_id,name,document) VALUES (?,?,?,?,?,?)",
  );
  for (const { id, name, ...rest } of [healer, patient])
    insert.run(id, campaignId, user.id, id, name, JSON.stringify({ id, name, ...rest }));

  const saved = (id: string) => {
    const row = db.prepare("SELECT document,revision FROM characters WHERE id=?").get(id) as {
      document: string;
      revision: number;
    };
    return { id, revision: row.revision, state: (JSON.parse(row.document) as Character).state };
  };
  const run = (command: object) =>
    runCampaignCommand(
      { db, rules, definitions, campaignId, user, role: "gm" },
      { requestId: randomUUID(), ...command },
    ) as { roll: { detail: string; expression: string }; healed: number };
  const encounter = () =>
    loadEncounter(db, campaignId) as {
      revision: number;
      teamEncounter?: { id: string };
      initiativeBenefitUses?: { byParticipant: Record<string, string[]> };
    };
  const team = (actionId: string, inputs: object, actor?: string) =>
    run({
      actionId,
      inputs,
      encounterRevision: encounter().revision,
      ...(actor && { actor: { id: actor } }),
    });
  const act = (actionId: string, actor: string, inputs: object, target?: string) => {
    const { id, revision } = saved(actor);
    return run({
      actionId,
      inputs,
      actor: { id, revision },
      ...(target && { targets: [{ id: target, revision: saved(target).revision }] }),
    });
  };
  const set = (id: string, state: Partial<Character["state"]>) => {
    db.prepare(
      "UPDATE characters SET document=json_patch(document,?),revision=revision+1 WHERE id=?",
    ).run(JSON.stringify({ state }), id);
  };
  /** Starts a fight on the patient's turn. Both characters beat the DC. */
  const fight = () => {
    team("team.control", {
      operation: "start",
      difficulty: 13,
      characterIds: [healer.id, patient.id],
    });
    team("team.set-initiative", { total: 20, critical: "success" }, healer.id);
    team("team.set-initiative", { total: 18 }, patient.id);
    team("team.control", { operation: "begin" });
    team("team.control", { operation: "party", characterIds: [patient.id] });
  };
  return { healer: healer.id, patient: patient.id, saved, act, team, set, fight, encounter };
}

describe("DC20 campaign commands", () => {
  const swing = { item: "short-sword", defense: 10, advantage: 0 };
  const heal = { cast: 1, eligibleConfirmed: true };

  it("uses the spell learned through the Spellcaster path on the saved character", () => {
    const { healer, patient, act, saved } = table({
      level: 2,
      advancement: {
        path: "spellcaster",
        talent: "ancestry",
        list: "Cleric",
        spells: ["dc20.spell.heal"],
      },
    });
    expect(() => act("sheet.mass-heal", healer, heal, patient)).toThrow();
    const { healed } = act("sheet.heal-target", healer, heal, patient);
    expect(saved(healer).state).toMatchObject({ action: 3, mana: 2 });
    expect(saved(patient).state.health).toBe(5 + healed);
  });

  it("authorizes healing learned on a different path at level 4 from the stored build", () => {
    const { healer, patient, act, saved } = table({
      level: 4,
      advancement: { path: "martial", talent: "ancestry", maneuvers: ["parry"] },
      specialization: { attribute: "Agility", subclass: "hero", maneuvers: ["brace"] },
      fourth: {
        path: "spellcaster",
        talent: "adept",
        feature: "performance",
        list: "Cleric",
        spells: ["dc20.spell.heal"],
      },
    });
    expect(() => act("sheet.mass-heal", healer, heal, patient)).toThrow();
    const { healed } = act("sheet.heal-target", healer, heal, patient);
    expect(saved(patient).state.health).toBe(5 + healed);
    expect(saved(healer).state).toMatchObject({ mana: 2, action: 3 });
  });

  it("only spends AP for weapons currently held in the saved inventory", () => {
    const { patient, act, saved, set } = table();
    const request = { item: "longbow", defense: 11 };
    const before = saved(patient);
    expect(() => act("sheet.weapon-attack", patient, request)).toThrow("must be held");
    expect(saved(patient)).toEqual(before);
    set(patient, { loadout: { ...before.state.loadout, held: ["longbow"] } });
    expect(act("sheet.weapon-attack", patient, request).roll.detail).toContain("PD 11");
    expect(saved(patient).state.action).toBe(before.state.action - 1);
    expect(() => act("sheet.weapon-attack", patient, swing)).toThrow("must be held");
  });

  it("ends a turn effect before refreshing AP and advances timers only on a completed team round", () => {
    const { team, patient, saved, set } = table();
    const timed = { id: "stunned", source: "Trap", rounds: 2, stacks: 1 };
    set(patient, {
      health: 5,
      action: 1,
      conditions: [timed, { id: "surprised", source: "Ambush", rounds: 0, stacks: 1 }],
    });
    const control = (operation: string, options: object = {}) =>
      team("team.control", { operation, ...options });
    control("set-expiry", { enabled: true });
    control("start", { difficulty: 13, characterIds: [patient] });
    team("team.set-initiative", { total: 20 }, patient);
    control("begin");
    control("party", { characterIds: [patient] });
    expect(saved(patient).state.action).toEqual(1);
    control("next");
    expect(saved(patient).state).toMatchObject({ action: 3, conditions: [timed] });
    control("next");
    expect(saved(patient).state.conditions).toEqual([{ ...timed, rounds: 1 }]);
    control("end");
    control("set-expiry", { enabled: false });
    const frozen = saved(patient);
    control("pass-round");
    expect(saved(patient)).toEqual(frozen);
    control("set-expiry", { enabled: true });
    control("pass-round");
    expect(saved(patient).state).toMatchObject({ action: 4, conditions: [] });
    const after = saved(patient);
    control("pass-round");
    expect(saved(patient)).toEqual(after);
  });

  it("discards a stale timer without writing an extra revision after healing clears Bleeding", () => {
    const { team, healer, patient, set, act, saved } = table();
    set(patient, {
      health: 1,
      conditions: [{ id: "bleeding", source: "Trap", rounds: 2, stacks: 1 }],
    });
    team("team.control", { operation: "set-expiry", enabled: true });
    act("sheet.heal-target", healer, heal, patient);
    const healed = saved(patient);
    expect(healed.state.conditions).toEqual([]);
    team("team.control", { operation: "pass-round" });
    expect(saved(patient)).toEqual(healed);
  });

  it("respects condition restrictions on campaign attacks and healing", () => {
    const { healer, patient, set, act, saved } = table();
    const effect = { source: "Hex", rounds: 0, stacks: 1 };
    set(patient, {
      health: 1,
      conditions: [
        { ...effect, id: "bleeding" },
        { ...effect, id: "doomed" },
      ],
    });
    set(healer, { conditions: [{ ...effect, id: "incapacitated" }] });
    expect(() => act("sheet.heal-target", healer, heal, patient)).toThrow("requirements");
    expect(() => act("sheet.weapon-attack", healer, swing)).toThrow();
    set(healer, {
      conditions: [
        { ...effect, id: "dazed" },
        { ...effect, id: "hindered", stacks: 2 },
      ],
    });
    const { roll } = act("sheet.weapon-attack", healer, swing);
    expect(roll.detail).toMatch(/Rolled \d+, \d+, \d+/);
    const { healed } = act("sheet.heal-target", healer, heal, patient);
    expect(healed).toBeGreaterThan(0);
    expect(saved(patient).state).toMatchObject({
      health: 1 + healed,
      conditions: [{ ...effect, id: "doomed" }],
    });
  });

  it("recomputes rest choices, enforces limits and cannot skip a required roll", () => {
    const { act, patient, saved } = table();
    const light = { kind: "long", first: "light", second: "light" };
    const initial = saved(patient);
    expect(() => act("sheet.rest", patient, { kind: "quick", before: 99 })).toThrow("unavailable");
    expect(() => act("sheet.rest", patient, { ...light, needsRoll: false })).toThrow("unavailable");
    expect(() => act("sheet.rest-save", patient, { kind: "short" })).toThrow("Might save");
    expect(saved(patient)).toEqual(initial);
    act("sheet.rest", patient, { kind: "short", before: 2, health: 11 });
    expect(saved(patient).state).toMatchObject({ health: 7, rest: 9, stamina: 2 });
    act("sheet.rest", patient, { kind: "short" });
    expect(() => act("sheet.rest", patient, { kind: "short" })).toThrow("unavailable");
    const { roll } = act("sheet.rest-save", patient, light);
    expect(roll.detail).toContain("Long Rest");
    expect(roll).not.toHaveProperty("changes");
    expect(saved(patient).state.recovery?.long).toBe(true);
    expect(() => act("sheet.rest", patient, { kind: "long" })).toThrow("unavailable");
  });

  it("blocks resting during combat and resolves a Death Save on the character’s turn", () => {
    const { act, patient, healer, set, fight, saved } = table();
    expect(() => act("sheet.death-save", patient, {})).toThrow("Death’s Door");
    fight();
    expect(() => act("sheet.rest", patient, { kind: "short" })).toThrow("Finish combat");
    expect(() =>
      act("sheet.rest-save", patient, { kind: "long", first: "light", second: "light" }),
    ).toThrow("Finish combat");
    set(healer, { health: 0, action: 1 });
    set(patient, { health: 0, action: 1 });
    expect(() => act("sheet.death-save", healer, { timing: "reaction" })).toThrow("Wait for");
    expect(() => act("sheet.death-save", patient, { grit: -1 })).toThrow("Grit");
    const before = saved(patient);
    const { roll } = act("sheet.death-save", patient, { grit: 1 });
    expect(roll).toMatchObject({ label: "Death Save" });
    expect(roll).not.toHaveProperty("changes");
    expect(saved(patient)).toMatchObject({
      revision: before.revision + 1,
      state: { grit: before.state.grit - 1 },
    });
  });

  it("restores Stamina when combat or a rest ends", () => {
    const { patient, saved, act, team, set, fight } = table();
    set(patient, { health: 5 });
    fight();
    expect(() => act("sheet.recover-stamina", patient, {})).toThrow("when combat ends");
    team("team.control", { operation: "end" });
    expect(saved(patient).state).toMatchObject({ stamina: 2, health: 5 });
    for (const kind of ["short", "long"]) {
      set(patient, { stamina: 0 });
      act("sheet.rest", patient, { kind });
      expect(saved(patient).state.stamina).toBe(2);
    }
  });

  it("leaves Stamina alone when an encounter ends before its first turn", () => {
    const { patient, saved, team } = table();
    team("team.control", { operation: "start", difficulty: 13, characterIds: [patient] });
    team("team.control", { operation: "end" });
    expect(saved(patient).state.stamina).toBe(0);
  });

  it("refuses to heal a dead target and still heals one on Death's Door", () => {
    const { healer, patient, saved, act, set } = table();
    set(patient, { health: -4, action: 0 });
    expect(() => act("sheet.heal-target", healer, heal, patient)).toThrow("requirements");
    set(patient, { health: -3, action: 1 });
    const { healed } = act("sheet.heal-target", healer, heal, patient);
    expect(saved(patient).state.health).toBe(healed - 3);
  });

  it("requires a Reaction or Held Action outside the actor's turn", () => {
    const { healer, patient, saved, act, set, fight } = table();
    set(patient, { health: 1 });
    fight();
    const turn = "Wait for this character’s turn";
    expect(() => act("sheet.weapon-attack", healer, swing)).toThrow(turn);
    expect(() => act("sheet.heal-target", healer, heal, patient)).toThrow(turn);
    act("sheet.weapon-attack", healer, { ...swing, timing: "reaction" });
    expect(saved(healer).state.action).toBe(3);
    set(healer, { action: 0 });
    act("sheet.weapon-attack", healer, { ...swing, timing: "held" });
    act("sheet.heal-target", healer, { ...heal, timing: "held" }, patient);
    expect(saved(healer).state).toMatchObject({ action: 0, mana: 5 });
    expect(() => act("sheet.weapon-attack", healer, { ...swing, timing: "reaction" })).toThrow(
      "needs 1 AP",
    );
  });

  it("spends the selected initiative benefits on an attack once", () => {
    const { healer, act, fight, encounter } = table();
    fight();
    const encounterId = encounter().teamEncounter?.id;
    const attack = {
      ...swing,
      advantage: -1,
      timing: "reaction",
      benefits: { encounterId, grants: ["first-round-advantage", "inspiration"] },
    };
    const { roll } = act("sheet.weapon-attack", healer, attack);
    expect(roll.detail).toMatch(/^bonus d6: [1-6] · PD 10/);
    expect(roll.expression).toMatch(/^\d+ \+ 4 \+ [1-6] = \d+$/);
    expect(encounter().initiativeBenefitUses?.byParticipant[healer]).toHaveLength(2);
    expect(() => act("sheet.weapon-attack", healer, attack)).toThrow("spent or expired");
  });
});
