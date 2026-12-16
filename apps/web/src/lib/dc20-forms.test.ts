import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { openRules } from "@dnd/rules-core";
import rules from "../../../../packages/content-dc20-0.10/rules/index.mjs";
import { evaluateCreation } from "../../../../packages/system-workflows/creation.mjs";
import { packageForms, previewForm } from "./package-forms";
import { loadWebData } from "./server-data";
import { installedSystems } from "./system-packages.mjs";

type Build = Record<string, unknown>;

const recorded = (
  JSON.parse(
    readFileSync(new URL("__snapshots__/dc20-package-11.snap", import.meta.url), "utf8"),
  ) as { characters: { id: string; character?: { build: Build } }[] }
).characters.flatMap(({ id, character }) => (character ? [[id, character.build] as const] : []));

const engine = openRules(rules);
const issuesOf = (build: Build) =>
  engine
    .read<{ message: string }[]>("buildIssues", [], {
      character: { build, state: {} },
      packages: [],
    } as never)
    .map(({ message }) => message);
// The checks of release 11 on the former engine.
const formerCreation = installedSystems.get("dc20")?.rules().creation;
const formerIssuesOf = (build: Build) =>
  formerCreation
    ? evaluateCreation(formerCreation, build).issues.map(({ message }) => message)
    : [];

const first = recorded[0]?.[1] ?? {};
const invalid: [string, Build][] = [
  [
    "overspent attributes",
    { ...first, attributes: { Might: 3, Agility: 3, Intelligence: 0, Charisma: 0 } },
  ],
  [
    "an attribute above 3",
    { ...first, attributes: { Might: 4, Agility: 0, Intelligence: 0, Charisma: 0 } },
  ],
  [
    "a broken standard array",
    {
      ...first,
      method: "standard",
      attributes: { Might: 2, Agility: 2, Intelligence: 1, Charisma: -1 },
    },
  ],
  [
    "too many trades",
    {
      ...first,
      trades: [
        { name: "Blacksmithing", rank: 2 },
        { name: "Alchemy", rank: 1 },
      ],
    },
  ],
  [
    "too many languages",
    {
      ...first,
      languages: [
        { name: "Elvish", rank: 2 },
        { name: "Dwarvish", rank: 1 },
      ],
    },
  ],
  ["an unknown class", { ...first, className: "Pirate" }],
  [
    "a Cleric Order on a Champion",
    { ...first, className: "Champion", order: { divineDamage: "Fire" } },
  ],
  ["adept skills without the skill", { ...first, skills: ["Stealth"], adeptSkills: ["Athletics"] }],
];

describe("DC20 builds on the shared rules engine", () => {
  // Release 11 let a Cleric saved before the Cleric choices existed skip them; now a Cleric needs
  // an order, spells and a starting kit.
  const complete = recorded.filter(
    ([, build]) =>
      build.className !== "Cleric" || ["order", "spells", "equipment"].every((id) => id in build),
  );
  it.each(complete)("%s passes the same checks as release 11", (_id, build) => {
    expect(issuesOf(build)).toEqual(formerIssuesOf(build));
    expect(issuesOf(build)).toEqual([]);
  });

  it("reports build issues and resources outside their limits when evaluating", () => {
    const [, build] = complete[0] ?? [];
    const evaluate = (character: object) =>
      engine.evaluate({ character, packages: [] } as never).validations.map(({ code }) => code);
    const state = { health: 1, action: 0, stamina: 0, mana: 0, grit: 0, rest: 0 };
    expect(evaluate({ build, state })).toEqual([]);
    expect(evaluate({ build, state: { ...state, health: 99 } })).toEqual(["DC20_RESOURCE"]);
    expect(evaluate({ build: { ...build, skillConversions: 99 }, state })).toContain("DC20_BUILD");
  });

  it("asks a Cleric saved without them for the Cleric choices", () => {
    expect(issuesOf({ ...first, className: "Cleric" })).toEqual([
      "Review spells.",
      "Review arsenal item 1.",
      "Review arsenal item 2.",
      "Review arsenal item 3.",
      "Review armor.",
      "Review trade tools.",
      "Review held items.",
      "Review divine damage type.",
      "Review domain 1.",
      "Review domain 2.",
    ]);
  });

  it.each(invalid)("reports %s like release 11", (_name, build) => {
    expect(issuesOf(build).length).toBeGreaterThan(0);
    expect(new Set(issuesOf(build))).toEqual(new Set(formerIssuesOf(build)));
  });
});

describe("DC20 creation forms", () => {
  const rulesPackage = loadWebData().rulesPackages.dc20;
  if (!rulesPackage) throw new Error("DC20 is not installed.");
  const create = packageForms(rulesPackage).form("create");
  const options = { id: "character-aster" };

  it("creates a Cleric with its order, spells and starting kit", () => {
    let draft = create.start(options);
    const act = (action: string, value: unknown, ...args: unknown[]) => {
      draft = create.act(draft, action, { value, args }, options);
    };
    act("setName", "Aster");
    act("setValue", "Cleric", ["className"]);
    expect(create.issues(draft, options)).toEqual([
      "Review spells.",
      "Review divine damage type.",
      "Review domain 1.",
      "Review domain 2.",
    ]);
    act("setValue", "Radiant", ["order", "divineDamage"]);
    act("setValue", "magic", ["order", "first", "domain"]);
    act("setValue", "Healing", ["order", "first", "tag"]);
    act("setValue", "dc20.spell.heal", ["order", "first", "spell"]);
    act("setValue", "peace", ["order", "second", "domain"]);
    act("setValue", "parry", ["order", "second", "maneuver"]);
    const spells = ["dc20.spell.cleanse", "dc20.spell.mass-heal", "dc20.spell.bless"];
    act("setValue", [...spells, "dc20.spell.heal"], ["spells"]);
    expect(create.issues(draft, options)).toEqual([
      "Choose a different spell for each learned spell.",
    ]);
    act("setValue", [...spells, "dc20.spell.light"], ["spells"]);
    const { character, issues } = previewForm(rulesPackage, "create", draft, options);
    expect(issues).toEqual([]);
    expect(character).toMatchObject({
      system: "dc20",
      id: "character-aster",
      name: "Aster",
      build: { className: "Cleric", equipment: { armor: "defensive" } },
      state: { health: 10, mana: 7 },
    });

    // A Champion keeps no Cleric choices.
    act("setValue", "Champion", ["className"]);
    const champion = previewForm(rulesPackage, "create", draft, options).character;
    expect(champion?.build).not.toHaveProperty("order");
    expect(champion?.build).not.toHaveProperty("spells");
  });

  it("keeps spent points when an edit raises a maximum", () => {
    const [, build] = recorded[0] ?? [];
    const character = {
      system: "dc20",
      edition: "0.10",
      schemaVersion: "0.1.0",
      id: "character-rook",
      name: "Rook",
      build,
      state: { health: 5, action: 4, stamina: 0, mana: 0, grit: 2, rest: 11 },
    };
    const edit = packageForms(rulesPackage).form("edit");
    const editOptions = { character, id: character.id };
    let draft = edit.start(editOptions);
    draft = edit.act(
      draft,
      "setNumber",
      { value: "3", args: [["attributes", "Might"]] },
      editOptions,
    );
    const { character: saved } = previewForm(rulesPackage, "edit", draft, editOptions);
    expect(saved?.id).toBe("character-rook");
    expect((saved as { state: { health: number } } | undefined)?.state.health).toBe(5);
  });
});
