import dc20 from "../../../../packages/content-dc20-0.10/index.mjs";
import { composeReleases } from "../../../../packages/system-workflows/releases.mjs";
import { systemPresentationSchema } from "../../../../packages/system-workflows/presentation.mjs";
import { loadSystem } from "../../../../packages/system-workflows/system.mjs";

/** @typedef {import("../../../../packages/system-workflows/system.mjs").SystemRules} SystemRules */
/** @typedef {import("../../../../packages/system-workflows/document.mjs").SystemCharacter} SystemCharacter */

// Add a package here to install its system in the browser. The server finds packages on disk.
const packages = [dc20];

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
