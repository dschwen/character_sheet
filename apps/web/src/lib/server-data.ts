import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { readStoredCharacter, type StoredCharacter } from "./stored-character";
import { loadPackageContent, repositoryRoot } from "../../scripts/campaign-rules.mjs";
import { loadSystemReleases } from "../../scripts/system-releases.mjs";
import { enginePackages, manifestOf, rulesEngineOf } from "./system-packages.mjs";

import type { LoadedRulesPackage } from "@dnd/rules-api";

export interface FixtureOption {
  filename: string;
  label: string;
  character: StoredCharacter;
}

/** The content of each installed package on the shared engine, by system ID. */
export type RulesPackages = Readonly<Record<string, LoadedRulesPackage>>;

export interface WebData {
  rulesPackages: RulesPackages;
  fixtures: FixtureOption[];
}

const fixturesRoot = resolve(repositoryRoot, "packages/test-fixtures/characters");

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8")) as unknown;
}

export function loadWebData(): WebData {
  const rulesPackages = loadRulesPackages();
  const fixtures = readdirSync(fixturesRoot)
    .filter((filename) => filename.endsWith(".json"))
    .sort()
    .map((filename) => {
      const character = readStoredCharacter(
        readJson(resolve(fixturesRoot, filename)),
        rulesPackages,
      );
      const pack = rulesPackages[character.system];
      if (!pack) throw new Error("Missing fixture package.");
      const { presentation } = manifestOf(pack);
      const summary =
        "summaryRule" in presentation
          ? rulesEngineOf(pack).read<string>(presentation.summaryRule, [], {
              character,
              packages: [pack],
            })
          : presentation.shortLabel;
      return { filename, character, label: `${character.name} · ${summary}` };
    });

  return { rulesPackages, fixtures };
}

/** Reads the content of every installed package on the shared engine. */
export function loadRulesPackages(): RulesPackages {
  const systems = loadSystemReleases(repositoryRoot);
  return Object.fromEntries(
    enginePackages.map(({ releases: { systemId } }) => {
      const system = systems.get(systemId);
      if (!system) throw new Error(`${systemId} has no release record.`);
      return [systemId, loadPackageContent(system.directory)];
    }),
  );
}
