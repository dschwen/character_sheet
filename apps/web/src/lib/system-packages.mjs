import {
  characterDocumentShape,
  readCharacter,
} from "../../../../packages/system-workflows/character-document.mjs";
import { openRules } from "@dnd/rules-core";
import { manifests } from "./installed-packages.mjs";

/** @typedef {typeof manifests[number]} PackageManifest */

/** The package that installs a system, by system ID.
 * @param {string} systemId @returns {PackageManifest | undefined} */
export function packageManifest(systemId) {
  return manifests.find(({ releases }) => releases.systemId === systemId);
}

/** The installed packages. */
export const enginePackages = manifests;

/** The package whose content a loaded rules package holds, found by its ruleset.
 * @param {{ manifest: { ruleset: string } }} rulesPackage @returns {PackageManifest} */
export function manifestOf(rulesPackage) {
  const found = manifests.find(
    ({ releases }) => `${releases.systemId}-${releases.edition}` === rulesPackage.manifest.ruleset,
  );
  if (!found) throw new Error(`No package is installed for ${rulesPackage.manifest.ruleset}.`);
  return found;
}

/** The rules engine of a loaded rules package.
 * @param {{ manifest: { ruleset: string } }} rulesPackage */
export function rulesEngineOf(rulesPackage) {
  return openRules(manifestOf(rulesPackage).rules);
}

const schemas = new Map(
  manifests.map(({ releases, document }) => [
    releases.systemId,
    characterDocumentShape({ ...releases, ...document }),
  ]),
);

/** @param {string} id */
export function documentSchema(id) {
  const schema = schemas.get(id);
  if (!schema) throw new Error("This game system is not installed.");
  return schema;
}

/** @param {import("@dnd/rules-api").LoadedRulesPackage} rulesPackage
 * @param {unknown} input */
export function readPackageCharacter(rulesPackage, input) {
  const { releases } = manifestOf(rulesPackage);
  return readCharacter(documentSchema(releases.systemId), input, (character) =>
    rulesEngineOf(rulesPackage).evaluate({ character, packages: [rulesPackage] }),
  );
}

/** State changes are package data. A target may also be the actor, so combine all changes before validation.
 * @param {import("@dnd/rules-api").LoadedRulesPackage} rulesPackage
 * @param {import("../../../../packages/system-workflows/character-document.mjs").PackageCharacter} character
 * @param {import("zod").JSONType} changes */
export function applyStateChanges(rulesPackage, character, changes) {
  const { campaign } = manifestOf(rulesPackage);
  if (!("sheet" in campaign) || !campaign.sheet.applyChanges)
    throw new Error("The package has no rule for applying these changes.");
  /** @type {import("zod").JSONType} */
  const state = rulesEngineOf(rulesPackage).read(campaign.sheet.applyChanges, [changes], {
    character,
    packages: [rulesPackage],
  });
  return { ...character, state };
}
