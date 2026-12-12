import { characterDocumentSchema, type CharacterDocument } from "@dnd/character-model";
import { z } from "zod";
import { systemPresentation } from "./system-presentation";
import { orderedDc20CharacterSchema } from "./dc20-order.mjs";

export const storedCharacterSchema = z.union([characterDocumentSchema, orderedDc20CharacterSchema]);
export type StoredCharacter = z.infer<typeof storedCharacterSchema>;
export type Dc20Character = z.infer<typeof orderedDc20CharacterSchema>;
export const gameSystemSchema = z.enum(["dnd5e", "dc20"]);
export type GameSystemId = z.infer<typeof gameSystemSchema>;

export function isDc20(character: StoredCharacter): character is Dc20Character {
  return "system" in character;
}

export function sameSystem(left: StoredCharacter, right: StoredCharacter) {
  const a = characterRules(left);
  const b = characterRules(right);
  return a.systemId === b.systemId && a.edition === b.edition;
}

export function characterRules(character: StoredCharacter) {
  const rules = isDc20(character) ? character : character.ruleset;
  return { systemId: rules.system, edition: rules.edition };
}

export function requireDnd(character: StoredCharacter): CharacterDocument {
  if (isDc20(character)) throw new Error("This is a DC20 character.");
  return character;
}

export function browserCharacterUrl(character: StoredCharacter, key: string) {
  return (
    systemPresentation(characterRules(character).systemId).browserPath +
    "?browser=" +
    encodeURIComponent(key)
  );
}
