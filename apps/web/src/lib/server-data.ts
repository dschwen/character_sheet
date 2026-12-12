import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { characterDocumentSchema, type CharacterDocument } from "@dnd/character-model";
import { loadSrdPackage, repositoryRoot } from "../../scripts/campaign-rules.mjs";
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

  return { rulesPackage: loadSrdPackage(), fixtures };
}
