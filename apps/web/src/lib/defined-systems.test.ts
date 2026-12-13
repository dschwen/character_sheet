import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { proposeAttack, resolveAttack } from "../../../../packages/system-workflows/attacks.mjs";
import { evaluateSheet } from "../../../../packages/system-workflows/sheet.mjs";
import { applyPatch, composeReleases } from "../../../../packages/system-workflows/releases.mjs";
import { loadSystem } from "../../../../packages/system-workflows/system.mjs";
import { loadSystemReleases } from "../../scripts/system-releases.mjs";
import dc20 from "../../../../packages/content-dc20-0.10/index.mjs";

const ref = (path: string) => ({ kind: "ref", path });
const isSmith = { kind: "equals", path: "build.calling", value: "Smith" };

/** An invented system with its own attributes, resources and attack. */
const first = {
  document: { schemaVersion: "1" },
  creation: {
    title: "Create a Lantern character",
    editTitle: "Edit Lantern character",
    defaults: { calling: "Scout", grace: 2, gifts: [] },
    catalogs: {
      callings: [{ id: "Scout" }, { id: "Smith" }],
      gifts: [{ id: "Keen" }, { id: "Stout" }],
    },
    sections: [
      {
        id: "basics",
        fields: [
          { path: "calling", label: "Calling", type: "choice", catalog: "callings" },
          { path: "grace", label: "Grace", type: "integer", min: 0, max: 4 },
          { path: "gifts", label: "Gifts", type: "multiple", catalog: "gifts", min: 0, max: 1 },
        ],
      },
    ],
  },
  tables: { calling: { by: "calling", rows: { Scout: { oil: 3 }, Smith: { oil: 5 } } } },
  sheet: {
    schemaVersion: 1,
    facts: { aim: ref("build.grace") },
    resources: { oil: { label: "Oil", min: 0, max: ref("calling.oil") } },
    actions: {
      strike: { type: "roll", label: "Strike", diceSize: 12, modifier: ref("facts.aim") },
    },
    summary: { subtitle: "{build.calling}", readouts: ["Aim {facts.aim}"] },
    panels: [{ id: "lamp", title: "Lamp", blocks: [{ type: "resources", ids: ["oil"] }] }],
  },
};
const second = {
  creation: {
    catalogs: { tools: [{ id: "maul", label: "Maul", use: "weapon", force: 3, harm: "crushing" }] },
    groups: {
      kit: {
        when: isSmith,
        unavailable: "Only a Smith carries a kit.",
        defaults: { tool: "maul", ready: ["main"] },
        adopt: "setup",
      },
    },
    sections: {
      basics: { fields: { gifts: { max: { kind: "if", when: isSmith, then: 2, else: 1 } } } },
      kit: {
        id: "kit",
        group: "kit",
        fields: [
          { path: "kit.tool", label: "Tool", type: "choice", catalog: "tools" },
          { path: "kit.ready", label: "Ready", type: "multiple", catalog: "hands", min: 0, max: 1 },
        ],
      },
    },
  },
  items: {
    tools: {
      catalog: "tools",
      slots: [{ id: "main", path: "kit.tool" }],
      selectedIn: "kit.ready",
    },
  },
  attack: {
    id: "lantern.strike",
    items: "tools",
    where: { property: "use", equals: "weapon" },
    check: "strike",
    resource: "oil",
    cost: 2,
    damage: { property: "force", type: "harm" },
    damageStep: 4,
    criticalBonus: 1,
    sourcePages: [1],
    defense: { label: "Ward", max: 30 },
    outcomes: {
      hits: ["Struck", "Crushed"],
      miss: "Dodged",
      critical: { label: "Blazing strike", note: "Burns" },
      criticalMiss: { label: "Fumble", note: "Drop the tool" },
    },
    unavailable: "Ready a tool and keep 2 Oil.",
  },
};
const patched = applyPatch(second, {
  creation: { catalogs: { hands: [{ id: "main", label: "Main hand" }] } },
});
const identity = { systemId: "lantern", edition: "1", label: "Lantern" };
const [older, newer] = composeReleases(
  [
    { version: "1", files: ["first"] },
    { version: "2", files: ["second"] },
  ],
  (file) => (file === "first" ? first : patched),
).map(({ definition }) => loadSystem(identity, definition));
if (!older || !newer?.attack) throw new Error("Expected both Lantern releases.");

