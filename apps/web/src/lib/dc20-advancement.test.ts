import { describe, expect, it } from "vitest";
import {
  checkModifier,
  dc20Document,
  defaultBuild,
  engine,
  evaluateDc20,
  factsOf,
  inputOf,
  makeDc20Character,
  validationCodes,
  type Dc20Character,
} from "../test/dc20-rules.mjs";
import { packageForms, completeForm, openPackageForm } from "./package-forms";
import { loadRulesPackages } from "./server-data";
import { parseRulesCharacter, loadCampaignSystems } from "../../scripts/campaign-rules.mjs";

const installed = loadRulesPackages().dc20;
if (!installed) throw new Error("Missing DC20 package.");
const pkg = installed;
const forms = packageForms(pkg);
const advance = forms.form("advance");
const campaign = loadCampaignSystems().dc20;
const rook = makeDc20Character("Rook", defaultBuild);
const cleric = {
  className: "Cleric",
  spells: ["heal", "mass-heal", "bless", "light"].map((id) => "dc20.spell." + id),
  order: {
    divineDamage: "Radiant",
    first: { domain: "life" },
    second: { domain: "peace", maneuver: "parry" },
  },
};
function session(character: Dc20Character, choices: Record<string, unknown> = {}) {
  const options = { character, id: character.id };
  let draft = advance.start(options);
  function set(key: string, value: unknown, keys = ["advancement", key]) {
    draft = advance.act(draft, "setValue", { args: [keys], value }, options);
  }
  for (const [key, value] of Object.entries(choices)) set(key, value);
  return {
    set,
    issues: () => advance.issues(draft, options),
    complete: () =>
      dc20Document.parse(completeForm(pkg, "advance", draft, options)) as Dc20Character,
  };
}
const martial = { path: "martial", talent: "ancestry", maneuvers: ["heroic-bash"] };
const magic = {
  path: "spellcaster",
  talent: "ancestry",
  list: "Cleric",
  spells: ["dc20.spell.heal"],
};
const gains = {
  Barbarian: 2,
  Bard: 1,
  Champion: 2,
  Cleric: 1,
  Commander: 2,
  Druid: 1,
  Hunter: 2,
  Monk: 2,
  Rogue: 1,
  Sorcerer: 1,
  Spellblade: 1,
  Warlock: 1,
  Wizard: 1,
};

