import { z } from "zod";
import { systemPresentation } from "./system-presentation";
import type { PackageCharacter } from "../../../../packages/system-workflows/character-document.mjs";
import type { RulesPackages } from "./server-data";
import { documentSchema, packageManifest, readPackageCharacter } from "./system-packages.mjs";

export type StoredCharacter = PackageCharacter;
export type GameSystemId = string;
export const gameSystemSchema = z
  .string()
  .refine((id) => packageManifest(id) !== undefined, "This game system is not installed.");

const identity = z.looseObject({ system: gameSystemSchema });
/** Parse the shape for drafts and intermediate form results. */
export const storedCharacterSchema = identity.transform((input, context): StoredCharacter => {
  const result = documentSchema(input.system).safeParse(input);
  if (result.success) return result.data;
  for (const issue of result.error.issues)
    context.addIssue({ code: "custom", path: issue.path, message: issue.message });
  return z.NEVER;
});

export function sameSystem(left: StoredCharacter, right: StoredCharacter) {
  return left.system === right.system && left.edition === right.edition;
}

export function characterRules(character: StoredCharacter) {
  return { systemId: character.system, edition: character.edition };
}

export function browserCharacterUrl(character: StoredCharacter, key: string) {
  return systemPresentation(character.system).browserPath + "?browser=" + encodeURIComponent(key);
}

export function readStoredCharacter(input: unknown, packages: RulesPackages): StoredCharacter {
  const { system } = identity.parse(input);
  const rulesPackage = packages[system];
  if (!rulesPackage) throw new Error("This game system is not installed.");
  return readPackageCharacter(rulesPackage, input).character;
}
