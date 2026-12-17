import { createHash } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { readJson, repositoryRoot } from "./campaign-files.mjs";

const label = z.string().min(1);
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const systemSchema = z
  .object({
    systemId: label,
    edition: label,
    label,
    // Change this only when the engine changes results that a pinned campaign relies on.
    engineVersion: label,
    releases: z
      .object({
        version: label,
        // JSON files relative to the package. A trailing slash names a directory of them.
        files: z
          .string()
          .regex(/^([\w-][\w.-]*\/)*([\w-][\w.-]*\.json)?$/)
          .min(1)
          .array()
          .min(1),
        contentDigest: sha256,
      })
      .strict()
      .array()
      .length(1, "Install one release per system."),
  })
  .strict();

/** @param {string} directory @param {readonly string[]} files @returns {[string, unknown][]} */
function readContent(directory, files) {
  return files
    .flatMap((file) =>
      file.endsWith("/")
        ? readdirSync(resolve(directory, file))
            .filter((name) => name.endsWith(".json"))
            .sort()
            .map((name) => file + name)
        : [file],
    )
    .map((file) => [file, /** @type {unknown} */ (readJson(resolve(directory, file)))]);
}

/**
 * Reads one release per game system. Data that differs from its record gets a new digest, so a
 * pinned campaign can never resolve to altered rules.
 */
export function loadSystemReleases(root = repositoryRoot) {
  const packages = resolve(root, "packages");
  const systems = readdirSync(packages)
    .sort()
    .map((name) => resolve(packages, name))
    .filter((directory) => existsSync(resolve(directory, "releases.json")))
    .map((directory) => {
      const { releases, ...system } = systemSchema.parse(
        readJson(resolve(directory, "releases.json")),
      );
      return {
        ...system,
        directory,
        releases: releases.map(({ version, files, contentDigest: recorded }) => {
          const contentDigest = createHash("sha256")
            .update(
              JSON.stringify([
                [system.systemId, system.edition],
                version,
                readContent(directory, files),
              ]),
            )
            .digest("hex");
          return { version, files, released: contentDigest === recorded, contentDigest };
        }),
      };
    });
  const byId = new Map(systems.map((system) => [system.systemId, system]));
  if (byId.size !== systems.length) throw new Error("Two packages declare the same game system.");
  return byId;
}

/**
 * The identity and pin of the installed release.
 * @param {ReturnType<typeof loadSystemReleases>} systems @param {string} systemId
 */
export function systemRelease(systems, systemId) {
  const system = systems.get(systemId);
  const release = system?.releases[0];
  if (!system || !release) throw new Error(`${systemId} has no release record.`);
  const { edition, label, engineVersion } = system;
  return {
    systemId,
    edition,
    label,
    engineVersion,
    packageVersion: release.version,
    bundleDigest: release.contentDigest,
  };
}
