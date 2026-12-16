import { describe, expect, it } from "vitest";
import { resolveCheckRoll } from "../../../../packages/system-workflows/check-roll.mjs";
import {
  buildIssues,
  checkModifier,
  defaultBuild,
  evaluateDc20,
  factsOf,
  makeDc20Character,
  engine,
  inputOf,
  updateChanges,
  validationCodes,
  type Dc20Character,
} from "../test/dc20-rules.mjs";

const spells = ["heal", "mass-heal", "bless", "light"].map((id) => `dc20.spell.${id}`);
const lifeAndPeace = {
  divineDamage: "Radiant",
  first: { domain: "life" },
  second: { domain: "peace", maneuver: "parry" },
};
const cleric = { ...defaultBuild, className: "Cleric", spells, order: lifeAndPeace };
const kit = {
  arsenal: { first: "short-sword", second: "orb", third: "buckler" },
  armor: "defensive",
  tools: "herbalist",
  held: ["first", "second"],
};
const champion = {
  ...defaultBuild,
  method: "standard",
  attributes: { Might: 3, Agility: 1, Intelligence: 0, Charisma: 0 },
  skills: ["Athletics"],
  skillConversions: 1,
  tradeConversions: 1,
};
const withBuild = (character: Dc20Character, build: object) =>
  validationCodes({ ...character, build: { ...character.build, ...build } });

describe("DC20 Beta 0.10 on the shared engine", () => {
  it("uses the class table and core formulas for a starting Champion", () => {
    const rook = makeDc20Character("Rook", champion);
    expect(factsOf(rook)).toMatchObject({
      prime: 3,
      combatMastery: 1,
      combatCheck: 4,
      maximumHealth: 11,
      precision: 10,
      area: 12,
      deathThreshold: -4,
      initiative: 2,
      saveDc: 14,
    });
    expect(rook.state).toEqual({ health: 11, action: 4, stamina: 2, mana: 0, grit: 2, rest: 11 });
    expect(validationCodes(rook)).toEqual([]);
  });

  it("rejects invalid allocations and resource values", () => {
    const rook = makeDc20Character("Rook", champion);
    expect(withBuild(rook, { attributes: { ...champion.attributes, Might: 2 } })).toContain(
      "DC20_BUILD",
    );
    expect(withBuild(rook, { skills: ["Athletics", "Athletics"] })).toContain("DC20_BUILD");
    expect(withBuild(rook, { attributes: { ...champion.attributes, Might: 2.5 } })).toContain(
      "DC20_BUILD",
    );
    expect(validationCodes({ ...rook, state: { ...rook.state, stamina: 3 } })).toEqual([
      "DC20_RESOURCE",
    ]);
  });

  it("keeps the appropriate d20 with stacked advantage or disadvantage", () => {
    const rook = makeDc20Character("Rook", champion);
    const attack = evaluateDc20(rook).checks.find(({ id }) => id === "attack");
    if (!attack) throw new Error("DC20 needs an Attack check.");
    const roll = (keep: "highest" | "lowest", dice: number[]) =>
      resolveCheckRoll({ ...attack, request: { diceCount: 3, diceSize: 20 }, keep }, dice);
    expect(roll("highest", [3, 20, 4])).toEqual({ kept: 20, total: 24, critical: "success" });
    expect(roll("lowest", [1, 20, 4])).toEqual({ kept: 1, total: 5, critical: "failure" });
  });

  it("charges three points for Adept trades and one per language rank", () => {
    const trained = {
      ...champion,
      trades: [{ name: "Blacksmithing", rank: 2 }],
      languages: [{ name: "Draconic", rank: 2 }],
    };
    const rook = makeDc20Character("Rook", trained);
    expect(engine.read("unspent", [], inputOf(rook))).toMatchObject({
      trades: expect.stringMatching(/^1 /) as unknown,
      languages: expect.stringMatching(/^2 /) as unknown,
    });
    expect(buildIssues({ ...trained, tradeConversions: 3 })).not.toEqual([]);
  });

  it("spends a Rest Point and heals together within the package limits", () => {
    const rook = makeDc20Character("Rook", champion);
    const heal = (health: number, rest: number) =>
      updateChanges({ ...rook, state: { ...rook.state, health, rest } }, "heal-from-rest");
    expect(heal(8, 1)).toEqual({ health: 9, rest: 0 });
    expect(heal(11, 1)).toBeUndefined();
    expect(heal(8, 0)).toBeUndefined();
    expect(heal(-4, 1)).toBeUndefined();
  });
});

