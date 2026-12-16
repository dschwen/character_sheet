import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { characterDocumentSchema, type CharacterDocument } from "@dnd/character-model";
import { loadPackageContent, repositoryRoot } from "../../scripts/campaign-rules.mjs";
import { loadSystemReleases } from "../../scripts/system-releases.mjs";
import { enginePackages } from "./system-packages.mjs";
import { classSummary } from "./presentation";
import type { LoadedRulesPackage } from "@dnd/rules-api";

export interface FixtureOption {
  filename: string;
  label: string;
  character: CharacterDocument;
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
  const fixtures = readdirSync(fixturesRoot)
    .filter((filename) => filename.endsWith(".json"))
    .sort()
    .map((filename) => {
      const character = characterDocumentSchema.parse(readJson(resolve(fixturesRoot, filename)));
      return { filename, character, label: `${character.name} · ${classSummary(character)}` };
    });

  return { rulesPackages: loadRulesPackages(), fixtures };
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
