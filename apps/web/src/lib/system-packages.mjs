import { openRules } from "@dnd/rules-core";
import dnd from "../../../../packages/content-srd-5.2.1/index.mjs";
import dc20 from "../../../../packages/content-dc20-0.10/index.mjs";

// The installed packages. Their rules, sheets and forms run on the shared engine. Add a package
// here to install it in the browser; the campaign server finds packages on disk.
const manifests = [dnd, dc20];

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
