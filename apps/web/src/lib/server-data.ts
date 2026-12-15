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

export interface WebData {
  rulesPackage: LoadedRulesPackage;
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

  // The site's own sheet uses the first package on the shared engine.
  const [first] = enginePackages;
  const system = first && loadSystemReleases(repositoryRoot).get(first.releases.systemId);
  if (!system) throw new Error("No package on the shared engine is installed.");
  return { rulesPackage: loadPackageContent(system.directory), fixtures };
}
