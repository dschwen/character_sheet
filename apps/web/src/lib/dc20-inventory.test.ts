import { describe, expect, it } from "vitest";
import {
  loadCampaignSystems,
  parseRulesCharacter,
  proposeCheck,
} from "../../scripts/campaign-rules.mjs";
import {
  checkModifier,
  defaultBuild,
  engine,
  evaluateDc20,
  factsOf,
  inputOf,
  makeDc20Character,
  type Dc20Character,
} from "../test/dc20-rules.mjs";

const rules = loadCampaignSystems().dc20;
const rook = makeDc20Character("Rook", defaultBuild);
type Bag = Dc20Character["state"]["loadout"];
function change(c: Dc20Character, operation: string, id: string, quantity = 1) {
  const state = engine.read<Dc20Character["state"]>(
    "changeGear",
    [operation, id, quantity],
    inputOf(c),
  );
  const next = { ...c, state };
  expect(evaluateDc20(next).validations).toEqual([]);
  return next;
}
function start(c: Dc20Character, choices: Record<string, string>) {
  const { loadout } = engine.read<{ loadout: Bag }>("starterPlan", [choices], inputOf(c));
  return { ...c, state: { ...c.state, loadout } };
}
function attack(c: Dc20Character, item: string, options: object = {}) {
  return engine.read<{
    available: boolean;
    modifier: number;
    weapon: { damage: number; damageType: string };
  }>("weaponAttack", [{ item, defense: 10, ...options }], inputOf(c));
}

