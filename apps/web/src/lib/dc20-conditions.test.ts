import { describe, expect, it } from "vitest";
import {
  loadCampaignSystems,
  parseRulesCharacter,
  proposeCheck,
} from "../../scripts/campaign-rules.mjs";
import {
  defaultBuild,
  engine,
  evaluateDc20,
  factsOf,
  inputOf,
  makeDc20Character,
  updateChanges,
  type Dc20Character,
} from "../test/dc20-rules.mjs";
import { withInitiativeGrants } from "../../../../packages/system-workflows/initiative-benefits.mjs";

const rules = loadCampaignSystems().dc20;
const rook = makeDc20Character("Rook", defaultBuild);
const condition = (id: string, stacks = 1, rounds = 0, source = "") => ({
  id,
  stacks,
  rounds,
  source,
});
function change(character: Dc20Character, rule: string, ...args: unknown[]): Dc20Character {
  const state = engine.read<Dc20Character["state"]>(rule, args, inputOf(character));
  const next = { ...character, state };
  expect(evaluateDc20(next).validations).toEqual([]);
  return next;
}
function apply(...entries: ReturnType<typeof condition>[]) {
  return entries.reduce((c, entry) => change(c, "addCondition", entry), rook);
}
describe("DC20 Beta 0.10 conditions, pp. 142–145", () => {
  it("defines each condition once and rejects malformed saved instances", () => {
    const catalog = engine.read<{ id: string; mode: string }[]>("conditionCatalog");
    expect(new Set(catalog.map((row) => row.id)).size).toBe(28);
    for (const entry of catalog) {
      const c = apply(condition(entry.id));
      const addAgain = () => change(c, "addCondition", condition(entry.id));
      if (entry.mode === "single") expect(addAgain).toThrow();
      else expect(addAgain().state.conditions).toHaveLength(2);
    }
    for (const conditions of [
      null,
      {},
      [null],
      [condition("imaginary")],
      [condition("dazed", 0)],
      [condition("dazed", 1, 0.5)],
      [condition("immobilized", 2)],
      [condition("blinded"), condition("blinded")],
      [condition("slowed", 1, -1)],
    ]) {
      const input = { ...rook, state: { ...rook.state, conditions } };
      expect(() => parseRulesCharacter(rules, input)).toThrow("Check condition");
    }
  });
  it("counts overlapping sources once, with independent duration and removal", () => {
    const c = apply(
      condition("restrained", 1, 1, "Net"),
      condition("restrained", 1, 2, "Vines"),
      condition("hindered", 2),
    );
    expect(factsOf(c).speed).toBe(0);
    expect(proposeCheck(rules, c, "agility-save")).toMatchObject({
      keep: "lowest",
      request: { diceCount: 2 },
    });
    expect(proposeCheck(rules, c, "attack")).toMatchObject({
      keep: "lowest",
      request: { diceCount: 4 },
    });
    const later = change(c, "passConditionRound");
    expect(later.state.conditions).toEqual([
      condition("restrained", 1, 1, "Vines"),
      condition("hindered", 2),
    ]);
    const clear = change(later, "passConditionRound");
    expect(factsOf(clear).speed).toBe(factsOf(rook).speed);
    expect(change(clear, "removeCondition", 0, true).state.conditions).toEqual([
      condition("hindered"),
    ]);
  });
  it("applies Exhaustion to roll modifiers and defenses and carries it through editing", () => {
    const c = apply(condition("exhaustion", 2), condition("stunned", 1));
    expect(factsOf(c)).toMatchObject({ saveDc: 12, speed: 3 });
    for (const check of evaluateDc20(rook).checks)
      expect(proposeCheck(rules, c, check.id)).toMatchObject({ modifier: check.modifier - 2 });
    expect(c.state.action).toBe(3);
    expect(makeDc20Character("Edited", defaultBuild, c).state).toEqual(c.state);
    expect(updateChanges(c, "refresh-action-points")).toEqual({ action: 3 });
  });
  it("combines physical and mental disadvantages with situational modifiers and grants", () => {
    const c = apply(
      condition("dazed", 2),
      condition("weakened"),
      condition("disoriented", 3),
      condition("impaired"),
    );
    for (const [id, count] of [
      ["spell", 2],
      ["medicine", 2],
      ["athletics", 1],
      ["might-save", 1],
      ["charisma-save", 3],
      ["martial", 1],
    ] as const) {
      expect(proposeCheck(rules, c, id)).toMatchObject({
        keep: "lowest",
        request: { diceCount: count + 1 },
      });
    }
    const roll = proposeCheck(rules, c, "spell", 1);
    if (!roll) throw new Error("Missing check");
    expect(
      withInitiativeGrants(roll, [
        {
          id: "adv",
          label: "Advantage",
          trigger: "success",
          duration: "first-round",
          effect: { type: "advantage", amount: 1 },
        },
      ]).proposal.request.diceCount,
    ).toBe(1);
  });
  it("keeps spent AP across a temporary reduction below zero until the next refresh", () => {
    const spent = change(rook, "applyResourceChanges", { action: 0 });
    const stunned = change(spent, "addCondition", condition("stunned", 2, 1));
    expect(stunned.state.action).toBe(0);
    const edited = makeDc20Character("Edited", defaultBuild, stunned);
    const released = change(edited, "passConditionRound");
    expect(released.state.action).toBe(0);
    expect(released.state.actionDeficit).toBeUndefined();
    const refreshed = change(
      stunned,
      "applyResourceChanges",
      updateChanges(stunned, "refresh-action-points"),
    );
    expect(refreshed.state.action).toBe(2);
    expect(change(refreshed, "passConditionRound").state.action).toBe(4);
    expect(() =>
      parseRulesCharacter(rules, { ...spent, state: { ...spent.state, actionDeficit: 1 } }),
    ).toThrow("Check spent");
  });
  it("suspends conditions while petrified and blocks new ones", () => {
    const stone = apply(condition("burning", 3, 2), condition("petrified", 1, 1));
    expect(engine.read("turnDamage", [], inputOf(stone))).toBe(0);
    expect(() => change(stone, "addCondition", condition("dazed"))).toThrow();
    const released = change(stone, "passConditionRound");
    expect(released.state.conditions).toEqual([condition("burning", 3, 2)]);
    expect(change(released, "takeTurnDamage").state.health).toBe(8);
  });
  it("handles healing, Doomed, Bleeding and a Long Rest atomically", () => {
    const c = apply(condition("doomed", 2), condition("bleeding", 2), condition("burning"));
    expect(c.state.health).toBe(9);
    expect(factsOf(c).maximumHealth).toBe(9);
    const injured = change(c, "takeTurnDamage");
    expect(injured.state.health).toBe(6);
    expect(updateChanges(injured, "heal-from-rest")).toBeUndefined();
    const healed = change(injured, "applyResourceChanges", { health: 7 });
    expect(healed.state.conditions).toEqual([condition("doomed", 2), condition("burning")]);
    const rested = change(
      healed,
      "applyResourceChanges",
      updateChanges(healed, "finish-long-rest"),
    );
    expect(rested.state.conditions).toEqual([condition("burning")]);
    expect(factsOf(rested).maximumHealth).toBe(11);
  });
});
