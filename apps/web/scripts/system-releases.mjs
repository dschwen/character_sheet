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
        // The pin stored by campaigns that predate content digests.
        bundleDigest: sha256.optional(),
      })
      .strict()
      .array()
      .min(1)
      .refine(
        (releases) => new Set(releases.map(({ version }) => version)).size === releases.length,
        "Release versions must be unique.",
      ),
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
 * Reads every game system that declares releases. A content digest covers the release's own data
 * and that of every earlier release. Data that differs from its record gets a new digest, so a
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
      /** @type {unknown} */
      let previous = [system.systemId, system.edition];
      return {
        ...system,
        directory,
        releases: releases.map(({ version, files, contentDigest: recorded, bundleDigest }) => {
          const contentDigest = createHash("sha256")
            .update(JSON.stringify([previous, version, readContent(directory, files)]))
            .digest("hex");
          previous = contentDigest;
          const released = contentDigest === recorded;
          return {
            version,
            files,
            released,
            contentDigest,
            bundleDigest: released ? (bundleDigest ?? contentDigest) : contentDigest,
          };
        }),
      };
    });
  const byId = new Map(systems.map((system) => [system.systemId, system]));
  if (byId.size !== systems.length) throw new Error("Two packages declare the same game system.");
  return byId;
}

/**
 * The identity and pin of one release, the newest by default.
 * @param {ReturnType<typeof loadSystemReleases>} systems @param {string} systemId
 * @param {string} [version]
 */
export function systemRelease(systems, systemId, version) {
  const system = systems.get(systemId);
  const release =
    version === undefined
      ? system?.releases.at(-1)
      : system?.releases.find((release) => release.version === version);
  if (!system || !release) throw new Error(`${systemId} ${version ?? ""} has no release record.`);
  const { edition, label, engineVersion } = system;
  return {
    systemId,
    edition,
    label,
    engineVersion,
    packageVersion: release.version,
    bundleDigest: release.bundleDigest,
  };
}