describe("DC20 level 2", () => {
  it.each(Object.entries(gains))(
    "fits %s's class table and preserves spent resources",
    (className, gain) => {
      const base = makeDc20Character("River", {
        ...defaultBuild,
        ...(className === "Cleric" ? cleric : { className }),
      });
      base.state.health -= 3;
      base.state.rest -= 2;
      base.state.stamina = 0;
      base.state.action = 2;
      base.state.temp = 2;
      base.state.recovery = { shorts: 1, long: false, half: "none", dc: 15 };
      const result = session(base, {
        ...martial,
        ...(className === "Sorcerer" ? { meta: ["Distant", "Subtle"] } : {}),
      });
      expect(result.issues()).toEqual([]);
      const next = result.complete();
      expect(next.id).toBe(base.id);
      expect(next.build.level).toBe(2);
      expect(next.state).toEqual({
        ...base.state,
        health: base.state.health + gain,
        rest: base.state.rest + gain,
        stamina: 1,
      });
      expect(factsOf(next).maneuvers).toBe((factsOf(base).maneuvers ?? 0) + 1);
      expect(parseRulesCharacter(campaign, next).character).toEqual(next);
      const edit = forms.form("edit");
      const options = { character: next, id: next.id };
      expect(completeForm(pkg, "edit", edit.start(options), options)).toEqual(next);
      expect(session(next).issues()).toContain("Level 2 is the highest supported level.");
    },
  );
  it("binds the form, requires choices and rejects invalid imports", () => {
    const empty = session(rook);
    expect(empty.issues()).toEqual(["Review character path.", "Review general talent."]);
    expect(
      openPackageForm(pkg, "advance", { character: rook }).describe(() => undefined).title,
    ).toBe("Level up");
    expect(validationCodes({ ...rook, build: { ...rook.build, level: 2 } })).toContain(
      "DC20_BUILD",
    );
    for (const bad of [
      { path: "arcane" },
      { talent: "invalid" },
      { spells: ["dc20.spell.heal"] },
      { maneuvers: [] },
      { bogus: true },
    ]) {
      const doc = {
        ...rook,
        build: { ...rook.build, level: 2, advancement: { ...martial, ...bad } },
      };
      expect(() => parseRulesCharacter(campaign, doc)).toThrow();
    }
    expect(() =>
      parseRulesCharacter(campaign, { ...rook, build: { ...rook.build, advancement: martial } }),
    ).toThrow();
  });
  it("adds effective attribute points, validates the cap and retains the starting array", () => {
    const draft = session(rook, {
      ...martial,
      talent: "attributes",
      first: "Might",
      second: "Intelligence",
    });
    expect(draft.issues()).toContain("An attribute cannot exceed 3 at level 2.");
    draft.set("first", "Intelligence");
    const result = draft.complete();
    expect(result.build.attributes).toEqual(rook.build.attributes);
    expect(checkModifier(result, "intelligence-check")).toBe(2);
    expect(factsOf(result).precision).toBe((factsOf(rook).precision ?? 0) + 2);
    expect(engine.read("unspent", [], inputOf(result))).toMatchObject({ skills: "7 skill points" });
  });
  it("supports skill conversion and new combat training", () => {
    const draft = session(rook, { ...martial, talent: "skills" });
    draft.set("skillConversions", 9, ["skillConversions"]);
    expect(draft.issues()).toEqual([]);
    expect(engine.read("unspent", [], inputOf(draft.complete()))).toMatchObject({
      trades: "21 trade points",
    });
    const wizard = makeDc20Character("Iris", { ...defaultBuild, className: "Wizard" });
    const trained = session(wizard, {
      ...martial,
      talent: "martial",
      regen: "Champion",
      maneuvers: ["parry", "heroic-bash", "savage-strike"],
    });
    expect(trained.issues()).toEqual([]);
    expect(engine.read("training", [], inputOf(trained.complete()))).toContain("Heavy Armor");
  });
  it("limits learned spells to the chosen list and unlocks campaign healing", () => {
    const draft = session(rook, { ...magic, list: "Wizard" });
    expect(draft.issues()).toContain("Review new spells.");
    draft.set("list", "Cleric");
    const result = draft.complete();
    expect(result.state.mana).toBe(3);
    expect(
      engine.read("healingChoices", ["sheet.heal-target", [[]]], inputOf(result)),
    ).toHaveLength(1);
    expect(factsOf(result).spells).toBe(1);
    expect(engine.read("training", [], inputOf(result))).toContain("Spell Focuses");
    draft.set("path", "martial");
    draft.set("maneuvers", ["parry"]);
    expect(draft.complete().build.advancement).toEqual({ ...martial, maneuvers: ["parry"] });
  });
  it("combines spellcasting expansion with a path and preserves Death’s Door", () => {
    const down = { ...rook, state: { ...rook.state, health: 0, action: 1 } };
    const draft = session(down, {
      ...magic,
      talent: "spells",
      expansion: "source",
      extraSource: "Arcane",
      spells: ["heal", "bless", "arcane-bolt", "light"].map((id) => "dc20.spell." + id),
    });
    expect(draft.issues()).toEqual([]);
    const result = draft.complete();
    expect(factsOf(result).spells).toBe(4);
    expect(result.state).toMatchObject({ health: 0, action: 1, mana: 3 });
    expect(evaluateDc20(result).validations).toEqual([]);
  });
  it("unifies spell sources, tags and school choices without repeating known spells", () => {
    const binder = session(rook, { ...magic, spells: ["dc20.spell.bind"] });
    expect(binder.issues()).toEqual([]);
    const wizard = session(rook, { ...magic, list: "Wizard", spells: ["dc20.spell.arcane-bolt"] });
    expect(wizard.issues()).toEqual([]);
    const bard = session(rook, { ...magic, list: "Bard" });
    expect(bard.issues()).toEqual([]);
    const warlock = session(rook, { ...magic, list: "Warlock" });
    expect(warlock.issues()).toContain("Review class spell schools.");
    warlock.set("schools", ["Invocation", "Elemental", "Conjuration"]);
    expect(warlock.issues()).toEqual([]);
    warlock.set("schools", ["Enchantment", "Elemental", "Conjuration"]);
    expect(warlock.issues()).toContain("Review new spells.");
    const expanded = session(rook, {
      ...martial,
      talent: "spells",
      expansion: "schools",
      extraSchools: ["Invocation", "Elemental", "Conjuration"],
      spells: ["dc20.spell.heal", "dc20.spell.mass-heal", "dc20.spell.fireball"],
    });
    expect(expanded.issues()).toEqual([]);
    const priest = makeDc20Character("Priest", { ...defaultBuild, ...cleric });
    const repeated = session(priest, magic);
    expect(repeated.issues()).toContain("Review new spells.");
    repeated.set("spells", ["dc20.spell.cleanse"]);
    expect(repeated.issues()).toEqual([]);
  });

  it("grants the martial path regeneration rule to a caster and includes utility and grapple options", () => {
    const wizard = makeDc20Character("Iris", { ...defaultBuild, className: "Wizard" });
    const doc = session(wizard, { ...martial, maneuvers: ["recover"] }).complete();
    const summary = engine.read<string[]>("advancementSummary", [], inputOf(doc));
    expect(summary.join(" ")).toContain("Spell Enhancement");
    expect(summary).toContain("Recover · p. 57");
    expect(session(rook, { ...martial, maneuvers: ["throw-creature"] }).issues()).toEqual([]);
  });
});