describe("a system defined only by package data", () => {
  it("creates, validates and edits characters", () => {
    const scout = older.makeCharacter("Wick", older.creation.defaults);
    expect(scout).toMatchObject({ system: "lantern", state: { oil: 3 } });
    expect(newer.schema.parse(scout)).toEqual(scout);
    const smith = newer.makeCharacter(
      "Wick",
      {
        ...scout.build,
        calling: "Smith",
        gifts: ["Keen", "Stout"],
        kit: second.creation.groups.kit.defaults,
      },
      scout,
    );
    expect(smith).toMatchObject({ id: scout.id, state: { oil: 3 } });
    expect(older.schema.safeParse(smith).success).toBe(false);
    expect(
      newer.schema.safeParse({ ...smith, build: { ...smith.build, calling: "Scout" } }).error
        ?.issues[0]?.message,
    ).toBe("Review gifts.");
    expect(newer.schema.safeParse({ ...smith, state: { oil: 6 } }).success).toBe(false);
  });

  it("attacks with the package's items, costs and wording", () => {
    const { attack } = newer;
    if (!attack) return;
    const smith = newer.makeCharacter("Wick", {
      calling: "Smith",
      grace: 2,
      gifts: [],
      kit: second.creation.groups.kit.defaults,
    });
    const inputs = newer.sheetInputs(smith);
    expect(evaluateSheet(newer.sheetDefinition, inputs).read("facts.aim")).toBe(2);
    const proposal = proposeAttack(attack, newer.sheetDefinition, inputs, {
      slot: "main",
      defense: 8,
      advantage: 0,
    });
    if (!proposal) throw new Error("The readied maul should be usable.");
    expect(proposal.changes).toEqual({ oil: 3 });
    expect(resolveAttack(proposal, [11]).detail).toBe("Ward 8 · Crushed · 4 crushing damage");
    expect(resolveAttack(proposal, [2]).detail).toBe("Ward 8 · Dodged");
  });

  it("rejects definitions with unknown references", () => {
    const broken = (patch: object) => () =>
      loadSystem(identity, applyPatch(applyPatch(first, patched), patch));
    expect(broken({})).not.toThrow();
    expect(broken({ lists: { gifts: ["gift"] } })).toThrow("Unknown build path gift");
    expect(broken({ tables: { calling: { rows: { Smith: null } } } })).toThrow(
      "Missing calling row",
    );
    expect(
      broken({ creation: { groups: { kit: { when: { ...isSmith, path: "build.caling" } } } } }),
    ).toThrow("Unknown path build.caling");
    expect(broken({ attack: { resource: "fuel" } })).toThrow("attack references missing");
  });
});

describe("release changes", () => {
  const base = { list: [{ id: "a", n: 1 }, { id: "c" }], terms: [5, 6], rule: { kind: "x", p: 1 } };

  it("merges objects and edits lists by ID or position", () => {
    expect(
      applyPatch(base, {
        list: { a: { n: 2 }, b: { $after: "a", id: "b" }, c: null },
        terms: { "2": 7 },
        rule: { kind: "y" },
      }),
    ).toEqual({ list: [{ id: "a", n: 2 }, { id: "b" }], terms: [5, 6, 7], rule: { kind: "y" } });
    expect(base.list).toHaveLength(2);
  });

  it("rejects a change to an entry that does not exist", () => {
    expect(() => applyPatch(base, { list: { z: { n: 1 } } })).toThrow("unknown entry z");
    expect(() => applyPatch(base, { terms: { "4": 1 } })).toThrow("unknown entry 4");
  });
});

describe("installed packages", () => {
  it("gives the browser the same release files as the server", () => {
    const { releases } = loadSystemReleases().get(dc20.releases.systemId) ?? { releases: [] };
    expect(Object.keys(dc20.files)).toEqual(releases.flatMap(({ files }) => files));
  });

  it("keeps data-defined systems out of shared code", () => {
    const named = ["packages/system-workflows", "apps/web/scripts", "apps/web/src"].flatMap(
      (directory) => {
        const root = new URL(`../../../../${directory}/`, import.meta.url);
        return readdirSync(root, { recursive: true, encoding: "utf8" })
          .filter((file) => /\.(mjs|tsx?)$/.test(file) && !file.endsWith(".test.ts"))
          .filter((file) => /dc20/i.test(file + readFileSync(new URL(file, root), "utf8")))
          .map((file) => `${directory}/${file}`)
          .sort();
      },
    );
    expect(named).toEqual([
      // The old address of the sheet page.
      "apps/web/src/app/dc20-sheet/page.tsx",
      // The list of installed packages.
      "apps/web/src/lib/system-packages.mjs",
    ]);
  });
});
