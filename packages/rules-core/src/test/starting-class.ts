import type { CharacterDocument } from "./dnd/character.js";
import type { CharacterEvaluation } from "./dnd/api.js";

// Reads what a character has from their starting class, for tests of a single class.

function present<T>(value: T | undefined, name: string): T {
  if (value === undefined) throw new Error(`Expected ${name}.`);
  return value;
}

export function startingClassId(character: CharacterDocument | undefined): string {
  return present(present(character, "a character").build.levels[0], "a class level").classId;
}

export function learnedSpells(character: CharacterDocument | undefined): string[] {
  return character?.build.learnedSpells[startingClassId(character)] ?? [];
}

export function preparedSpells(character: CharacterDocument | undefined): string[] {
  return character?.state.loadout.preparedSpells[startingClassId(character)] ?? [];
}

/** The spellcasting of the starting class together with the character's slots. */
export function classSpellcasting(evaluation: CharacterEvaluation | undefined) {
  const { classes, slots } = evaluation?.spellcasting ?? {};
  return classes?.[0] && slots ? { ...classes[0], slots } : undefined;
}
