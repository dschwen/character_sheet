import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { evaluateSheet, proposeSheetAction } from "../../../../packages/system-workflows/sheet.mjs";
import {
  campaignCommandDefinitions,
  runCampaignCommand,
} from "../../scripts/campaign-commands.mjs";
import { loadEncounter } from "../../scripts/campaign-encounters.mjs";
import { loadCampaignSystems, writeCampaignPin } from "../../scripts/campaign-rules.mjs";
import { openDatabase } from "../../scripts/campaign-server.mjs";
import { installedSystem, type SystemCharacter, type SystemRules } from "./system-packages.mjs";

const current = installedSystem("dc20").rules();
const { defaults } = current.creation;
const cleric = { ...defaults, className: "Cleric" };
const equipment = current.creation.groups.equipment?.defaults;
const spells = ["heal", "mass-heal", "bless", "light"].map((id) => "dc20.spell." + id);

type Character = SystemCharacter;

function modifier(character: Character, id: string) {
  const action = current.sheetDefinition.actions[id];
  if (!action) throw new Error("Missing action " + id);
  const view = evaluateSheet(current.sheetDefinition, current.sheetInputs(character));
  const proposal = proposeSheetAction(view, action);
  return proposal?.type === "roll" ? proposal.modifier : undefined;
}

describe("DC20 Adept skills", () => {
  const skills = ["Athletics", "Awareness"];

  it("costs three points in total and adds +4", () => {
    const character = current.makeCharacter("Rook", {
      ...defaults,
      skills,
      adeptSkills: ["Athletics"],
    });
    expect(modifier(character, "athletics")).toBe(7);
    expect(modifier(character, "awareness")).toBe(5);
    expect(modifier(character, "stealth")).toBe(1);
    expect(current.schema.parse(character)).toEqual(character);
    expect(installedSystem("dc20").rules("9").schema.safeParse(character).success).toBe(false);
  });

  it("enforces the skill budget and requires mastery first", () => {
    const character = current.makeCharacter("Rook", { ...defaults, skills });
    const accepts = (build: object) =>
      current.schema.safeParse({
        ...character,
        build: { ...character.build, ...build },
      }).success;
    expect(accepts({ adeptSkills: ["Athletics"], skillConversions: 1 })).toBe(true);
    expect(accepts({ adeptSkills: ["Athletics"], skillConversions: 2 })).toBe(false);
    expect(accepts({ adeptSkills: ["Athletics", "Awareness"] })).toBe(false);
    expect(accepts({ adeptSkills: ["Stealth"] })).toBe(false);
    expect(accepts({ skills: [], adeptSkills: ["Stealth"] })).toBe(false);
    expect(
      current.makeCharacter("Rook", { ...defaults, skills: [], adeptSkills: ["Athletics"] }).build,
    ).not.toHaveProperty("adeptSkills");
  });

  it("counts the Knowledge domain's Skill Points", () => {
    const build = {
      ...cleric,
      skills: ["Athletics", "Awareness", "Insight", "Medicine"],
      adeptSkills: ["Medicine"],
    };
    const order = {
      divineDamage: "Radiant",
      first: { domain: "knowledge" },
      second: { domain: "life" },
    };
    expect(() => current.makeCharacter("Aster", build)).toThrow("skill budget");
    expect(current.makeCharacter("Aster", { ...build, order }).build.adeptSkills).toEqual([
      "Medicine",
    ]);
  });
});

describe("DC20 build edits", () => {
  it("keeps spent points when a maximum changes", () => {
    const aster = current.makeCharacter("Aster", cleric);
    const champion = current.makeCharacter("Aster", defaults, aster);
    expect(champion.state).toMatchObject({ stamina: 2, mana: 0 });
    const spent = { ...champion, state: { ...champion.state, stamina: 1, health: 5 } };
    const back = current.makeCharacter("Aster", cleric, spent);
    expect(back.state).toMatchObject({ mana: 6, stamina: 0 });
    const dying = { ...champion, state: { ...champion.state, health: 1 } };
    expect(current.makeCharacter("Aster", cleric, dying).state.health).toBe(1);
    const down = { ...champion, state: { ...champion.state, health: -2 } };
    expect(current.makeCharacter("Aster", cleric, down).state.health).toBe(-2);
  });
});

function table() {
  const db = openDatabase(":memory:");
  const { dc20: rules } = loadCampaignSystems() as unknown as { dc20: SystemRules };
  const definitions = campaignCommandDefinitions(rules);
  const user = { id: randomUUID(), name: "Morgan" };
  const campaignId = randomUUID();
  db.prepare("INSERT INTO users VALUES (?,?,?)").run(user.id, user.name, "key");
  db.prepare("INSERT INTO campaigns VALUES (?,?)").run(campaignId, "Grove");
  writeCampaignPin(db, campaignId, rules);
  db.prepare("INSERT INTO members VALUES (?,?,'gm')").run(campaignId, user.id);
  const healer = current.makeCharacter("Aster", {
    ...cleric,
    spells,
    equipment,
  });
  const patient = current.makeCharacter("Rook", defaults);
  patient.state = { ...patient.state, health: -4, stamina: 0 };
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

describe("DC20 campaign corrections", () => {
  const swing = { slot: "first", defense: 10, advantage: 0 };
  const heal = { cast: 1, eligibleConfirmed: true };

  it("restores Stamina when combat or a rest ends", () => {
    const { patient, saved, act, team, set, fight } = table();
    set(patient, { health: 5 });
    fight();
    expect(() => act("sheet.recover-stamina", patient, {})).toThrow("when combat ends");
    team("team.control", { operation: "end" });
    expect(saved(patient).state).toMatchObject({ stamina: 2, health: 5 });
    for (const action of ["recover-stamina", "finish-long-rest"]) {
      set(patient, { stamina: 0 });
      act("sheet." + action, patient, {});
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
    expect(() => act("sheet.heal-target", healer, heal, patient)).toThrow("requirements");
    set(patient, { health: -3 });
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
