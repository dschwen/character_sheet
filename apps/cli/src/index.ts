import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import {
  characterDocumentShape,
  readCharacter,
} from "../../../packages/system-workflows/character-document.mjs";
import { z } from "zod";
import { authoringIrSchema, contentEntitySchema, packageManifestSchema } from "@dnd/content-schema";
import type { CharacterEvaluation, LoadedRulesPackage } from "@dnd/rules-api";
import { openRules } from "@dnd/rules-core";

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

function loadRulesPackage(root: string): LoadedRulesPackage {
  const authoringRoot = resolve(root, "authoring-ir");
  return {
    manifest: packageManifestSchema.parse(readJson(resolve(root, "manifest.json"))),
    entities: contentEntitySchema.array().parse(readJson(resolve(root, "entities.json"))),
    authoringIr: readdirSync(authoringRoot)
      .filter((file) => file.endsWith(".json"))
      .sort()
      .map((file) => authoringIrSchema.parse(readJson(resolve(authoringRoot, file)))),
  };
}

function printSummary(name: string, evaluation: CharacterEvaluation) {
  console.log(name);
  for (const [key, value] of Object.entries(evaluation.facts))
    if (!Object.hasOwn(evaluation.values, key)) console.log(`${key} = ${JSON.stringify(value)}`);
  for (const [key, derived] of Object.entries(evaluation.values))
    console.log(`${key} = ${JSON.stringify(derived.value)}`);
  for (const issue of evaluation.validations)
    console.log(`${issue.code} — ${issue.message.en ?? ""}`);
}

function usage(): never {
  console.error(
    "Usage: pnpm character <character.json> [--json] [--content <generated-package-directory>]",
  );
  process.exit(2);
}

/** Finds the installed package whose manifest matches the document. */
function installedContent(system: string, edition: string): string | undefined {
  const packages = resolve(process.cwd(), "packages");
  return readdirSync(packages, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => resolve(packages, name, "generated"))
    .find((directory) => {
      try {
        return (
          packageManifestSchema.parse(readJson(resolve(directory, "manifest.json"))).ruleset ===
          `${system}-${edition}`
        );
      } catch {
        return false;
      }
    });
}

try {
  const [characterPath, ...options] = process.argv.slice(2);
  if (!characterPath || characterPath.startsWith("--")) usage();
  const input = readJson(resolve(characterPath));
  const { system, edition } = z.object({ system: z.string(), edition: z.string() }).parse(input);
  const contentOption = options.indexOf("--content");
  const contentRoot =
    contentOption < 0 ? installedContent(system, edition) : options[contentOption + 1];
  if (contentRoot === undefined) {
    if (contentOption >= 0) usage();
    throw new Error(`No rules package installed for ${system} (${edition}).`);
  }
  // The package's manifest lists its rules beside the content.
  const { default: manifest } = (await import(
    pathToFileURL(resolve(contentRoot, "..", "index.mjs")).href
  )) as {
    default: {
      rules: object;
      releases: { systemId: string; edition: string };
      document: { schemaVersion: string; build?: object; state?: object };
    };
  };
  const pack = loadRulesPackage(resolve(contentRoot));
  const schema = characterDocumentShape({ ...manifest.releases, ...manifest.document });
  const engine = openRules(manifest.rules);
  const { character, evaluation } = readCharacter(schema, input, (character) =>
    engine.evaluate({ character, packages: [pack] }),
  );
  if (options.includes("--json")) console.log(JSON.stringify(evaluation, null, 2));
  else printSummary(character.name, evaluation);
} catch (error) {
  console.error(error instanceof Error ? error.message : "The character could not be read.");
  process.exitCode = 1;
}
