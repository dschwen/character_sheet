import { openRules } from "@dnd/rules-core";
import dnd from "../../../../packages/content-srd-5.2.1/index.mjs";
import dc20 from "../../../../packages/content-dc20-0.10/index.mjs";
import { composeReleases } from "../../../../packages/system-workflows/releases.mjs";
import { systemPresentationSchema } from "../../../../packages/system-workflows/presentation.mjs";
import { loadSystem } from "../../../../packages/system-workflows/system.mjs";

/** @typedef {import("../../../../packages/system-workflows/system.mjs").SystemRules} SystemRules */
/** @typedef {import("../../../../packages/system-workflows/document.mjs").SystemCharacter} SystemCharacter */

// Packages on the former engine. Every installed system now runs on the shared engine.
/** @type {{ releases: { releases: unknown[], systemId: string, edition: string, label: string }, presentation: unknown, files: Record<string, unknown> }[]} */
const packages = [];

/** @param {typeof packages[number]} source */
function install({ releases: { releases, ...system }, presentation, files }) {
  const contents = new Map(Object.entries(files));
  const definitions = composeReleases(releases, (file) => {
    if (!contents.has(file)) throw new Error(`${system.systemId} does not export ${file}.`);
    return contents.get(file);
  });
  /** @type {Map<string, SystemRules>} */
  const loaded = new Map();
  return {
    presentation: systemPresentationSchema.parse(presentation),
    /** The rules of one release, the newest by default.
     * @param {string} [version] */
    rules(version = definitions.at(-1)?.version ?? "") {
      let rules = loaded.get(version);
      if (!rules) {
        const release = definitions.find((release) => release.version === version);
        if (!release) throw new Error(`${system.label} has no release ${version}.`);
        rules = loadSystem(system, release.definition);
        loaded.set(version, rules);
      }
      return rules;
    },
  };
}

/** @typedef {ReturnType<typeof install>} InstalledSystem */

/** Systems defined by package data, by system ID. */
export const installedSystems = new Map(
  packages.map((source) => [source.releases.systemId, install(source)]),
);

/** @param {string} systemId */
export function installedSystem(systemId) {
  const system = installedSystems.get(systemId);
  if (!system) throw new Error(`No package is installed for ${systemId}.`);
  return system;
}

// Packages whose rules, sheet and forms run on the shared engine. Add a package here to install it.
const manifests = [dnd, dc20];

/** @typedef {typeof manifests[number]} PackageManifest */

/** The package that installs a system, by system ID.
 * @param {string} systemId @returns {PackageManifest | undefined} */
export function packageManifest(systemId) {
  return manifests.find(({ releases }) => releases.systemId === systemId);
}

/** The installed packages that run on the shared engine. */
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