describe("DC20 Beta 0.10 equipment and inventory", () => {
  it("offers legal starting choices for all 13 classes", () => {
    const classes = engine.read<{ id: string }[]>("catalog", ["classes"], inputOf(rook));
    expect(classes).toHaveLength(13);
    for (const { id: className } of classes) {
      const c = makeDc20Character(className, {
        ...defaultBuild,
        className,
        ...(className === "Cleric"
          ? {
              order: {
                divineDamage: "Radiant",
                first: { domain: "life" },
                second: { domain: "knowledge" },
              },
              spells: ["heal", "mass-heal", "bless", "light"].map((id) => "dc20.spell." + id),
            }
          : {}),
      });
      expect(evaluateDc20(c).validations).toEqual([]);
      expect(c.build).not.toHaveProperty("equipment");
      expect(c.state.loadout.inventory).toHaveLength(5);
      expect(c.state.loadout.held).toHaveLength(2);
    }
  });
  it("limits heavy starting gear by discipline and pact without restricting later acquisitions", () => {
    const startingIds = (className: string, choices: object) => {
      const c = makeDc20Character("Rook", { ...defaultBuild, className, ...choices });
      return engine.read<{ id: string }[]>("startingGear", [], inputOf(c)).map((item) => item.id);
    };
    const trained = startingIds("Spellblade", { disciplines: ["warrior", "blink-blade"] });
    expect(trained).toContain("tower-shield");
    expect(trained).toContain("fortified-heavy");
    expect(startingIds("Spellblade", { disciplines: ["acolyte", "blink-blade"] })).not.toContain(
      "tower-shield",
    );
    const armored = startingIds("Warlock", { pact: "armor" });
    expect(armored).toContain("defensive-heavy");
    expect(armored).not.toContain("short-sword");
    const armed = startingIds("Warlock", { pact: "weapon" });
    expect(armed).toContain("short-sword");
    expect(armed).not.toContain("defensive-heavy");
    const wizard = makeDc20Character("Wizard", { ...defaultBuild, className: "Wizard" });
    expect(change(wizard, "add", "tower-shield").state.loadout.inventory).toContainEqual({
      id: "tower-shield",
      quantity: 1,
    });
  });
  it("supports the complete example catalog and rejects invalid or overfilled stacks", () => {
    const catalog = engine.read<{ id: string }[]>("equipmentCatalog");
    expect(new Set(catalog.map((item) => item.id)).size).toBe(96);
    const inventory = catalog.map(({ id }) => ({ id, quantity: 999 }));
    const full = {
      ...rook,
      state: { ...rook.state, loadout: { ...rook.state.loadout, inventory } },
    };
    expect(evaluateDc20(full).validations).toEqual([]);
    expect(() => change(full, "add", "longbow")).toThrow();
    for (const amount of [0, -1, 0.5, 1000])
      expect(() => change(rook, "add", "orb", amount)).toThrow();
    expect(() => change(rook, "add", "not-gear")).toThrow();
    expect(() => change(rook, "remove", "buckler")).toThrow();
    expect(() => change(rook, "remove", "defensive")).toThrow();
  });
  it("rejects malformed saves, unowned equipment, duplicate rows and impossible hands", () => {
    const bag = rook.state.loadout;
    for (const loadout of [
      null,
      {},
      { ...bag, armor: "club" },
      { ...bag, armor: "buckler" },
      { ...bag, held: ["orb"] },
      { ...bag, held: ["defensive"] },
      { ...bag, held: ["short-sword", "short-sword"] },
      { ...bag, held: ["longbow", "buckler"] },
      { ...bag, inventory: [...bag.inventory, null] },
      { ...bag, inventory: [...bag.inventory, ...bag.inventory] },
      { ...bag, inventory: [...bag.inventory, { id: "club", quantity: 1, precision: 99 }] },
      { ...bag, inventory: [...bag.inventory, { id: "imaginary", quantity: 1 }] },
      { ...bag, inventory: [...bag.inventory, { id: "orb", quantity: -2 }] },
    ]) {
      expect(() =>
        parseRulesCharacter(rules, { ...rook, state: { ...rook.state, loadout } }),
      ).toThrow("Check inventory");
    }
    expect(() =>
      parseRulesCharacter(rules, { ...rook, build: { ...rook.build, equipment: {} } }),
    ).toThrow("Check inventory");
  });
  it("merges duplicates, counts both copies when held and preserves an empty bag across edits", () => {
    let c = start(rook, { "arsenal-2": "short-sword" });
    expect(c.state.loadout.held).toEqual(["short-sword", "short-sword"]);
    expect(factsOf(c).precision).toBe(12);
    expect(() => change(c, "remove", "short-sword")).toThrow();
    c = change(c, "stow", "short-sword");
    c = change(c, "remove", "short-sword");
    expect(attack(c, "short-sword").available).toBe(true);
    c = change(change(c, "stow", "short-sword"), "doff", "defensive");
    for (const { id, quantity } of c.state.loadout.inventory) c = change(c, "remove", id, quantity);
    expect(makeDc20Character("New name", c.build, c).state.loadout).toEqual({
      armor: "",
      held: [],
      inventory: [],
    });
  });
  it("applies a single shield, lets the player switch benefits, and combines gear with conditions", () => {
    const c = start(rook, {
      "arsenal-1": "tower-shield",
      "arsenal-2": "round-shield",
      armor: "deflecting-heavy",
    });
    expect(factsOf(c)).toMatchObject({ precision: 14, area: 14, speed: 3 });
    const changed = change(c, "prefer", "round-shield");
    expect(factsOf(changed)).toMatchObject({ precision: 12, area: 13, speed: 4 });
    const state = engine.read<Dc20Character["state"]>(
      "addCondition",
      [{ id: "impaired", rounds: 1, source: "", stacks: 1 }],
      inputOf(c),
    );
    expect(proposeCheck(rules, { ...c, state }, "agility-check")).toMatchObject({
      keep: "lowest",
      request: { diceCount: 4 },
    });
  });
  it("requires focus training and both hands for a two-handed focus", () => {
    const wizard = makeDc20Character("Wizard", { ...defaultBuild, className: "Wizard" });
    const grimoire = start(wizard, { "arsenal-1": "grimoire" });
    expect(grimoire.state.loadout.held).toEqual(["grimoire"]);
    expect(() => change(grimoire, "hold", "totem")).toThrow();
    expect(checkModifier(grimoire, "spell")).toBe(5);
    const untrained = makeDc20Character("Fighter", defaultBuild, grimoire);
    expect(checkModifier(untrained, "spell")).toBe(4);
  });
  it("resolves versatile grips, Grasp, two-handed weapons and multi-faceted damage", () => {
    const c = start(rook, { "arsenal-1": "longsword" });
    expect(attack(c, "longsword", { twoHands: true })).toMatchObject({
      available: true,
      modifier: 6,
    });
    const blocked = start(c, { "arsenal-1": "longsword", "arsenal-2": "round-shield" });
    expect(attack(blocked, "longsword", { twoHands: true }).available).toBe(false);
    expect(attack(c, "longbow").available).toBe(false);
    const polearm = start(rook, { "arsenal-1": "halberd" });
    expect(attack(polearm, "halberd", { damageType: "piercing" })).toMatchObject({
      available: true,
      weapon: { damage: 1, damageType: "piercing" },
    });
    expect(attack(polearm, "halberd", { damageType: "fire" }).available).toBe(false);
    expect(attack(polearm, "halberd", { twoHands: true }).available).toBe(false);
    expect(
      attack(start(rook, { "arsenal-1": "heavy-crossbow" }), "heavy-crossbow").weapon.damage,
    ).toBe(3);
  });
});