describe("DC20 Adept skills", () => {
  const skills = ["Athletics", "Awareness"];

  it("costs three points in total and adds +4", () => {
    const rook = makeDc20Character("Rook", { ...defaultBuild, skills, adeptSkills: ["Athletics"] });
    expect(checkModifier(rook, "athletics")).toBe(7);
    expect(checkModifier(rook, "awareness")).toBe(5);
    expect(checkModifier(rook, "stealth")).toBe(1);
    expect(validationCodes(rook)).toEqual([]);
  });

  it("enforces the skill budget and requires mastery first", () => {
    const accepts = (build: object) => buildIssues({ ...defaultBuild, skills, ...build }).length;
    expect(accepts({ adeptSkills: ["Athletics"], skillConversions: 1 })).toBe(0);
    expect(accepts({ adeptSkills: ["Athletics"], skillConversions: 2 })).not.toBe(0);
    expect(accepts({ adeptSkills: ["Athletics", "Awareness"] })).not.toBe(0);
    expect(accepts({ adeptSkills: ["Stealth"] })).not.toBe(0);
    expect(accepts({ skills: [], adeptSkills: ["Stealth"] })).not.toBe(0);
  });

  it("counts the Knowledge domain's Skill Points", () => {
    const build = {
      ...cleric,
      skills: ["Athletics", "Awareness", "Insight", "Medicine"],
      adeptSkills: ["Medicine"],
    };
    expect(() => makeDc20Character("Aster", build)).toThrow("skill");
    const knowledge = {
      ...lifeAndPeace,
      first: { domain: "knowledge" },
      second: { domain: "life" },
    };
    expect(makeDc20Character("Aster", { ...build, order: knowledge }).build.adeptSkills).toEqual([
      "Medicine",
    ]);
  });
});

describe("DC20 build edits", () => {
  it("keeps spent points when a maximum changes", () => {
    const aster = makeDc20Character("Aster", cleric);
    const fighter = makeDc20Character("Aster", defaultBuild, aster);
    expect(fighter.state).toMatchObject({ stamina: 2, mana: 0 });
    const spent = { ...fighter, state: { ...fighter.state, stamina: 1, health: 5 } };
    expect(makeDc20Character("Aster", cleric, spent).state).toMatchObject({
      mana: 6,
      stamina: 0,
    });
    const dying = { ...fighter, state: { ...fighter.state, health: 1 } };
    expect(makeDc20Character("Aster", cleric, dying).state.health).toBe(1);
    const down = { ...fighter, state: { ...fighter.state, health: -2 } };
    expect(makeDc20Character("Aster", cleric, down).state.health).toBe(-2);
  });
});

