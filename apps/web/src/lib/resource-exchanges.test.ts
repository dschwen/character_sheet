import { describe, expect, it } from "vitest";
import {
  characterDocumentSchema,
  type CharacterDocument,
} from "../../../../packages/rules-core/src/test/dnd/character.js";
import {
  evaluateCharacter,
  proposeAction,
  proposeRest,
  proposeSpellCast,
} from "../../../../packages/rules-core/src/test/dnd/index.js";
import type {
  ActionUseRequest,
  SpellCastRequest,
} from "../../../../packages/rules-core/src/test/dnd/api.js";
import {
  bardId,
  buildCharacter,
  characterBuilderCatalog,
  defaultBuilderDraft,
  druidId,
  monkId,
  sorcererId,
  type BuilderClassId,
} from "../test/dnd-forms";
import { loadDndData } from "../test/dnd-test-data";

const { rulesPackage } = loadDndData();
const packages = [rulesPackage];
const catalog = characterBuilderCatalog(rulesPackage);
const options = { id: "exchanges", now: new Date("2026-12-14T12:00:00Z") };
const build = (classId: BuilderClassId, level: number) =>
  buildCharacter(defaultBuilderDraft(classId, catalog, level, "Exchange"), rulesPackage, options);
const evaluate = (character: CharacterDocument) => evaluateCharacter({ character, packages });
const use = (character: CharacterDocument, request: ActionUseRequest) =>
  proposeAction({ character, packages }, request);
const codes = (character: CharacterDocument, request: ActionUseRequest) =>
  use(character, request).validations.map(({ code }) => code);
const actionOf = (character: CharacterDocument, id: string) =>
  evaluate(character).actions.find((action) => action.id === id);
const slot = (character: CharacterDocument, id: string) =>
  evaluate(character).spellcasting?.slots.find((entry) => entry.id === id);
const longRest = (character: CharacterDocument) =>
  proposeRest({ character, packages }, { event: "long-rest" }).nextState;

describe("Font of Magic", () => {
  const points = "srd521.resource.sorcerer.sorcery-points";
  const toPoints = "action.spell-slot-to-sorcery-points";
  const toSlot = "action.sorcery-points-to-spell-slot";

  it("turns a slot into as many Sorcery Points as its level, up to the maximum", () => {
    const character = build(sorcererId, 5);
    expect(codes(character, { actionId: toPoints, slotId: "3" })).toContain(
      "ACTION_PREREQUISITES_NOT_SATISFIED",
    );
    character.state.expendedResources[points] = 4;
    const result = use(character, { actionId: toPoints, slotId: "3" });
    expect(result.validations).toEqual([]);
    expect(result.nextState).toEqual({
      ...character.state,
      expendedResources: { ...character.state.expendedResources, [points]: 1 },
      expendedSpellSlots: { ...character.state.expendedSpellSlots, "3": 1 },
    });
    character.state.expendedResources[points] = 1;
    expect(
      use(character, { actionId: toPoints, slotId: "3" }).nextState.expendedResources[points],
    ).toBe(0);
  });

  it("rejects a missing, unknown or spent slot without changes", () => {
    const character = build(sorcererId, 5);
    character.state.expendedResources[points] = 4;
    character.state.expendedSpellSlots["3"] = 2;
    for (const slotId of [undefined, "3", "4", "pact"]) {
      const result = use(character, { actionId: toPoints, ...(slotId ? { slotId } : {}) });
      expect(result.validations.map(({ code }) => code)).toContain("ACTION_SPELL_SLOT_REQUIRED");
      expect(result.nextState).toEqual(character.state);
    }
  });

  it.each([
    [2, [1]],
    [3, [1, 2]],
    [5, [1, 2, 3]],
    [7, [1, 2, 3, 4]],
    [9, [1, 2, 3, 4, 5]],
  ])("lets a level %i Sorcerer create slots of level %j", (level, levels) => {
    const offered = actionOf(build(sorcererId, level), toSlot)?.parameters?.createsSpellSlot;
    const costs = [2, 3, 5, 6, 7];
    expect(offered).toEqual({
      options: levels.map((slotLevel) => ({ slotLevel, cost: costs[slotLevel - 1] })),
    });
  });

  it("creates a slot above the normal number, which can be cast and ends on a Long Rest", () => {
    const character = build(sorcererId, 5);
    const result = use(character, { actionId: toSlot, slotId: "3" });
    expect(result.validations).toEqual([]);
    expect(result.nextState.expendedResources[points]).toBe(5);
    const richer = characterDocumentSchema.parse({ ...character, state: result.nextState });
    expect(slot(richer, "3")).toMatchObject({ maximum: 2, current: 3 });
    expect(evaluate(richer).validations).toEqual(evaluate(character).validations);
    expect(codes(richer, { actionId: toSlot, slotId: "1" })).toContain(
      "ACTION_PREREQUISITES_NOT_SATISFIED",
    );
    expect(longRest(richer).expendedSpellSlots["3"]).toBe(0);
    for (const slotId of [undefined, "4", "pact"])
      expect(codes(character, { actionId: toSlot, ...(slotId ? { slotId } : {}) })).toContain(
        "ACTION_SPELL_SLOT_INVALID",
      );
  });

  it("does not create a slot that costs more points than are left", () => {
    const character = build(sorcererId, 5);
    character.state.expendedResources[points] = 2;
    expect(codes(character, { actionId: toSlot, slotId: "3" })).toEqual([
      "ACTION_RESOURCE_AMOUNT_INSUFFICIENT",
    ]);
  });
});

