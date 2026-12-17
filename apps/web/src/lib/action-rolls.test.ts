import { describe, expect, it } from "vitest";
import { onHitExtraDamageSchema } from "@dnd/content-schema";
import type { CharacterDocument } from "../../../../packages/rules-core/src/test/dnd/character.js";
import {
  evaluateCharacter,
  proposeAction,
} from "../../../../packages/rules-core/src/test/dnd/index.js";
import type { ActionUseRequest } from "../../../../packages/rules-core/src/test/dnd/api.js";
import {
  barbarianId,
  buildCharacter,
  characterBuilderCatalog,
  clericId,
  defaultBuilderDraft,
  druidId,
  monkId,
  rangerId,
  warlockId,
  type BuilderClassId,
} from "../test/dnd-forms";
import {
  eligibleDamageWeapon,
  onHitDamageRollRequest,
  onHitRequirements,
  type OnHitDamageContext,
} from "../test/dnd-sheet";
import { loadDndData } from "../test/dnd-test-data";

const { rulesPackage } = loadDndData();
const packages = [rulesPackage];
const catalog = characterBuilderCatalog(rulesPackage);
const options = { id: "action-rolls", now: new Date("2026-12-14T12:00:00Z") };
const build = (classId: BuilderClassId, level: number) =>
  buildCharacter(defaultBuilderDraft(classId, catalog, level, "Rolls"), rulesPackage, options);
const evaluate = (character: CharacterDocument) => evaluateCharacter({ character, packages });
const actionOf = (character: CharacterDocument, id: string) =>
  evaluate(character).actions.find((action) => action.id === id);
const use = (character: CharacterDocument, request: ActionUseRequest) =>
  proposeAction({ character, packages }, request);
interface Roll {
  id: string;
  diceCount: number;
  diceSize: number;
  modifier: number;
  savingThrow?: { ability: string; difficultyClass: number; onSuccess: string };
}
const rollsOf = (character: CharacterDocument, id: string) =>
  (actionOf(character, id)?.parameters?.rolls ?? []) as unknown as Roll[];
const modifier = (character: CharacterDocument, ability: string) =>
  evaluate(character).values[`ability.${ability}.modifier`]?.value ?? Number.NaN;
const dice = (roll: Roll | undefined) =>
  roll && `${String(roll.diceCount)}d${String(roll.diceSize)}+${String(roll.modifier)}`;

