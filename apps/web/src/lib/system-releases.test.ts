import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  campaignRuleVersions,
  documentSystem,
  loadCampaignSystems,
  parseRulesCharacter,
  resolveCampaignPin,
} from "../../scripts/campaign-rules.mjs";
import { loadSystemReleases } from "../../scripts/system-releases.mjs";

// Campaign databases hold these digests. Append new ones; never change an existing one.
const releasedDigests = {
  dc20: {
    "1": "0744a63041bb9361f32c7aba1b0d632ef8d40cc06d2fd128f2821d537adfac51",
    "2": "3739e32ff309f3ead8fd49a181e05cd267a06cc17d82baa5122b630011e0ba6c",
    "3": "b8d350c1237d31b17b7089eb4ceff9d1706f296d1fa298eee48cc949a8a854f3",
    "4": "3929736d80e48a7d71baf9f513c7ce845e04345e50e3129ae5bc674af3f5bd9b",
    "5": "f11c61690b3606a78a76e18e68348d8e8d91b671fcaa0001ff62eb24a99bd6af",
    "6": "d9a1621cb0a4e8feb9f20aca326de35a5f0d5b533fb8cc1e712ed9349ff27b0c",
    "7": "73362a0c9eb0fa54744c302fc24e25c726698881e6aeae255e2f50eec8893f18",
    "8": "4e296656a95e390fd113d1da3a190b5e0263fbea21456a0fb8972178d7101620",
    "9": "5561fc1681c43885a52fee2c713b863e96db9b52e86aa7d1171b7961d2d2fab9",
    "10": "2a4e907ff748a2a52539aaf4d874ac350d303954f5c5b6f0528333ae8fdf75eb",
  },
  dnd5e: {
    "0.1.0": "321aa3e3d2dedb6b296034acdb7a5dff5bf93a3ca21ef3456b5318975bf55d9f",
  },
};

interface Pin {
  systemId: string;
  edition: string;
  packageVersion: string;
  engineVersion: string;
  bundleDigest: string;
}
const systems = loadCampaignSystems() as unknown as Record<string, Pin & { previous?: Pin[] }>;

describe("released game systems", () => {
  it("keeps every digest that campaigns are pinned to", () => {
    const declared = [...loadSystemReleases().values()].map(({ systemId, releases }) => [
      systemId,
      Object.fromEntries(releases.map(({ version, bundleDigest }) => [version, bundleDigest])),
    ]);
    expect(Object.fromEntries(declared)).toEqual(releasedDigests);
    expect(
      [...loadSystemReleases().values()].flatMap(({ releases }) =>
        releases.filter(({ released }) => !released),
      ),
    ).toEqual([]);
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
      // Campaigns created before package versions were stored.
      expect(resolveCampaignPin(systems, { ...rules, packageVersion: null })).toBe(rules);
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
