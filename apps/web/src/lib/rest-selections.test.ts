import { describe, expect, it } from "vitest";
import { evaluateCharacter, proposeRest, restSelections } from "@dnd/rules-core";
import type { CharacterDocument } from "@dnd/character-model";
import type { RestRequest } from "@dnd/rules-api";
import {
  barbarianId,
  buildCharacter,
  characterBuilderCatalog,
  clericId,
  createLevelUpDraft,
  defaultBuilderDraft,
  druidId,
  fighterId,
  paladinId,
  previewLevelUp,
  rangerId,
  rogueId,
  sorcererId,
  wizardId,
  type BuilderClassId,
} from "../test/dnd-forms";
import { loadWebData } from "./server-data";

const { rulesPackage } = loadWebData();
const catalog = characterBuilderCatalog(rulesPackage);
const options = { id: "rest-selections", now: new Date("2026-12-13T18:00:00Z") };
const build = (classId: BuilderClassId, level: number) =>
  buildCharacter(defaultBuilderDraft(classId, catalog, level, "Rest"), rulesPackage, options);
const rest = (character: CharacterDocument, request: RestRequest) =>
  proposeRest({ character, packages: [rulesPackage] }, request);
const errors = (character: CharacterDocument) =>
  evaluateCharacter({ character, packages: [rulesPackage] }).validations.filter(
    ({ severity }) => severity === "error",
  );
function selectionOf(character: CharacterDocument, id: string) {
  const selection = restSelections(character, rulesPackage).find((entry) => entry.id === id);
  if (!selection) throw new Error(`Missing ${id}`);
  const selected = selection.selected.map((option) => option.id);
  const others = selection.options.map((option) => option.id).filter((o) => !selected.includes(o));
  const swap = (index: number) => ({
    selectionId: id,
    from: selected[index] ?? "",
    to: others[index] ?? "",
  });
  return { ...selection, selected, others, swap };
}
const cantrips = `${wizardId}.cantrips`;
const mastery = "weapon-mastery";

describe("Wizard cantrips on a Long Rest", () => {
  it("replaces one cantrip and keeps the spellbook, preparation and history", () => {
    const character = build(wizardId, 5);
    const before = structuredClone(character);
    const { swap, maximum, selected } = selectionOf(character, cantrips);
    expect(maximum).toBe(1);
    expect(selected).toHaveLength(4);
    const change = swap(0);
    const result = rest(character, { event: "long-rest", selectionReplacements: [change] });
    expect(result.validations).toEqual([]);
    expect(result.nextBuild).toEqual({
      ...before.build,
      learnedSpells: {
        [wizardId]: before.build.learnedSpells[wizardId]?.map((id) =>
          id === change.from ? change.to : id,
        ),
      },
    });
    expect(result.nextLoadout).toEqual(before.loadout);
    expect(result.nextState).toEqual(rest(character, { event: "long-rest" }).nextState);
    expect(character).toEqual(before);
    if (!result.nextBuild) throw new Error("Missing build");
    expect(errors({ ...character, build: result.nextBuild })).toEqual([]);
  });

  it("rejects a Short Rest, a second cantrip, a known cantrip, a spell and another list", () => {
    const character = build(wizardId, 5);
    const { swap, selected } = selectionOf(character, cantrips);
    const change = swap(0);
    const requests: RestRequest[] = [
      { event: "short-rest", selectionReplacements: [change] },
      { event: "long-rest", selectionReplacements: [change, swap(1)] },
      { event: "long-rest", selectionReplacements: [{ ...change, to: selected[1] ?? "" }] },
      {
        event: "long-rest",
        selectionReplacements: [{ ...change, to: "srd521.spell.magic-missile" }],
      },
      { event: "long-rest", selectionReplacements: [{ ...change, to: "srd521.spell.guidance" }] },
      {
        event: "long-rest",
        selectionReplacements: [{ ...change, from: "srd521.spell.magic-missile" }],
      },
      { event: "long-rest", selectionReplacements: [{ ...change, selectionId: "unknown" }] },
    ];
    for (const request of requests) {
      const result = rest(character, request);
      expect(result.applicable).toBe(false);
      expect(result.validations.map(({ code }) => code)).toContain("REST_SELECTION_INVALID");
      expect(result.nextBuild).toBeUndefined();
      expect(result.nextState).toEqual(character.state);
    }
  });

  it.each([clericId, druidId, sorcererId] as const)(
    "offers %s no cantrip change on a rest",
    (classId) => {
      expect(restSelections(build(classId, 5), rulesPackage)).toEqual([]);
    },
  );
});

