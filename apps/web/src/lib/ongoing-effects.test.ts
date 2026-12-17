import { describe, expect, it } from "vitest";
import type { CharacterDocument } from "../../../../packages/rules-core/src/test/dnd/character.js";
import {
  commitCharacterState,
  endOngoingEffect,
  proposeRest,
  proposeSpellCast,
  rollOngoingEffect,
} from "../../../../packages/rules-core/src/test/dnd/index.js";
import {
  buildCharacter,
  characterBuilderCatalog,
  defaultBuilderDraft,
  wizardId,
} from "../test/dnd-forms";
import { loadDndData } from "../test/dnd-test-data";
import { preparedSpells } from "../../../../packages/rules-core/src/test/starting-class";

const { rulesPackage } = loadDndData();
const catalog = characterBuilderCatalog(rulesPackage);
const packages = [rulesPackage];
const options = { id: "ongoing", now: new Date("2026-12-15T12:00:00Z") };
const mirrorImage = "srd521.spell.mirror-image";
const fly = "srd521.spell.fly";
const haste = "srd521.spell.haste";
const magicMissile = "srd521.spell.magic-missile";
const spellBody = rulesPackage.entities.find(({ id }) => id === mirrorImage)?.body as
  { ongoingEffect?: unknown } | undefined;
const tracked = spellBody?.ongoingEffect;

function wizard() {
  const character = buildCharacter(
    defaultBuilderDraft(wizardId, catalog, 5, "Images"),
    rulesPackage,
    options,
  );
  const added = [mirrorImage, fly, haste, magicMissile];
  preparedSpells(character).splice(0, 4, ...added);
  character.build.learnedSpells[wizardId]?.push(...added);
  return character;
}

function cast(character: CharacterDocument, spellId: string, slotLevel: number) {
  const proposal = proposeSpellCast({ character, packages }, { spellId, slotLevel });
  expect(proposal.validations).toEqual([]);
  return commitCharacterState(character, proposal.nextState);
}

describe("ongoing spell effects", () => {
  it("records a lasting spell when it is cast, but not an instantaneous one", () => {
    const character = cast(wizard(), mirrorImage, 2);
    expect(character.state.ongoingEffects).toEqual([
      { spellId: mirrorImage, slotLevel: 2, counters: { duplicates: 3 } },
    ]);
    expect(cast(character, magicMissile, 1).state.ongoingEffects).toEqual(
      character.state.ongoingEffects,
    );
  });

  it("destroys a duplicate when any d6 rolls 3 or higher, and ends with the last one", () => {
    let character = cast(wizard(), mirrorImage, 2);
    character = rollOngoingEffect(character, mirrorImage, tracked, "attack-hits", [1, 2, 2]);
    expect(character.state.ongoingEffects[0]?.counters.duplicates).toBe(3);
    character = rollOngoingEffect(character, mirrorImage, tracked, "attack-hits", [1, 5, 2]);
    expect(character.state.ongoingEffects[0]?.counters.duplicates).toBe(2);
    character = rollOngoingEffect(character, mirrorImage, tracked, "attack-hits", [3, 6]);
    expect(character.state.ongoingEffects[0]?.counters.duplicates).toBe(1);
    character = rollOngoingEffect(character, mirrorImage, tracked, "attack-hits", [4]);
    expect(character.state.ongoingEffects).toEqual([]);
  });

  it("replaces an earlier Concentration spell and can be dismissed", () => {
    let character = cast(wizard(), fly, 3);
    character = cast(character, mirrorImage, 2);
    character = cast(character, haste, 3);
    expect(character.state.ongoingEffects.map(({ spellId }) => spellId)).toEqual([
      mirrorImage,
      haste,
    ]);
    character = endOngoingEffect(character, mirrorImage);
    expect(character.state.ongoingEffects.map(({ spellId }) => spellId)).toEqual([haste]);
  });

  it("ends spells of 8 hours or less on a Long Rest", () => {
    const character = cast(wizard(), mirrorImage, 2);
    const rest = proposeRest({ character, packages }, { event: "long-rest" });
    expect(rest.nextState.ongoingEffects).toEqual([]);
    expect(
      proposeRest({ character, packages }, { event: "short-rest" }).nextState.ongoingEffects,
    ).toHaveLength(1);
  });
});
