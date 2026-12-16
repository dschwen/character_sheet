import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  campaignRuleVersions,
  documentSystem,
  loadCampaignSystems,
  parseRulesCharacter,
  resolveCampaignPin,
} from "../../scripts/campaign-rules.mjs";
import type { CharacterDocument } from "@dnd/character-model";
import {
  evaluateCharacter,
  proposeRest,
} from "../../../../packages/rules-core/src/test/dnd/index.js";
import { loadDndData } from "./dnd-test-data";
import { loadSystemReleases } from "../../scripts/system-releases.mjs";

interface Release {
  files: string[];
}
interface Pin {
  systemId: string;
  edition: string;
  packageVersion: string;
  engineVersion: string;
  bundleDigest: string;
}
const systems = loadCampaignSystems() as unknown as Record<string, Pin & { previous?: Pin[] }>;
const packages = fileURLToPath(new URL("../../../../packages/", import.meta.url));

/** The JSON files of a package that no release covers. */
function unreleasedFiles({ directory, releases }: { directory: string; releases: Release[] }) {
  const released = releases.flatMap(({ files }) => files);
  return readdirSync(directory, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".json") && !file.startsWith("node_modules"))
    .filter((file) => !released.some((name) => name === file || name === dirname(file) + "/"))
    .sort();
}

describe("released game systems", () => {
  it("records the digest of the installed data", () => {
    // A failure means that released data changed. Give the changed data a new version and digest.
    for (const { systemId, releases } of loadSystemReleases().values())
      for (const { version, released, contentDigest } of releases)
        expect({ systemId, version, released, contentDigest }).toMatchObject({ released: true });
  });

  it("covers every file that can change a result", () => {
    const unreleased = [...loadSystemReleases().values()].map((system) => [
      system.systemId,
      [...new Set(unreleasedFiles(system).map((file) => file.replace(/\/.*/, "/")))],
    ]);
    expect(Object.fromEntries(unreleased)).toEqual({
      // DC20's rules on the shared engine join a release when campaigns switch to them.
      dc20: ["creation/", "generated/", "presentation.json", "releases.json", "rules/", "sheet/"],
      // The forms and the sheet only prepare a character, and the rules check every saved one.
      // `generated` also holds extraction reports and copies split by type.
      dnd5e: [
        "creation/",
        "generated/",
        "package.json",
        "presentation.json",
        "releases.json",
        "sheet.json",
        "sheet/",
      ],
    });
  });

  it("installs rules for every declared release and resolves their pins", () => {
    for (const { systemId, releases } of loadSystemReleases().values()) {
      const rules = systems[systemId];
      if (!rules) throw new Error("No rules for " + systemId);
      const installed = campaignRuleVersions<Pin>(rules);
      expect(installed.map(({ packageVersion }) => packageVersion)).toEqual(
        releases.map(({ version }) => version).reverse(),
      );
      for (const pin of installed) expect(resolveCampaignPin(systems, pin)).toBe(pin);
    }
  });

  it("keeps a campaign on its release until released data changes", () => {
    const root = mkdtempSync(join(tmpdir(), "releases-"));
    try {
      mkdirSync(join(root, "packages"));
      for (const name of ["content-dc20-0.10", "content-srd-5.2.1"])
        cpSync(join(packages, name), join(root, "packages", name), {
          recursive: true,
          filter: (file) => basename(file) !== "node_modules",
        });
      const dc20 = join(root, "packages/content-dc20-0.10");
      const write = (file: string, value: unknown) => {
        writeFileSync(join(dc20, file), JSON.stringify(value));
      };
      const read = (file: string) =>
        JSON.parse(readFileSync(join(dc20, file), "utf8")) as Record<string, unknown>;
      const load = () =>
        loadCampaignSystems(root) as unknown as Record<string, Pin & { previous: Pin[] }>;
      const pin = load().dc20;
      if (!pin) throw new Error("DC20 is missing.");

      const { releases, ...system } = read("releases.json");
      write("next.json", { sheet: { summary: { subtitle: "Next" } } });
      const next = { version: "next", files: ["next.json"], contentDigest: "0".repeat(64) };
      write("releases.json", { ...system, releases: [...(releases as object[]), next] });
      expect(load().dc20?.packageVersion).toBe("next");
      expect(resolveCampaignPin(load(), pin)).toMatchObject({
        packageVersion: pin.packageVersion,
        bundleDigest: pin.bundleDigest,
      });

      write("campaign.json", { ...read("campaign.json"), timing: undefined });
      expect(resolveCampaignPin(load(), pin)).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true });
    }
  });
});

// Code is outside the digests. When one of these changes, update the snapshot if a pinned campaign
// keeps its results, such as for an added field. Otherwise change engineVersion in releases.json.
describe("released character evaluation", () => {
  const directory = new URL("../../../../packages/test-fixtures/characters/", import.meta.url);
  it.each(readdirSync(directory))("evaluates %s as released", async (file) => {
    const input = JSON.parse(readFileSync(new URL(file, directory), "utf8")) as unknown;
    const rules = systems[String(documentSystem(input))];
    const { evaluation } = parseRulesCharacter(rules, input) as unknown as {
      evaluation: Record<string, unknown>;
    };
    // Traces explain the values and may be reworded.
    const lines = Object.entries(evaluation)
      .filter(([key]) => key !== "traces")
      .map(([key, value]) => `${key}: ${JSON.stringify(value)}\n`);
    await expect(lines.join("")).toMatchFileSnapshot(
      `__snapshots__/evaluation-${file.replace(/\.json$/, "")}.snap`,
    );
  });
});

describe("released rests", () => {
  const { fixtures, rulesPackage } = loadDndData();
  const packages = [rulesPackage];
  it.each(fixtures)("rests $filename as released", async ({ filename, character }) => {
    const { resources, spellcasting } = evaluateCharacter({ character, packages });
    const classId = character.build.levels[0]?.classId ?? "";
    const tired: CharacterDocument = {
      ...character,
      state: {
        ...character.state,
        currentHitPoints: 1,
        temporaryHitPoints: 3,
        exhaustion: 2,
        concentrationSpellId: "srd521.spell.bless",
        expendedHitDice: {},
        expendedResources: Object.fromEntries(
          resources.map(({ id, maximum }) => [id, Math.min(2, maximum)]),
        ),
        expendedSpellSlots: Object.fromEntries(
          (spellcasting?.slots ?? []).map(({ id }) => [id, 1]),
        ),
      },
    };
    const input = { character: tired, packages };
    const lines = [
      proposeRest(input, { event: "short-rest", hitDice: [{ classId, rolls: [4] }] }),
      proposeRest(input, { event: "long-rest" }),
    ].flatMap(({ event, applicable, changes }) => [
      `${event}: ${String(applicable)}\n`,
      ...changes.map(
        ({ path, before, after }) =>
          `  ${path}: ${JSON.stringify(before)} -> ${JSON.stringify(after)}\n`,
      ),
    ]);
    await expect(lines.join("")).toMatchFileSnapshot(
      `__snapshots__/rest-${filename.replace(/\.json$/, "")}.snap`,
    );
  });
});
