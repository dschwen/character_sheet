import { characterDocumentSchema, type CharacterDocument } from "@dnd/character-model";
import { z } from "zod";
import { systemPresentation } from "./system-presentation";
import {
  characterDocumentShape,
  type PackageCharacter,
} from "../../../../packages/system-workflows/character-document.mjs";
import type { RulesPackages } from "./server-data";
import { packageManifest, validateCharacter } from "./system-packages.mjs";

/** A character saved in the shared document shape of its package. */
export type SystemCharacter = PackageCharacter;

const systemCharacterSchema = z
  .object({ system: z.string() })
  .loose()
  .transform((input, context): SystemCharacter => {
    // A package on the shared engine declares its document; its rules check the rest.
    const manifest = packageManifest(input.system);
    const schema =
      manifest && "document" in manifest
        ? characterDocumentShape({ ...manifest.releases, ...manifest.document })
        : undefined;
    const result = schema?.safeParse(input);
    if (result?.success) return result.data;
    for (const issue of result?.error.issues ?? [
      { code: "custom" as const, path: ["system"], message: "This game system is not installed." },
    ])
      context.addIssue({ code: "custom", path: issue.path, message: issue.message });
    return z.NEVER;
  });

export const storedCharacterSchema = z.union([characterDocumentSchema, systemCharacterSchema]);
export type StoredCharacter = z.infer<typeof storedCharacterSchema>;
export type GameSystemId = string;
export const gameSystemSchema = z
  .string()
  .refine((id) => packageManifest(id) !== undefined, "This game system is not installed.");

/** True for characters of a system that package data defines. */
export function isSystemCharacter(character: StoredCharacter): character is SystemCharacter {
  return "system" in character;
}

export function sameSystem(left: StoredCharacter, right: StoredCharacter) {
  const a = characterRules(left);
  const b = characterRules(right);
  return a.systemId === b.systemId && a.edition === b.edition;
}

export function characterRules(character: StoredCharacter) {
  const rules = isSystemCharacter(character) ? character : character.ruleset;
  return { systemId: rules.system, edition: rules.edition };
}

export function requireDnd(character: StoredCharacter): CharacterDocument {
  if (isSystemCharacter(character))
    throw new Error(`This is a ${systemPresentation(character.system).shortLabel} character.`);
  return character;
}

export function browserCharacterUrl(character: StoredCharacter, key: string) {
  return (
    systemPresentation(characterRules(character).systemId).browserPath +
    "?browser=" +
    encodeURIComponent(key)
  );
}

/** Check the envelope and the package's rules before opening an imported or local document. */
export function readStoredCharacter(input: unknown, packages: RulesPackages): StoredCharacter {
  const character = storedCharacterSchema.parse(input);
  const rulesPackage = packages[characterRules(character).systemId];
  if (!rulesPackage) throw new Error("This game system is not installed.");
  validateCharacter(rulesPackage, character);
  return character;
}