describe("Font of Inspiration", () => {
  const uses = "srd521.resource.bard.bardic-inspiration";
  const actionId = "action.font-of-inspiration";
  it("regains one use for a slot from level 5", () => {
    expect(actionOf(build(bardId, 4), actionId)).toBeUndefined();
    const character = build(bardId, 5);
    expect(actionOf(character, actionId)?.available).toBe(false);
    character.state.expendedResources[uses] = 2;
    const { nextState, validations } = use(character, { actionId, slotId: "2" });
    expect(validations).toEqual([]);
    expect(nextState.expendedResources[uses]).toBe(1);
    expect(nextState.expendedSpellSlots["2"]).toBe(1);
  });
});

describe("Wild Resurgence", () => {
  const wildShape = "srd521.resource.druid.wild-shape";
  const limit = "srd521.resource.druid.wild-resurgence";
  const toUse = "action.wild-resurgence-wild-shape";
  const toSlot = "action.wild-resurgence-spell-slot";
  it("regains a use for a slot only when none is left", () => {
    const character = build(druidId, 5);
    character.state.expendedResources[wildShape] = 1;
    expect(codes(character, { actionId: toUse, slotId: "1" })).toContain(
      "ACTION_PREREQUISITES_NOT_SATISFIED",
    );
    character.state.expendedResources[wildShape] = 2;
    const { nextState } = use(character, { actionId: toUse, slotId: "1" });
    expect(nextState.expendedResources[wildShape]).toBe(1);
    expect(nextState.expendedSpellSlots["1"]).toBe(1);
  });
  it("gives a level 1 slot for a use once for each Long Rest", () => {
    const character = build(druidId, 5);
    const { nextState } = use(character, { actionId: toSlot, slotId: "1" });
    expect(nextState.expendedResources).toMatchObject({ [wildShape]: 1, [limit]: 1 });
    expect(nextState.expendedSpellSlots["1"]).toBe(-1);
    character.state = nextState;
    expect(actionOf(character, toSlot)?.available).toBe(false);
    character.state = longRest(character);
    expect(character.state.expendedSpellSlots["1"]).toBe(0);
    expect(actionOf(character, toSlot)?.available).toBe(true);
  });
});

describe("Wild Companion", () => {
  const wildShape = "srd521.resource.druid.wild-shape";
  const castingSourceId = "srd521.class-feature.druid.wild-companion";
  const spellId = "srd521.spell.find-familiar";
  const familiar = { form: "Owl", creatureType: "fiend" as const, maximumHitPoints: 1 };
  const cast = (character: CharacterDocument, request: Partial<SpellCastRequest>) =>
    proposeSpellCast({ character, packages }, { spellId, castingSourceId, familiar, ...request });
  it("casts Find Familiar for a use of Wild Shape or a slot, with a Fey familiar", () => {
    const character = build(druidId, 2);
    for (const [request, spent] of [
      [{ useFreeCast: true }, { expendedResources: { [wildShape]: 1 } }],
      [{ slotLevel: 1 }, { expendedSpellSlots: { "1": 1 } }],
    ] as const) {
      const result = cast(character, request);
      expect(result.validations).toEqual([]);
      expect(result.nextState).toMatchObject(spent);
      expect(result.nextState.familiar).toMatchObject({ creatureType: "fey", form: "Owl" });
      expect(result.guidance?.join(" ")).toContain("disappears when you finish a Long Rest");
      const next = characterDocumentSchema.parse({ ...character, state: result.nextState });
      const short = proposeRest({ character: next, packages }, { event: "short-rest" });
      expect(short.nextState.familiar).toEqual(next.state.familiar);
      expect(longRest(next).familiar).toBeUndefined();
    }
  });
  it("needs an available use or slot and is no Ritual", () => {
    const character = build(druidId, 2);
    expect(cast(character, { asRitual: true }).validations.map(({ code }) => code)).toEqual([
      "RITUAL_SOURCE_UNAVAILABLE",
    ]);
    character.state.expendedResources[wildShape] = 2;
    expect(cast(character, { useFreeCast: true }).applicable).toBe(false);
    character.state.expendedSpellSlots["1"] = 3;
    expect(cast(character, { slotLevel: 1 }).applicable).toBe(false);
  });
});

describe("Uncanny Metabolism", () => {
  const focus = "srd521.resource.monk.focus-points";
  const own = "srd521.resource.monk.uncanny-metabolism";
  const actionId = "action.uncanny-metabolism";
  it.each([
    [2, 6],
    [5, 8],
  ])("regains all Focus Points and heals a level %i Monk with a d%i", (level, die) => {
    const character = build(monkId, level);
    character.state.currentHitPoints = 1;
    character.state.expendedResources[focus] = level;
    expect(codes(character, { actionId, rolls: [die + 1] })).toContain("ACTION_ROLL_OUT_OF_RANGE");
    const { nextState, validations } = use(character, { actionId, rolls: [die] });
    expect(validations).toEqual([]);
    expect(nextState.currentHitPoints).toBe(1 + level + die);
    expect(nextState.expendedResources).toMatchObject({ [focus]: 0, [own]: 1 });
    character.state = nextState;
    expect(actionOf(character, actionId)?.available).toBe(false);
    character.state = proposeRest({ character, packages }, { event: "short-rest" }).nextState;
    expect(actionOf(character, actionId)?.available).toBe(false);
    character.state = longRest(character);
    expect(actionOf(character, actionId)?.available).toBe(true);
  });
});
