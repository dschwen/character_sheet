import { describe, expect, it } from "vitest";
import {
  defaultBuild,
  engine,
  evaluateDc20,
  inputOf,
  makeDc20Character,
  restPlan,
  validationCodes,
  type Dc20Character,
} from "../test/dc20-rules.mjs";

const rook = makeDc20Character("Rook", defaultBuild);
type State = Dc20Character["state"];
function apply(character: Dc20Character, changes: Partial<State>) {
  const state = engine.read<State>("applyResourceChanges", [changes], inputOf(character));
  const next = { ...character, state };
  expect(evaluateDc20(next).validations).toEqual([]);
  return next;
}
function rest(character: Dc20Character, kind: string, options: object = {}) {
  const plan = restPlan(character, kind, options);
  expect(plan.problem).toBe("");
  expect(plan.needsRoll).toBe(false);
  return apply(character, plan.changes);
}
function roll(character: Dc20Character, name: "Death" | "Rest", options: object, dice: number[]) {
  const input = inputOf(character);
  const proposal = engine.read<{ available: boolean; dice: { diceCount: number } }>(
    name === "Death" ? "deathSave" : "restRoll",
    [options],
    input,
  );
  expect(proposal.available).toBe(true);
  expect(proposal.dice.diceCount).toBe(dice.length);
  const result = engine.read<{ changes: Partial<State> }>("local" + name, [proposal, dice], input);
  expect(engine.read(name.toLowerCase() + "Outcome", [proposal, dice, []], input)).toEqual(result);
  return apply(character, result.changes);
}
function condition(id: string, stacks = 1, source = "") {
  return { id, stacks, source, rounds: 0 };
}
describe("DC20 injury and Death’s Door", () => {
  it("absorbs damage first, applies the AP limit once and preserves actions spent", () => {
    const start = apply(rook, { temp: 3, health: 2, action: 2 });
    const hit = (c: Dc20Character, n: number) =>
      apply(c, engine.read("damageChanges", [n], inputOf(c)));
    const protectedPc = hit(start, 2);
    expect(protectedPc.state).toMatchObject({ health: 2, temp: 1 });
    const down = hit(protectedPc, 3);
    expect(down.state).toMatchObject({
      health: 0,
      temp: 0,
      action: 0,
      actionDeficit: 1,
      conditions: [condition("exhaustion", 1, "Death’s Door")],
    });
    const hurt = hit(down, 1);
    expect(hurt.state.conditions).toEqual(down.state.conditions);
    const up = apply(hurt, { health: 1 });
    expect(up.state.action).toBe(2);
    expect(up.state.actionDeficit).toBeUndefined();
    expect(apply(up, { health: 0 }).state.conditions).toHaveLength(2);
    expect(hit(down, 12).state.health).toBe(-4);
  });
  it("uses base HP for bloodied thresholds and prevents healing or resting at six Exhaustion", () => {
    const doomed = apply(rook, { conditions: [condition("doomed", 2)], health: 5 });
    expect(engine.read("lifeStatus", [], inputOf(doomed))).toBe("Bloodied");
    const dead = apply(doomed, { conditions: [condition("exhaustion", 6)] });
    expect(dead.state.action).toBe(0);
    expect(engine.read("lifeStatus", [], inputOf(dead))).toBe("Dead");
    expect(restPlan(dead, "full").available).toBe(false);
    expect(engine.read("deathSave", [{}], inputOf(dead))).toMatchObject({ available: false });
  });
  it("applies Exhaustion to Death Saves, spends Grit and clears only the generated Unconscious condition", () => {
    const down = apply(rook, { health: -2 });
    const save = (face: number) => roll(down, "Death", {}, [face]).state;
    expect(save(11)).toEqual(down.state);
    expect(save(16).health).toBe(-1);
    expect(save(10).conditions).toContainEqual(condition("bleeding", 1, "Death Save"));
    expect(save(6).conditions).toContainEqual(condition("bleeding", 2, "Death Save"));
    const fail = roll(down, "Death", {}, [1]);
    expect(fail.state.conditions).toContainEqual(condition("unconscious", 1, "Death Save"));
    const partial = apply(fail, { health: 0 });
    expect(partial.state.conditions?.map((c) => c.id)).toEqual(["exhaustion", "unconscious"]);
    const up = roll(partial, "Death", { grit: 1 }, [1, 20]);
    expect(up.state).toMatchObject({ health: 1, action: 4, grit: rook.state.grit - 1 });
    expect(up.state.conditions?.map((c) => c.id)).toEqual(["exhaustion"]);
    const other = apply(down, { conditions: [condition("unconscious", 1, "Sleep")] });
    expect(apply(other, { health: 1 }).state.conditions).toEqual(other.state.conditions);
  });
});
describe("DC20 rest periods", () => {
  const tired = apply(rook, {
    health: 2,
    rest: 3,
    stamina: 0,
    temp: 4,
    grit: 0,
    conditions: [condition("exhaustion", 3), condition("bleeding")],
  });
  it("spends on both sides of the same refill even across an edit", () => {
    const all = rest(tired, "long", { before: 3, after: 4, second: "idle" });
    const first = rest(tired, "half", { before: 3, after: 1 });
    expect(first.state).toMatchObject({
      health: 6,
      rest: 10,
      stamina: 2,
      grit: 0,
      temp: 4,
      conditions: [condition("exhaustion", 2)],
    });
    expect(restPlan(first, "half").available).toBe(false);
    expect(restPlan(first, "long", { after: 1 }).available).toBe(false);
    const edited = makeDc20Character("Rook II", defaultBuild, first);
    const last = rest(edited, "long", { before: 3, second: "idle" });
    expect(last.state).toEqual(all.state);
    expect(last.state).toMatchObject({
      health: 9,
      rest: 7,
      temp: 0,
      grit: rook.state.grit,
      conditions: [condition("exhaustion")],
    });
    expect(restPlan(last, "long").available).toBe(false);
  });
  it("enforces two Short Rests and restores only the daily allowance when time advances", () => {
    const first = rest(tired, "short", { before: 2 });
    expect(first.state).toMatchObject({ health: 4, rest: 1, stamina: 2, grit: 0 });
    const second = rest(first, "short");
    expect(restPlan(second, "short").available).toBe(false);
    const day = rest(second, "day");
    expect(day.state).toEqual({
      ...second.state,
      recovery: { shorts: 0, long: false, half: "none", dc: 10 },
    });
    expect(restPlan(day, "short").available).toBe(true);
  });
  it("requires a save after light activity, keeps the higher DC until a Full Rest", () => {
    const light = { kind: "long", first: "light", second: "light" };
    const first = rest(tired, "half", { first: "light" });
    expect(restPlan(first, "long", { first: "idle", second: "light" }).needsRoll).toBe(true);
    const fail = roll(first, "Rest", light, [1]);
    expect(fail.state.recovery?.dc).toBe(15);
    expect(engine.read("exhaustion", [], inputOf(fail))).toBe(4);
    const success = roll(rest(fail, "day"), "Rest", light, [20]);
    expect(success.state.recovery?.dc).toBe(15);
    const full = rest(success, "full");
    expect(full.state.recovery?.dc).toBe(10);
    expect(full.state.conditions).toEqual([condition("bleeding")]);
  });
  it("rejects forged counters and invalid spending", () => {
    for (const before of [-1, 1.5, "1", 4])
      expect(restPlan(tired, "quick", { before }).available).toBe(false);
    for (const extra of [
      { temp: -1 },
      { recovery: { shorts: 3, long: false, half: "none", dc: 10 } },
      { recovery: { shorts: 0, long: true, half: "light", dc: 12 } },
    ]) {
      expect(validationCodes({ ...tired, state: { ...tired.state, ...extra } })).toContain(
        "DC20_RECOVERY",
      );
    }
  });
});