describe("cantrips at level up", () => {
  it.each([
    [clericId, 1],
    [druidId, 1],
    [sorcererId, 1],
    [wizardId, 0],
  ] as const)("lets %s replace %i", (classId, limit) => {
    const character = build(classId, 4);
    const draft = createLevelUpDraft(character, catalog);
    const isCantrip = (id: string) =>
      catalog.classes[classId].spellcasting?.spells.some(
        (spell) => spell.id === id && spell.level === 0,
      );
    const known = draft.learnedSpellIds.filter(isCantrip);
    const others = (catalog.classes[classId].spellcasting?.spells ?? [])
      .filter((spell) => spell.level === 0 && !known.includes(spell.id))
      .map(({ id }) => id);
    const replacing = (count: number) => ({
      ...draft,
      learnedSpellIds: draft.learnedSpellIds.map((id) => {
        const index = known.indexOf(id);
        return index >= 0 && index < count ? (others[index] ?? "") : id;
      }),
    });
    const problems = (count: number) =>
      previewLevelUp(character, replacing(count), rulesPackage, options).issues;
    expect(problems(0)).toEqual([]);
    expect(problems(limit)).toEqual([]);
    expect(problems(limit + 1)).toHaveLength(1);
    expect(problems(limit + 1)[0]).toMatch(
      limit === 0 ? /cannot change during level up/ : /Replace no more than 1/,
    );
  });
});

describe("Weapon Mastery on a Long Rest", () => {
  it.each([
    [barbarianId, 1, 2],
    [fighterId, 1, 3],
    [paladinId, 2, 2],
    [rangerId, 2, 2],
    [rogueId, 2, 2],
  ] as const)("lets %s replace %i of %i", (classId, limit, count) => {
    const character = build(classId, 1);
    const before = structuredClone(character);
    const { swap, maximum, selected } = selectionOf(character, mastery);
    expect([maximum, selected.length]).toEqual([limit, count]);
    const changes = selected.map((_, index) => swap(index));
    const result = rest(character, {
      event: "long-rest",
      selectionReplacements: changes.slice(0, limit),
    });
    expect(result.validations).toEqual([]);
    expect(result.nextBuild).toEqual(before.build);
    if (!result.nextLoadout) throw new Error("Missing loadout");
    expect(new Set(result.nextLoadout.selectedWeaponMasteryIds)).toEqual(
      new Set([...changes.slice(0, limit).map(({ to }) => to), ...selected.slice(limit)]),
    );
    expect(errors({ ...character, loadout: result.nextLoadout })).toEqual([]);
    for (const request of [
      { event: "short-rest" as const, selectionReplacements: changes.slice(0, 1) },
      ...(limit < count
        ? [{ event: "long-rest" as const, selectionReplacements: changes.slice(0, limit + 1) }]
        : []),
    ])
      expect(rest(character, request).applicable).toBe(false);
  });

  it("offers only weapons that the class can master", () => {
    const { others, swap } = selectionOf(build(barbarianId, 1), mastery);
    expect(others).not.toContain("srd521.equipment.weapon.longbow");
    const result = rest(build(barbarianId, 1), {
      event: "long-rest",
      selectionReplacements: [{ ...swap(0), to: "srd521.equipment.weapon.longbow" }],
    });
    expect(result.applicable).toBe(false);
  });

  it("offers nothing to a class without Weapon Mastery", () => {
    expect(restSelections(build(clericId, 5), rulesPackage)).toEqual([]);
  });
});
