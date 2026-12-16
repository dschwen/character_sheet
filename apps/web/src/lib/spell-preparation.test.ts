import { describe, expect, it } from "vitest";

import {
  evaluateCharacter,
  proposePreparedSpellLoadout,
  spellPreparationEditor,
} from "../../../../packages/rules-core/src/test/dnd/index.js";

import { loadDndData } from "./dnd-test-data";
import {
  learnedSpells,
  preparedSpells,
} from "../../../../packages/rules-core/src/test/starting-class";

const updatedAt = new Date("2026-08-07T12:00:00.000Z");

function fixture(filename: string) {
  const { fixtures } = loadDndData();
  const match = fixtures.find((option) => option.filename === filename);
  if (match === undefined) throw new Error(`${filename} is missing.`);
  return match.character;
}

describe("prepared spell loadouts", () => {
  it("offers only learned leveled spells to a spellbook caster", () => {
    const { rulesPackage } = loadDndData();
    const wizard = fixture("wizard-5.json");
    const editor = spellPreparationEditor(wizard, rulesPackage);

    expect(editor).toMatchObject({
      classId: "srd521.class.wizard",
      className: "Wizard",
      mode: "spellbook",
      editable: false,
      changeDescription:
        "Replace any prepared spells when finishing a Long Rest or up to 1 prepared spell when finishing a Short Rest",
      requiredSelections: 9,
    });
    expect(editor?.options).toHaveLength(17);
    expect(editor?.alwaysPreparedSpellIds).toEqual([]);
    expect(
      editor?.options.find((spell) => spell.id === "srd521.spell.lightning-bolt"),
    ).toMatchObject({ alwaysPrepared: false, selected: false });
    expect(editor?.options.every((spell) => learnedSpells(wizard).includes(spell.id))).toBe(true);
    expect(editor?.options.every((spell) => spell.level > 0)).toBe(true);
  });

  it("corrects an incomplete Wizard loadout without mutating the source document", () => {
    const { rulesPackage } = loadDndData();
    const wizard = fixture("wizard-5.json");
    wizard.loadout.preparedSpells["srd521.class.wizard"]?.pop();
    const editor = spellPreparationEditor(wizard, rulesPackage);
    if (editor === undefined) throw new Error("Wizard preparation metadata is missing.");
    const replacement = editor.options.find((spell) => !spell.selected && !spell.alwaysPrepared);
    if (replacement === undefined) throw new Error("Wizard replacement spell is missing.");
    expect(editor.editable).toBe(true);
    const selectedSpellIds = [...editor.selectedSpellIds, replacement.id];

    const proposal = proposePreparedSpellLoadout(wizard, rulesPackage, selectedSpellIds, updatedAt);

    expect(proposal.applicable).toBe(true);
    expect(preparedSpells(proposal.nextCharacter)).toEqual(selectedSpellIds);
    expect(proposal.nextCharacter?.metadata.revision).toBe(wizard.metadata.revision + 1);
    expect(proposal.nextCharacter?.metadata.updatedAt).toBe(updatedAt.toISOString());
    expect(preparedSpells(wizard)).not.toEqual(selectedSpellIds);
    expect(
      evaluateCharacter({
        character: proposal.nextCharacter ?? wizard,
        packages: [rulesPackage],
      }).validations,
    ).toEqual([]);
  });

  it("shows full-list and always-prepared Cleric spells without consuming selections", () => {
    const { rulesPackage } = loadDndData();
    const cleric = fixture("cleric-5.json");
    const editor = spellPreparationEditor(cleric, rulesPackage);

    expect(editor).toMatchObject({
      classId: "srd521.class.cleric",
      mode: "full-list",
      requiredSelections: 9,
    });
    expect(editor?.alwaysPreparedSpellIds).toHaveLength(6);
    expect(editor?.options.filter((spell) => spell.alwaysPrepared)).toHaveLength(6);
    expect(editor?.options.find((spell) => spell.id === "srd521.spell.bless")).toMatchObject({
      selected: false,
      alwaysPrepared: true,
    });
    expect(editor?.options.some((spell) => !spell.selected && !spell.alwaysPrepared)).toBe(true);
  });

  it("keeps Sorcerer preparation changes in the level-up flow", () => {
    const { rulesPackage } = loadDndData();
    const sorcerer = fixture("sorcerer-5.json");
    const editor = spellPreparationEditor(sorcerer, rulesPackage);

    expect(editor).toMatchObject({
      classId: "srd521.class.sorcerer",
      mode: "full-list",
      editable: false,
      changeDescription: "Replace up to 1 prepared spell when gaining a Sorcerer level",
      requiredSelections: 9,
    });
    expect(
      proposePreparedSpellLoadout(sorcerer, rulesPackage, [...preparedSpells(sorcerer)], updatedAt),
    ).toEqual({
      applicable: false,
      issues: [
        "This Sorcerer list is complete. Replace up to 1 prepared spell when gaining a Sorcerer level.",
      ],
    });
  });

  it("keeps Bard preparation changes in the level-up flow", () => {
    const { rulesPackage } = loadDndData();
    const bard = fixture("bard-5.json");
    const editor = spellPreparationEditor(bard, rulesPackage);

    expect(editor).toMatchObject({
      classId: "srd521.class.bard",
      mode: "full-list",
      editable: false,
      changeDescription: "Replace up to 1 prepared spell when gaining a Bard level",
      requiredSelections: 9,
    });
    expect(proposePreparedSpellLoadout(bard, rulesPackage, [], updatedAt)).toEqual({
      applicable: false,
      issues: [
        "This Bard list is complete. Replace up to 1 prepared spell when gaining a Bard level.",
      ],
    });
  });

  it("rejects incomplete and automatic prepared-spell selections", () => {
    const { rulesPackage } = loadDndData();
    const cleric = fixture("cleric-5.json");
    const complete = [...preparedSpells(cleric)];
    expect(proposePreparedSpellLoadout(cleric, rulesPackage, complete, updatedAt).applicable).toBe(
      false,
    );
    cleric.loadout.preparedSpells["srd521.class.cleric"]?.pop();
    const editor = spellPreparationEditor(cleric, rulesPackage);
    if (editor === undefined) throw new Error("Cleric preparation metadata is missing.");

    const incomplete = proposePreparedSpellLoadout(
      cleric,
      rulesPackage,
      editor.selectedSpellIds.slice(0, 8),
      updatedAt,
    );
    const automatic = proposePreparedSpellLoadout(
      cleric,
      rulesPackage,
      [...complete.slice(1), editor.alwaysPreparedSpellIds[0] ?? "missing"],
      updatedAt,
    );

    expect(incomplete).toMatchObject({
      applicable: false,
      issues: ["Choose exactly 9 prepared spells."],
    });
    expect(automatic.applicable).toBe(false);
    expect(automatic.issues).toContain(
      "Every prepared spell must be an eligible, non-automatic selection.",
    );
  });

  it("does not offer preparation for a non-spellcaster", () => {
    const { rulesPackage } = loadDndData();
    const fighter = fixture("fighter-5.json");

    expect(spellPreparationEditor(fighter, rulesPackage)).toBeUndefined();
    expect(proposePreparedSpellLoadout(fighter, rulesPackage, [], updatedAt)).toMatchObject({
      applicable: false,
      issues: ["This character does not prepare spells."],
    });
  });
});