describe("DC20 equipment", () => {
  // Without the Peace domain, a Cleric has no heavy gear.
  const order = {
    divineDamage: "Radiant",
    first: { domain: "knowledge" },
    second: { domain: "life" },
  };
  const aster = makeDc20Character("Aster", { ...cleric, order, equipment: kit });

  it("derives defenses and Spell Checks from armor and the held slots", () => {
    expect(factsOf(aster)).toMatchObject({ precision: 12, area: 13 });
    expect(checkModifier(aster, "spell")).toBe(5);
    const switched = makeDc20Character(
      "Aster",
      { ...cleric, order, equipment: { ...kit, held: ["first", "third"] } },
      aster,
    );
    expect(factsOf(switched).precision).toBe(13);
    expect(checkModifier(switched, "spell")).toBe(4);
  });

  it("rejects invalid gear and duplicate held slots", () => {
    for (const equipment of [
      { ...kit, armor: "orb" },
      { ...kit, held: ["first", "first"] },
      { ...kit, arsenal: { ...kit.arsenal, third: "tower-shield" } },
    ])
      expect(withBuild(aster, { equipment })).toContain("DC20_BUILD");
  });

  it("spends one AP and computes Impact, critical hits, and critical misses", () => {
    const request = { slot: "first", defense: 13, advantage: 1 };
    const propose = (character: Dc20Character, input: object) =>
      engine.read<{ available: boolean; changes: object; defense: number }>(
        "weaponAttack",
        [input],
        inputOf(character),
      );
    const proposal = propose(aster, request);
    expect(proposal).toMatchObject({ available: true, changes: { action: 3 } });
    const detail = (dice: number[], defense = 13) =>
      engine.read<{ detail: string }>(
        "rolledAttack",
        [{ ...proposal, defense }, dice],
        inputOf(aster),
      ).detail;
    expect(detail([8, 9])).toContain("Hit · 1 slashing damage");
    expect(detail([8, 14])).toContain("Heavy hit · 3 slashing damage");
    expect(detail([8, 20])).toContain("Critical hit · 6 slashing damage");
    expect(detail([8, 20], 99)).toContain("Critical hit · 3 slashing damage");
    expect(detail([1, 1], 1)).toContain("Critical miss");
    expect(propose(aster, { ...request, slot: "third" }).available).toBe(false);
    expect(propose({ ...aster, state: { ...aster.state, action: 0 } }, request).available).toBe(
      false,
    );
  });
});

describe("DC20 Cleric Order", () => {
  const magic = {
    divineDamage: "Radiant",
    first: { domain: "magic", tag: "Fire", spell: "dc20.spell.fireball" },
    second: { domain: "magic", tag: "Healing", spell: "dc20.spell.heal" },
  };
  const known = ["mass-heal", "bless", "light", "fire-bolt"].map((id) => "dc20.spell." + id);

  it("learns two distinct tagged spells from repeatable Magic domains and preserves spent Mana", () => {
    const older = makeDc20Character("Aster", cleric);
    older.state.mana = 4;
    const aster = makeDc20Character("Aster", { ...cleric, spells: known, order: magic }, older);
    expect(evaluateDc20(aster).resources.find(({ id }) => id === "mana")?.max).toBe(8);
    expect(aster.state.mana).toBe(6);
    expect(updateChanges(aster, "finish-long-rest")).toMatchObject({ mana: 8 });
    for (const build of [
      { spells: [...known.slice(0, 3), "dc20.spell.heal"] },
      { order: { ...magic, second: { ...magic.second, spell: "dc20.spell.light" } } },
      { order: { ...magic, first: { domain: "life" }, second: { domain: "life" } } },
      { order: { ...magic, divineDamage: "True" } },
    ])
      expect(withBuild(aster, build)).toContain("DC20_BUILD");
  });

  it("gives Peace the heavy gear options and validates maneuvers by domain", () => {
    const order = {
      divineDamage: "Fire",
      first: { domain: "war", maneuver: "cleave" },
      second: { domain: "peace", maneuver: "parry" },
    };
    const aster = makeDc20Character("Aster", {
      ...cleric,
      order,
      equipment: {
        ...kit,
        armor: "deflecting-heavy",
        arsenal: { ...kit.arsenal, third: "tower-shield" },
        held: ["first", "third"],
      },
    });
    expect(factsOf(aster)).toMatchObject({ precision: 15, area: 14, speed: 3 });
    expect(withBuild(aster, { order: { ...order, second: { domain: "life" } } })).toContain(
      "DC20_BUILD",
    );
    expect(
      withBuild(aster, { order: { ...order, second: { domain: "peace", maneuver: "cleave" } } }),
    ).toContain("DC20_BUILD");
  });

  it("adds Knowledge skill points and removes the Adept limit cost for Knowledge Trades", () => {
    const aster = makeDc20Character("Aster", {
      ...cleric,
      skills: ["Athletics", "Awareness", "Insight", "Investigation", "Medicine", "Survival"],
      trades: [
        { name: "Arcana", rank: 2 },
        { name: "History", rank: 1 },
      ],
      order: {
        divineDamage: "Radiant",
        first: { domain: "knowledge" },
        second: { domain: "life" },
      },
    });
    expect(aster.build.skills).toHaveLength(6);
    expect(
      withBuild(aster, {
        trades: [
          { name: "Blacksmithing", rank: 2 },
          { name: "History", rank: 1 },
        ],
      }),
    ).toContain("DC20_BUILD");
  });
});