describe("actions that roll dice", () => {
  it.each([
    [2, 1],
    [6, 1],
    [7, 2],
  ])("gives a level %i Cleric %i d8 for Divine Spark", (level, count) => {
    const character = build(clericId, level);
    const wisdom = modifier(character, "wisdom");
    const evaluation = evaluate(character);
    const save = evaluation.spellcasting?.classes[0]?.saveDifficultyClass;
    const rolls = rollsOf(character, "action.divine-spark");
    expect(rolls.map(({ id }) => id)).toEqual(["healing", "necrotic", "radiant"]);
    for (const roll of rolls) expect(dice(roll)).toBe(`${String(count)}d8+${String(wisdom)}`);
    expect(rolls[0]?.savingThrow).toBeUndefined();
    expect(rolls[2]?.savingThrow).toEqual({
      ability: "constitution",
      difficultyClass: save,
      onSuccess: "half",
    });
    expect(evaluation.traces["action.divine-spark.rolls.healing.diceCount"]?.result).toBe(count);
  });

  it("adds Sear Undead to Turn Undead at level 5, with at least one die", () => {
    expect(rollsOf(build(clericId, 4), "action.turn-undead")).toEqual([]);
    const character = build(clericId, 5);
    expect(actionOf(character, "action.turn-undead")?.parameters?.savingThrow).toMatchObject({
      ability: "wisdom",
    });
    expect(dice(rollsOf(character, "action.turn-undead")[0])).toBe(
      `${String(modifier(character, "wisdom"))}d8+0`,
    );
    character.build.abilityScores.wisdom = 8;
    expect(dice(rollsOf(character, "action.turn-undead")[0])).toBe("1d8+0");
  });

  it("shows the Hit Points that Preserve Life divides", () => {
    for (const level of [3, 5])
      expect(actionOf(build(clericId, level), "action.preserve-life")?.parameters?.amount).toEqual({
        label: "Hit Points to divide",
        value: 5 * level,
      });
  });

  it("rolls damage and healing for Land's Aid and still spends Wild Shape", () => {
    const character = build(druidId, 5);
    const rolls = rollsOf(character, "action.lands-aid");
    expect(rolls.map((roll) => [roll.id, dice(roll), roll.savingThrow?.onSuccess])).toEqual([
      ["damage", "2d6+0", "half"],
      ["healing", "2d6+0", undefined],
    ]);
    const { nextState, validations } = use(character, { actionId: "action.lands-aid" });
    expect(validations).toEqual([]);
    expect(nextState.expendedResources["srd521.resource.druid.wild-shape"]).toBe(1);
  });

  it("reduces damage with Deflect Attacks for free and spends Focus to redirect it", () => {
    for (const [level, die] of [
      [3, 6],
      [5, 8],
    ] as const) {
      const character = build(monkId, level);
      const dexterity = modifier(character, "dexterity");
      expect(dice(rollsOf(character, "action.deflect-attacks")[0])).toBe(
        `1d10+${String(dexterity + level)}`,
      );
      const [redirect] = rollsOf(character, "action.deflect-attacks-redirect");
      expect(dice(redirect)).toBe(`2d${String(die)}+${String(dexterity)}`);
      expect(redirect?.savingThrow).toMatchObject({ ability: "dexterity", onSuccess: "none" });
      const free = use(character, { actionId: "action.deflect-attacks" });
      expect(free.validations).toEqual([]);
      expect(free.applicable).toBe(true);
      expect(free.nextState).toEqual(character.state);
      expect(
        use(character, { actionId: "action.deflect-attacks-redirect" }).nextState.expendedResources[
          "srd521.resource.monk.focus-points"
        ],
      ).toBe(1);
    }
  });

  it("gives Dark One's Blessing as Temporary Hit Points that do not add up", () => {
    const character = build(warlockId, 5);
    const amount = modifier(character, "charisma") + 5;
    const request = { actionId: "action.dark-ones-blessing" };
    expect(use(character, request).nextState.temporaryHitPoints).toBe(amount);
    character.state.temporaryHitPoints = amount + 3;
    expect(use(character, request).nextState.temporaryHitPoints).toBe(amount + 3);
    character.state.temporaryHitPoints = 0;
    character.build.abilityScores.charisma = 1;
    expect(use(character, request).nextState.temporaryHitPoints).toBeGreaterThanOrEqual(1);
  });

  it("adds Colossus Slayer only for the chosen Hunter's Prey option", () => {
    const character = build(rangerId, 5);
    expect(actionOf(character, "action.colossus-slayer")?.parameters?.extraDamage).toMatchObject({
      diceCount: 1,
      diceSize: 8,
      frequency: "once-per-turn",
    });
    const action = actionOf(character, "action.colossus-slayer");
    const { attacks } = evaluate(character);
    expect(action && attacks.filter((attack) => eligibleDamageWeapon(action, attack))).toEqual(
      attacks.filter(({ itemId }) => itemId !== "unarmed-strike"),
    );
    const slayer = "srd521.option.ranger.hunters-prey.colossus-slayer";
    const other = JSON.parse(
      JSON.stringify(character).replaceAll(
        slayer,
        "srd521.option.ranger.hunters-prey.horde-breaker",
      ),
    ) as CharacterDocument;
    expect(actionOf(other, "action.colossus-slayer")).toBeUndefined();
  });

  it("gives Frenzy the Rage Damage bonus in d6s while Rage is active", () => {
    const character = build(barbarianId, 5);
    expect(actionOf(character, "action.frenzy")?.available).toBe(false);
    const raging = {
      ...character,
      state: use(character, { actionId: "action.enter-rage" }).nextState,
    };
    const action = actionOf(raging, "action.frenzy");
    expect(action?.available).toBe(true);
    expect(action?.parameters?.extraDamage).toMatchObject({ diceCount: 2, diceSize: 6 });
    if (!action) throw new Error("Missing Frenzy");
    const evaluation = evaluate(raging);
    const fist = evaluation.attacks.find(({ itemId }) => itemId === "unarmed-strike");
    if (!fist) throw new Error("Missing Unarmed Strike");
    expect(fist.ability).toBe("strength");
    expect(eligibleDamageWeapon(action, fist)).toBe(true);
    expect(eligibleDamageWeapon(action, { ...fist, ability: "dexterity" })).toBe(false);
    const context: OnHitDamageContext = {
      attackId: fist.id,
      optionIds: [],
      hitCreature: true,
      unusedThisTurn: true,
      critical: true,
      confirmedRequirements: onHitRequirements(action),
    };
    expect(onHitDamageRollRequest(action, evaluation, context)).toMatchObject({
      label: "Frenzy critical · bludgeoning",
      diceCount: 4,
      diceSize: 6,
    });
    expect(() =>
      onHitDamageRollRequest(action, evaluation, { ...context, confirmedRequirements: [] }),
    ).toThrow();
  });

  it("accepts an ability and Unarmed Strikes as authored eligibility", () => {
    const rule = { diceSize: 6, type: "weapon-damage-type", frequency: "once-per-turn" };
    const parse = (weaponEligibility: object) =>
      onHitExtraDamageSchema.safeParse({ ...rule, weaponEligibility }).success;
    expect(parse({ abilities: ["strength"], unarmedStrike: true })).toBe(true);
    expect(parse({ abilities: [""] })).toBe(false);
  });
});