describe("DC20 healing spells", () => {
  const angel = makeDc20Character("Angel", cleric);
  const river = makeDc20Character("River", defaultBuild);
  const health = (character: Dc20Character, value: number) => ({
    ...character,
    state: { ...character.state, health: value },
  });
  interface Cast {
    available: boolean;
    changes: Record<string, number>;
  }
  const cast = (action: string, caster: Dc20Character, targets: Dc20Character[]) =>
    engine.read<Cast>(
      "healingCast",
      [
        {
          action,
          prepaid: [],
          targets: targets.map((target) => engine.read("healingTarget", [action], inputOf(target))),
        },
      ],
      inputOf(caster),
    );
  const outcome = (proposal: Cast, caster: Dc20Character, die: number) =>
    engine.read<{ total: number; detail: string; targets: { health: number }[] }>(
      "healingOutcome",
      [proposal, [die], []],
      inputOf(caster),
    );
  const heal = (die: number, action = 4, wounds = 0) => {
    const caster = { ...angel, state: { ...angel.state, action } };
    const proposal = cast("sheet.heal-target", caster, [health(river, wounds)]);
    if (!proposal.available) return undefined;
    const result = outcome(proposal, caster, die);
    const [target] = result.targets;
    return { ...result, cost: proposal.changes, healing: (target?.health ?? 0) - wounds };
  };

  // The Cleric's kit holds an orb, so the Spell Check is +5.
  it("spends AP and MP using the base cast and resolves the Spell Check outcomes", () => {
    expect(heal(1)).toMatchObject({ cost: { action: 3, mana: 5 }, healing: 2 });
    expect(heal(10)).toMatchObject({ total: 15, healing: 3 });
    expect(heal(15)).toMatchObject({ total: 20, healing: 4 });
    expect(heal(20)).toMatchObject({ total: 25, healing: 7 });
    expect(heal(20)?.detail).toContain("Critical success");
  });

  it("caps healing and rejects insufficient points or a target already at full HP", () => {
    const full = river.state.health ?? 0;
    expect(heal(20, 4, full - 1)?.healing).toBe(1);
    expect(heal(20, 0)).toBeUndefined();
    expect(heal(20, 4, full)).toBeUndefined();
    expect(heal(20, 4, -11)).toBeUndefined();
  });

  it("rolls Mass Heal once for all targets and caps each target independently", () => {
    const full = river.state.health ?? 0;
    const targets = [health(river, 1), health(river, full - 1)];
    const proposal = cast("sheet.mass-heal", angel, targets);
    expect(proposal).toMatchObject({ available: true, changes: { action: 2, mana: 5 } });
    expect(outcome(proposal, angel, 20)).toMatchObject({
      total: 25,
      targets: [{ health: 5 }, { health: full }],
    });
    const single = cast("sheet.mass-heal", angel, [health(river, 1)]);
    expect(outcome(single, angel, 1).targets).toEqual([{ health: 2 }]);
  });
});
