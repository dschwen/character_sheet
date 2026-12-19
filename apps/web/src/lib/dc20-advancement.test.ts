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
import {
  parseRulesCharacter,
  loadCampaignSystems,
  proposeCheck,
} from "../../scripts/campaign-rules.mjs";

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
  function set(
    key: string,
    value: unknown,
    keys = [
      character.build.level === 3
        ? "fourth"
        : character.build.level === 2
          ? "specialization"
          : "advancement",
      key,
    ],
  ) {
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
      expect(session(next).issues()).toContain("Review subclass.");
    },
  );
  it("binds the form, requires choices and rejects invalid imports", () => {
    const empty = session(rook);
    expect(empty.issues()).toEqual(["Review character path.", "Review talent."]);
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
    expect(draft.issues()).toContain("An attribute cannot exceed 3 at this level.");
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

describe("DC20 class and multiclass talents", () => {
  const character = (className: string, build: object = {}) =>
    makeDc20Character("Rowan", { ...defaultBuild, className, ...build });
  const expanded = (talent: string, extra: Record<string, unknown> = {}) => ({
    ...martial,
    talent: "expanded-" + talent,
    ...extra,
  });
  const novice = (feature: string, extra: Record<string, unknown> = {}) =>
    session(rook, { ...martial, talent: "novice", feature, ...extra });
  const spell = (id: string) => "dc20.spell." + id;

  it("filters the seven class talents by prerequisite and rejects unavailable choices on import", () => {
    const expected: Record<string, string> = {
      Cleric: "order",
      Hunter: "terrains",
      Monk: "stances",
      Sorcerer: "meta",
      Spellblade: "disciplines",
      Warlock: "boon",
      Wizard: "school",
    };
    for (const className of Object.keys(gains)) {
      const owned = expected[className];
      const options = engine.read<{ id: string }[]>(
        "eligibleTalents",
        [],
        inputOf({ build: { ...defaultBuild, className, level: 2 } }),
      );
      expect(options.map((item) => item.id).filter((id) => id.startsWith("expanded-"))).toEqual(
        owned ? ["expanded-" + owned] : [],
      );
    }
    const next = session(rook, martial).complete();
    for (const choices of [
      expanded("meta"),
      expanded("school"),
      { ...martial, talent: "novice", feature: "arms" },
      { ...martial, talent: "novice", feature: "flavor" },
    ]) {
      expect(() =>
        parseRulesCharacter(campaign, { ...next, build: { ...next.build, advancement: choices } }),
      ).toThrow();
    }
  });
  it("adds two distinct domains and removes their granted spells and budgets when switching away", () => {
    const base = character("Cleric", cleric);
    const form = session(base, expanded("order"));
    form.set("third", { domain: "life" }, ["order", "third"]);
    form.set("fourth", { domain: "knowledge" }, ["order", "fourth"]);
    expect(form.issues()).toContain("Review domain 3.");
    form.set("third", { domain: "magic", tag: "Fire", spell: spell("fireball") }, [
      "order",
      "third",
    ]);
    expect(form.issues()).toEqual([]);
    const next = form.complete();
    expect(next.state.mana).toBe(base.state.mana + 1);
    expect(engine.read("learnedSpells", [], inputOf(next))).toContain(spell("fireball"));
    expect(engine.read("unspent", [], inputOf(next))).toMatchObject({ skills: "7 skill points" });
    form.set("talent", "ancestry");
    const original = form.complete();
    expect(original.build.order).toEqual(base.build.order);
    expect(original.state.mana).toBe(base.state.mana);
    expect(() =>
      parseRulesCharacter(campaign, {
        ...original,
        build: { ...original.build, order: next.build.order },
      }),
    ).toThrow();
  });
  it("counts terrain points only for eligible skills and applies Grassland movement", () => {
    const base = character("Hunter", { skills: ["Survival", "Stealth", "Athletics"] });
    const form = session(base, expanded("terrains", { terrains: ["Coast", "Grassland"] }));
    expect(form.issues()).toContain("Review additional favored terrains.");
    form.set("terrains", ["Forest", "Grassland"]);
    const next = form.complete();
    expect(factsOf(next).speed).toBe((factsOf(base).speed ?? 0) + 1);
    expect(factsOf(next).jump).toBe((factsOf(base).jump ?? 0) + 1);
    expect(engine.read("unspent", [], inputOf(next))).toMatchObject({ skills: "4 skill points" });
  });
  it("requires different stances, enhancements and boons", () => {
    const monk = session(character("Monk"), expanded("stances", { stances: ["Bear", "Wolf"] }));
    expect(monk.issues()).toContain("Review additional monk stances.");
    monk.set("stances", ["Cobra", "Wolf"]);
    expect(engine.read("stances", [], inputOf(monk.complete()))).toHaveLength(4);
    const sorcerer = character("Sorcerer");
    sorcerer.state.mana = 2;
    const meta = session(sorcerer, expanded("meta", { meta: ["Careful", "Distant"] }));
    expect(meta.issues()).toContain("Review meta magic enhancements.");
    meta.set("meta", ["Careful", "Distant", "Quickened", "Subtle"]);
    expect(meta.complete().state.mana).toBe(4);
    const warlock = session(character("Warlock"), expanded("boon", { boon: "spell" }));
    expect(warlock.issues()).toContain("Review additional pact boon.");
    warlock.set("boon", "familiar");
    expect(engine.read("learnedSpells", [], inputOf(warlock.complete()))).toContain(
      spell("summon-familiar"),
    );
  });
  it("grants training, a maneuver and a spell for newly learned Spellblade disciplines", () => {
    const blade = character("Spellblade", { disciplines: ["spell-breaker", "acolyte"] });
    const form = session(blade, expanded("disciplines", { disciplines: ["warrior", "magus"] }));
    expect(form.issues()).toContain("Review new maneuvers.");
    form.set("maneuvers", ["heroic-bash", "parry"]);
    form.set("schools", ["Invocation", "Elemental"]);
    form.set("spells", [spell("heal")]);
    expect(form.issues()).toEqual([]);
    const next = form.complete();
    expect(next.state.mana).toBe(blade.state.mana + 1);
    expect(engine.read("training", [], inputOf(next))).toContain("Heavy Armor");
    expect(engine.read("learnedSpells", [], inputOf(next))).toContain(spell("heal"));
  });
  it("requires Arcane spells from the additional school and prevents repeated school choices", () => {
    const form = session(character("Wizard"), expanded("school", { school: "Astromancy" }));
    expect(form.issues()).toContain("Review additional spell school.");
    form.set("school", "Elemental");
    form.set("schoolSpells", [spell("fireball"), spell("heal")]);
    expect(form.issues()).toContain("Review additional school spells.");
    form.set("schoolSpells", [spell("fireball"), spell("fire-bolt")]);
    expect(form.issues()).toEqual([]);
    expect(engine.read("learnedSpells", [], inputOf(form.complete()))).toHaveLength(4);
  });
  it("offers only other classes' first-level features, without changing class or adding a second path", () => {
    const options = engine.read<{ id: string }[]>("noviceOptions", [], inputOf(rook));
    expect(options).toHaveLength(24);
    expect(options.map(({ id }) => id)).not.toContain("arms");
    const form = novice("repertoire", {
      expression: "Visual",
      secrets: [spell("heal"), spell("light")],
    });
    const next = form.complete();
    expect(next.build.className).toBe("Champion");
    expect(next.state).toMatchObject({ mana: 0, stamina: 3 });
    expect(engine.read("unspent", [], inputOf(next))).toMatchObject({ skills: "7 skill points" });
    expect(engine.read("learnedSpells", [], inputOf(next))).toContain(spell("heal"));
    form.set("feature", "initiate");
    const wizard = form.complete();
    expect(wizard.build.advancement).not.toHaveProperty("secrets");
    expect(wizard.build.initiate).toBeDefined();
    form.set("feature", "berserker");
    const trained = form.complete();
    expect(trained.build).not.toHaveProperty("initiate");
    expect(factsOf(trained).jump).toBe(3);
    expect(factsOf(trained).speed).toBe((factsOf(rook).speed ?? 0) + 1);
    expect(engine.read("learnedSpells", [], inputOf(trained))).toEqual([]);
  });
  it("uses shared class choices and damage prerequisites for novice features", () => {
    const order = novice("order");
    expect(order.issues()).toContain("Review divine damage type.");
    order.set("order", cleric.order, ["order"]);
    expect(order.complete().build.order).toEqual(cleric.order);
    const spellblade = novice("bound");
    expect(spellblade.issues()).toContain("Review feature damage type.");
    spellblade.set("damage", "Fire");
    expect(spellblade.issues()).toEqual([]);
    const innate = novice("innate", {
      origin: "Resilient Magic",
      property: "Channeling",
    }).complete();
    expect(innate.state.mana).toBe(1);
    expect(checkModifier(innate, "spell")).toBe((checkModifier(rook, "spell") ?? 0) + 1);
  });
});

describe("DC20 active class features", () => {
  function select(character: Dc20Character, id: string, value: string) {
    const state = engine.read<Dc20Character["state"]>(
      "selectFeature",
      [id, value],
      inputOf(character),
    );
    const next = { ...character, state };
    expect(parseRulesCharacter(campaign, next).character).toEqual(next);
    return next;
  }
  function advantage(character: Dc20Character, id: string) {
    const proposal = proposeCheck(campaign, character, id);
    if (!proposal) throw new Error("Missing check " + id);
    return (proposal.keep === "highest" ? 1 : -1) * (proposal.request.diceCount - 1);
  }
  it("switches stance bonuses and drops an unlearned stance after editing", () => {
    const monk = makeDc20Character("Jun", {
      ...defaultBuild,
      className: "Monk",
      stances: ["Gazelle", "Turtle"],
    });
    const fast = select(monk, "stance", "Gazelle");
    expect(factsOf(fast).speed).toBe((factsOf(monk).speed ?? 0) + 1);
    expect(factsOf(fast).jump).toBe((factsOf(monk).jump ?? 0) + 1);
    expect(advantage(fast, "agility-save")).toBe(1);
    expect(advantage(fast, "acrobatics")).toBe(1);
    const armored = select(fast, "stance", "Turtle");
    expect(factsOf(armored).speed).toBe(1);
    expect(advantage(armored, "acrobatics")).toBe(0);
    expect(advantage(armored, "might-save")).toBe(1);
    const rest = engine.read(
      "restRoll",
      [{ kind: "long", first: "light", second: "light" }],
      inputOf(armored),
    );
    expect(rest).toMatchObject({ available: true, dice: { diceCount: 2 }, keep: "highest" });
    const result = engine.read<{ expression: string }>(
      "localRest",
      [rest, [1, 20]],
      inputOf(armored),
    );
    expect(result.expression).toMatch(/^20 /u);
    expect(select(armored, "stance", "").state).toEqual(monk.state);
    expect(
      makeDc20Character("Jun", { ...monk.build, stances: ["Bear", "Gazelle"] }, armored).state,
    ).not.toHaveProperty("stance");
    expect(() => select(monk, "stance", "Wolf")).toThrow();
    expect(() =>
      parseRulesCharacter(campaign, { ...monk, state: { ...monk.state, stance: "Wolf" } }),
    ).toThrow();
  });
  it("grants advantage and prevents Surprise only in a learned terrain", () => {
    const hunter = makeDc20Character("Ash", { ...defaultBuild, className: "Hunter" });
    const here = select(hunter, "terrain", "Coast");
    const surprise = (c: Dc20Character) =>
      engine.read(
        "canAddCondition",
        [{ id: "surprised", source: "", rounds: 0, stacks: 1 }],
        inputOf(c),
      );
    expect(surprise(hunter)).toBe(true);
    expect(surprise(here)).toBe(false);
    expect(advantage(here, "stealth")).toBe(1);
    expect(advantage(here, "survival")).toBe(1);
    expect(advantage(select(here, "terrain", ""), "survival")).toBe(0);
    expect(() => select(rook, "terrain", "Coast")).toThrow();
  });
});

describe("DC20 level 3", () => {
  const move = { maneuvers: ["parry"] };
  const fire = { spells: ["dc20.spell.fireball"] };
  const schools = ["Elemental", "Invocation", "Astromancy"];
  const tables: [
    string,
    number,
    number,
    number,
    Record<string, unknown>,
    Record<string, unknown>,
  ][] = [
    [
      "Barbarian",
      2,
      1,
      0,
      { subclass: "elemental-fury", ...move, rage: "Cold", aura: "Slowing" },
      { subclass: "spirit-guardian", ...move, protection: "brace" },
    ],
    [
      "Bard",
      1,
      0,
      2,
      { subclass: "eloquence", spells: ["dc20.spell.heal"] },
      { subclass: "jester", spells: ["dc20.spell.bless"] },
    ],
    ["Champion", 2, 1, 0, { subclass: "hero", ...move }, { subclass: "sentinel", ...move }],
    [
      "Cleric",
      1,
      0,
      2,
      { subclass: "priest", spells: ["dc20.spell.bane"] },
      { subclass: "inquisitor", spells: ["dc20.spell.charm"] },
    ],
    ["Commander", 2, 1, 0, { subclass: "crusader", ...move }, { subclass: "warlord", ...move }],
    ["Druid", 1, 0, 2, { subclass: "phoenix", ...fire }, { subclass: "rampant-growth", ...fire }],
    [
      "Hunter",
      2,
      1,
      0,
      { subclass: "trapper", ...move },
      { subclass: "monster-slayer", ...move, recipes: ["Divine Water", "Ooze Gel", "Deathweed"] },
    ],
    [
      "Monk",
      2,
      1,
      0,
      { subclass: "astral-self", ...move, astral: "Umbral" },
      { subclass: "shifting-tide", ...move },
    ],
    ["Rogue", 2, 1, 0, { subclass: "long-death", ...move }, { subclass: "swashbuckler", ...move }],
    [
      "Sorcerer",
      1,
      0,
      2,
      { subclass: "angelic", source: "Arcane", meta: "Distant", ...fire },
      { subclass: "draconic", origin: "Fire", source: "Primal", ...fire },
    ],
    [
      "Spellblade",
      2,
      0,
      2,
      { subclass: "paladin", strike: "Radiant", ...move },
      { subclass: "rune-knight", runes: ["Earth", "Wind"], ...move },
    ],
    [
      "Warlock",
      2,
      0,
      2,
      { subclass: "eldritch", bonusSpell: "dc20.spell.psi-bolt", schools, ...fire },
      { subclass: "fey", aspect: "Charmed", schools, ...fire },
    ],
    [
      "Wizard",
      1,
      0,
      2,
      { subclass: "portal-mage", ...fire },
      { subclass: "witch", bonusSpell: "dc20.spell.hex", spells: ["dc20.spell.bane"] },
    ],
  ];
  const paragonExamples: [string, string, Record<string, unknown>][] = [
    ["Barbarian", "strength", move],
    ["Champion", "resolve", move],
    ["Commander", "coordinated", move],
    ["Hunter", "pack", move],
    ["Monk", "steel", move],
    ["Rogue", "sinister", move],
    ["Spellblade", "adaptive", move],
    ["Bard", "helping-hands", { spells: ["dc20.spell.heal"] }],
    ["Cleric", "bountiful", { spells: ["dc20.spell.bane"] }],
    ["Druid", "vortex", fire],
    ["Sorcerer", "font", { source: "Arcane", ...fire }],
    ["Warlock", "pact-bane", { schools, ...fire }],
    ["Wizard", "prepared-caster", fire],
  ];
  function paragonForm(
    className: string,
    choices: Record<string, unknown>,
    advancement: object = martial,
  ) {
    const base = makeDc20Character("Star", {
      ...defaultBuild,
      ...(className === "Cleric" ? cleric : { className }),
      level: 2,
      advancement: {
        ...advancement,
        ...(className === "Sorcerer" ? { meta: ["Careful", "Quickened"] } : {}),
      },
    });
    base.state.health -= 3;
    return session(base, { subclass: "paragon", attribute: "Agility", ...choices });
  }
  it.each(paragonExamples)(
    "offers the %s Paragon talent and extra trade point",
    (className, talent, choices) => {
      const form = paragonForm(className, choices);
      form.set("talent", talent, ["paragon", "talent"]);
      expect(form.issues()).toEqual([]);
      const after = form.complete();
      expect(after.build.paragon).toEqual({ talent });
      expect(engine.read("unspent", [], inputOf(after))).toMatchObject({
        trades: "5 trade points",
      });
      expect(parseRulesCharacter(campaign, after).character).toEqual(after);
      const options = { character: after, id: after.id };
      expect(completeForm(pkg, "edit", forms.form("edit").start(options), options)).toEqual(after);
      expect(
        session(after, { path: "martial", talent: "ancestry", maneuvers: ["protect"] }).issues(),
      ).toEqual([]);
    },
  );
  it("limits Paragon to the primary class and removes its choices when switching subclasses", () => {
    const form = paragonForm("Champion", move, { ...martial, talent: "novice", feature: "rage" });
    for (const talent of ["strength", "skills", "novice"]) {
      form.set("talent", talent, ["paragon", "talent"]);
      expect(form.issues()).toContain("Review paragon talent.");
    }
    form.set("talent", "resolve", ["paragon", "talent"]);
    const after = form.complete();
    for (const paragon of [
      { talent: "strength" },
      { talent: "resolve", feature: "rage" },
      undefined,
    ]) {
      expect(() =>
        parseRulesCharacter(campaign, { ...after, build: { ...after.build, paragon } }),
      ).toThrow();
    }
    const fourth = session(after, { path: "martial", talent: "strength", maneuvers: ["protect"] });
    expect(fourth.issues()).toEqual([]);
    form.set("subclass", "hero");
    const hero = form.complete();
    expect(hero.build).not.toHaveProperty("paragon");
    expect(engine.read("unspent", [], inputOf(hero))).toMatchObject({ trades: "4 trade points" });
    expect(() =>
      parseRulesCharacter(campaign, {
        ...hero,
        build: { ...hero.build, paragon: after.build.paragon },
      }),
    ).toThrow();
    form.set("subclass", "paragon");
    expect(form.issues()).toContain("Review paragon talent.");
  });
  it("applies Expanded Repertoire once and keeps its spells distinct from class choices", () => {
    const form = paragonForm("Bard", { spells: ["dc20.spell.heal"] });
    form.set("talent", "expanded-repertoire", ["paragon", "talent"]);
    form.set("secrets", ["dc20.spell.fireball", "dc20.spell.heal"], ["paragon", "secrets"]);
    expect(form.issues()).not.toEqual([]);
    form.set("secrets", ["dc20.spell.fireball", "dc20.spell.bless"], ["paragon", "secrets"]);
    expect(form.issues()).toEqual([]);
    const after = form.complete();
    expect(engine.read("learnedSpells", [], inputOf(after))).toHaveLength(3);
    expect(engine.read("unspent", [], inputOf(after))).toMatchObject({ skills: "8 skill points" });
    expect(
      session(after, {
        ...martial,
        talent: "expanded-repertoire",
        maneuvers: ["protect"],
      }).issues(),
    ).toContain("Review talent.");
  });
  it("filters Meta Magic across all three talent choices", () => {
    const form = paragonForm("Sorcerer", { source: "Arcane", ...fire });
    form.set("talent", "expanded-meta", ["paragon", "talent"]);
    form.set("meta", ["Careful", "Distant"], ["paragon", "meta"]);
    expect(form.issues()).not.toEqual([]);
    form.set("meta", ["Subtle", "Distant"], ["paragon", "meta"]);
    expect(form.issues()).toEqual([]);
    const fourth = session(form.complete(), {
      ...martial,
      talent: "expanded-meta",
      meta: ["Subtle", "Distant"],
      maneuvers: ["protect"],
    });
    expect(fourth.issues()).not.toEqual([]);
  });
  it("allows new domain spells from Paragon only from level 3 onward", () => {
    const form = paragonForm(
      "Cleric",
      { spells: ["dc20.spell.fire-bolt"] },
      { path: "spellcaster", talent: "ancestry", spells: ["dc20.spell.bane"] },
    );
    form.set("talent", "expanded-order", ["paragon", "talent"]);
    expect(form.issues()).toContain("Review domain 3.");
    form.set("third", { domain: "magic", tag: "Fire", spell: "dc20.spell.fireball" }, [
      "order",
      "third",
    ]);
    form.set("fourth", { domain: "knowledge" }, ["order", "fourth"]);
    expect(form.issues()).toEqual([]);
    const after = form.complete();
    expect(engine.read("learnedSpells", [], inputOf(after))).toContain("dc20.spell.fireball");
    const swapped = {
      ...after.build,
      advancement: { path: "spellcaster", talent: "ancestry", spells: ["dc20.spell.fire-bolt"] },
      specialization: { subclass: "paragon", attribute: "Agility", spells: ["dc20.spell.bane"] },
    };
    expect(() => parseRulesCharacter(campaign, { ...after, build: swapped })).toThrow();
    form.set("subclass", "priest");
    form.set("spells", ["dc20.spell.charm"]);
    expect(form.complete().build.order).toEqual(cleric.order);
  });
  it("keeps all eight domains after three Expanded Order picks", () => {
    const before = makeDc20Character("Star", {
      ...defaultBuild,
      ...cleric,
      level: 2,
      order: { ...cleric.order, third: { domain: "knowledge" }, fourth: { domain: "death" } },
      advancement: { ...martial, talent: "expanded-order" },
    });
    const form = session(before, {
      subclass: "paragon",
      attribute: "Agility",
      spells: ["dc20.spell.bane"],
    });
    form.set("talent", "expanded-order", ["paragon", "talent"]);
    form.set("fifth", { domain: "war", maneuver: "heroic-bash" }, ["order", "fifth"]);
    form.set("sixth", { domain: "chaos" }, ["order", "sixth"]);
    expect(form.issues()).toContain("Review granted attack maneuver.");
    form.set("fifth", { domain: "war", maneuver: "savage-strike" }, ["order", "fifth"]);
    expect(form.issues()).toEqual([]);
    const fourth = session(form.complete(), {
      ...martial,
      talent: "expanded-order",
      maneuvers: ["protect"],
    });
    fourth.set("seventh", { domain: "ancestral" }, ["order", "seventh"]);
    fourth.set("eighth", { domain: "light" }, ["order", "eighth"]);
    expect(fourth.issues()).toEqual([]);
    const after = fourth.complete();
    expect(engine.read("domains", [], inputOf(after))).toHaveLength(8);
    expect(parseRulesCharacter(campaign, after).character).toEqual(after);
  });
  it("adds Paragon disciplines to training and level 3 spell and maneuver choices", () => {
    const before = makeDc20Character("Aster", {
      ...defaultBuild,
      level: 2,
      className: "Spellblade",
      advancement: martial,
      disciplines: ["acolyte", "hex-warrior"],
    });
    const form = session(before, { subclass: "paragon", attribute: "Agility", ...move });
    form.set("talent", "expanded-disciplines", ["paragon", "talent"]);
    form.set("disciplines", ["magus", "warrior"], ["paragon", "disciplines"]);
    expect(form.issues()).not.toEqual([]);
    form.set("maneuvers", ["parry", "brace"]);
    form.set("schools", ["Invocation", "Elemental"]);
    form.set("spells", ["dc20.spell.heal"]);
    expect(form.issues()).toEqual([]);
    const after = form.complete();
    expect(engine.read("training", [], inputOf(after))).toContain("Heavy Armor");
    expect(engine.read("learnedSpells", [], inputOf(after))).toContain("dc20.spell.heal");
    expect(after.state.mana).toBe(before.state.mana + 3);
  });
  it.each(tables)(
    "advances both %s subclasses and keeps level 2 choices and resource deficits",
    (className, hp, sp, mp, first, second) => {
      const base = makeDc20Character("Star", {
        ...defaultBuild,
        ...(className === "Cleric" ? cleric : { className }),
      });
      const before = session(base, {
        ...martial,
        ...(className === "Sorcerer" ? { meta: ["Careful", "Quickened"] } : {}),
      }).complete();
      before.state.health -= 3;
      before.state.stamina = 0;
      before.state.mana = 0;
      for (const choices of [first, second]) {
        const form = session(before, { attribute: "Intelligence", ...choices });
        expect(form.issues(), String(choices.subclass)).toEqual([]);
        const after = form.complete();
        expect(after.build).toEqual({
          ...before.build,
          level: 3,
          specialization: { attribute: "Intelligence", ...choices },
        });
        expect(after.state).toEqual({
          ...before.state,
          health: before.state.health + hp,
          rest: before.state.rest + hp,
          stamina: sp,
          mana: mp,
        });
        expect(factsOf(after)).toMatchObject({
          combatMastery: 2,
          precision: (factsOf(before).precision ?? 0) + 2,
          area: (factsOf(before).area ?? 0) + 1,
        });
        expect(engine.read("unspent", [], inputOf(after))).toMatchObject({
          skills: "7 skill points",
          trades: "4 trade points",
        });
        expect(parseRulesCharacter(campaign, after).character).toEqual(after);
        expect(session(after).issues()).toEqual(["Review character path.", "Review talent."]);
        const options = { character: after, id: after.id };
        expect(completeForm(pkg, "edit", forms.form("edit").start(options), options)).toEqual(
          after,
        );
      }
    },
  );
  it.each(tables)(
    "fits the level 4 %s class table and preserves prior choices",
    (className, _hp, _sp, _mp, first) => {
      const before = makeDc20Character("Star", {
        ...defaultBuild,
        ...(className === "Cleric" ? cleric : { className }),
        level: 3,
        advancement: {
          ...martial,
          ...(className === "Sorcerer" ? { meta: ["Careful", "Quickened"] } : {}),
        },
        specialization: { attribute: "Intelligence", ...first },
      });
      before.state.health -= 3;
      before.state.rest -= 1;
      before.state.stamina = 0;
      const choices = { path: "martial", talent: "ancestry", maneuvers: ["protect"] };
      const form = session(before, choices);
      expect(form.issues()).toEqual([]);
      const after = form.complete();
      expect(after.build).toEqual({ ...before.build, level: 4, fourth: choices });
      const gain = gains[className as keyof typeof gains];
      expect(after.state).toEqual({
        ...before.state,
        health: before.state.health + gain,
        rest: before.state.rest + gain,
        stamina: 1,
      });
      expect(factsOf(after).combatMastery).toBe(2);
      expect(engine.read("ancestryPoints", [], inputOf(after))).toBe(15);
      expect(parseRulesCharacter(campaign, after).character).toEqual(after);
      const options = { character: after, id: after.id };
      expect(completeForm(pkg, "edit", forms.form("edit").start(options), options)).toEqual(after);
      expect(session(after).issues()).toEqual(["Level 4 is the highest supported level."]);
    },
  );
  it("rejects unavailable subclasses, capped attributes, duplicate maneuvers and inactive choices", () => {
    const before = session(rook, martial).complete();
    const form = session(before, { subclass: "hero", attribute: "Agility", ...move });
    const after = form.complete();
    for (const invalid of [
      { subclass: "crusader" },
      { attribute: "Might" },
      { maneuvers: martial.maneuvers },
      { runes: ["Wind", "Frost"] },
      { extra: true },
    ]) {
      expect(() =>
        parseRulesCharacter(campaign, {
          ...after,
          build: {
            ...after.build,
            specialization: { subclass: "hero", attribute: "Agility", ...move, ...invalid },
          },
        }),
      ).toThrow();
    }
    expect(() =>
      parseRulesCharacter(campaign, {
        ...before,
        build: { ...before.build, specialization: after.build.specialization },
      }),
    ).toThrow();
  });
  it("preserves the previous source and rejects duplicate or off-list spells", () => {
    const sorcerer = makeDc20Character("Vesper", { ...defaultBuild, className: "Sorcerer" });
    const before = session(sorcerer, {
      path: "spellcaster",
      talent: "ancestry",
      source: "Primal",
      meta: ["Subtle", "Distant"],
      ...fire,
    }).complete();
    const form = session(before, {
      subclass: "draconic",
      origin: "Cold",
      attribute: "Agility",
      ...fire,
    });
    expect(form.issues()).toContain("Review level 3 spells.");
    form.set("spells", ["dc20.spell.heal"]);
    expect(form.issues()).toContain("Review level 3 spells.");
    form.set("spells", ["dc20.spell.fire-bolt"]);
    form.set("subclass", "angelic");
    expect(form.issues()).toEqual([]);
    const next = form.complete();
    expect(next.build.specialization).not.toHaveProperty("origin");
    expect(engine.read("learnedSpells", [], inputOf(next))).toEqual([
      "dc20.spell.fireball",
      "dc20.spell.fire-bolt",
    ]);
    expect(engine.read("thirdMeta", [], inputOf(next))).toBe("Careful");
  });
  it("grants a replacement language and Meta Magic without spending the background budget", () => {
    const base = makeDc20Character("Sky", {
      ...defaultBuild,
      className: "Sorcerer",
      languages: [{ name: "Celestial", rank: 2 }],
    });
    const before = session(base, { ...martial, meta: ["Careful", "Subtle"] }).complete();
    const form = session(before, {
      subclass: "angelic",
      attribute: "Charisma",
      source: "Primal",
      ...fire,
    });
    expect(form.issues()).toEqual(
      expect.arrayContaining(["Review additional language rank.", "Review additional meta magic."]),
    );
    form.set("language", "Draconic");
    form.set("meta", "Transmuted");
    const after = form.complete();
    expect(engine.read("knownLanguages", [], inputOf(after))).toEqual([
      { name: "Celestial", rank: 2 },
      { name: "Draconic", rank: 1 },
    ]);
    expect(after.build.languages).toEqual(before.build.languages);
    expect(engine.read("thirdMeta", [], inputOf(after))).toBe("Transmuted");
  });
  it("restricts an Eldritch bonus spell by tag and grants fluency", () => {
    const base = makeDc20Character("Vox", { ...defaultBuild, className: "Warlock" });
    const before = session(base, martial).complete();
    const form = session(before, {
      attribute: "Agility",
      subclass: "eldritch",
      schools,
      ...fire,
      bonusSpell: "dc20.spell.light",
    });
    expect(form.issues()).toContain("Review additional psychic spell.");
    form.set("bonusSpell", "dc20.spell.psi-bolt");
    const after = form.complete();
    expect(engine.read("learnedSpells", [], inputOf(after))).toEqual([
      "dc20.spell.fireball",
      "dc20.spell.psi-bolt",
    ]);
    expect(engine.read("knownLanguages", [], inputOf(after))).toEqual([
      { name: "Deep Speech", rank: 2 },
    ]);
  });
  it("replaces a known Acolyte discipline, then removes its grants on changing subclass", () => {
    const base = makeDc20Character("Storm", {
      ...defaultBuild,
      className: "Spellblade",
      disciplines: ["acolyte", "warrior"],
    });
    const before = session(base, martial).complete();
    const form = session(before, {
      attribute: "Intelligence",
      subclass: "paladin",
      strike: "Umbral",
      ...move,
    });
    expect(form.issues()).toContain("Review additional discipline.");
    form.set("discipline", "magus");
    form.set("schools", ["Elemental", "Invocation"]);
    form.set("spells", fire.spells);
    const paladin = form.complete();
    expect(paladin.state.mana).toBe(before.state.mana + 3);
    expect(engine.read("learnedSpells", [], inputOf(paladin))).toEqual(fire.spells);
    form.set("subclass", "rune-knight");
    form.set("runes", ["Earth", "Frost"]);
    const knight = form.complete();
    expect(knight.build.specialization).not.toHaveProperty("discipline");
    expect(knight.state.mana).toBe(before.state.mana + 2);
    expect(engine.read("learnedSpells", [], inputOf(knight))).toEqual([]);
  });
});

describe("DC20 level 4 paths and talents", () => {
  const third = { subclass: "hero", attribute: "Agility", maneuvers: ["parry"] };
  const step = { path: "martial", talent: "skills", maneuvers: ["brace"] };
  function champion(choices: object = martial, extras: object = {}) {
    return makeDc20Character("Rook", {
      ...defaultBuild,
      level: 3,
      advancement: choices,
      specialization: third,
      ...extras,
    });
  }
  function ids(before: Dc20Character, rule = "fourthTalents") {
    return engine.read<{ id: string }[]>(rule, [], inputOf(before)).map((item) => item.id);
  }
  it("keeps the first spell list and rejects already learned spells and injected choices", () => {
    const before = champion(magic);
    const form = session(before, { path: "spellcaster", talent: "resolve", spells: magic.spells });
    expect(form.issues()).toContain("Review new spells.");
    form.set("spells", ["dc20.spell.fireball"]);
    expect(form.issues()).toContain("Review new spells.");
    form.set("spells", ["dc20.spell.bless"]);
    const after = form.complete();
    expect(after.state.mana).toBe(6);
    expect(engine.read("learnedSpells", [], inputOf(after))).toEqual([
      "dc20.spell.heal",
      "dc20.spell.bless",
    ]);
    for (const invalid of [
      { list: "Druid" },
      { talent: "pack" },
      { maneuvers: ["brace"] },
      { bogus: true },
    ]) {
      expect(() =>
        parseRulesCharacter(campaign, {
          ...after,
          build: {
            ...after.build,
            fourth: {
              path: "spellcaster",
              talent: "resolve",
              spells: ["dc20.spell.bless"],
              ...invalid,
            },
          },
        }),
      ).toThrow();
    }
    expect(() =>
      parseRulesCharacter(campaign, { ...before, build: { ...before.build, fourth: step } }),
    ).toThrow();
    expect(() =>
      parseRulesCharacter(campaign, { ...before, build: { ...before.build, level: 4 } }),
    ).toThrow();
  });
  it("allows repeated skill and attribute increases but enforces the cumulative cap", () => {
    const skilled = session(champion({ ...martial, talent: "skills" }), step).complete();
    expect(engine.read("unspent", [], inputOf(skilled))).toMatchObject({
      skills: "14 skill points",
    });
    const before = champion({
      ...martial,
      talent: "attributes",
      first: "Intelligence",
      second: "Intelligence",
    });
    const form = session(before, {
      ...step,
      talent: "attributes",
      first: "Intelligence",
      second: "Intelligence",
    });
    expect(form.issues()).toContain("An attribute cannot exceed 3 at this level.");
    form.set("second", "Charisma");
    const after = form.complete();
    expect(checkModifier(after, "intelligence-check")).toBe(3);
    expect(engine.read("unspent", [], inputOf(after))).toMatchObject({ skills: "9 skill points" });
  });
  it("excludes both single-use expansions and rejects repeated maneuvers", () => {
    const before = champion({
      ...martial,
      talent: "martial",
      regen: "Champion",
      maneuvers: ["heroic-bash", "protect", "brace"],
    });
    expect(ids(before)).not.toContain("martial");
    const expander = champion({
      ...magic,
      talent: "spells",
      expansion: "source",
      extraSource: "Primal",
      spells: ["heal", "bless", "light", "fireball"].map((id) => "dc20.spell." + id),
    });
    expect(ids(expander)).not.toContain("spells");
    expect(
      session(expander, {
        path: "spellcaster",
        talent: "disciplined",
        spells: ["dc20.spell.fire-bolt"],
      }).issues(),
    ).toEqual([]);
    expect(session(before, step).issues()).toContain("Review new maneuvers.");
    expect(
      session(before, { ...step, talent: "martial", maneuvers: ["parry"] }).issues(),
    ).toContain("Review talent.");
  });
  it("uses previous multiclass features for prerequisites but does not grant the other class’s HP", () => {
    const before = champion({ ...martial, talent: "novice", feature: "rage" });
    expect(ids(before)).toEqual(
      expect.arrayContaining(["strength", "resolve", "disciplined", "novice", "adept"]),
    );
    expect(ids(before)).not.toContain("swift");
    expect(ids(before, "fourthNoviceOptions")).not.toContain("rage");
    expect(ids(before, "adeptOptions")).toHaveLength(12);
    expect(ids(before, "adeptOptions")).not.toContain("tactics");
    const form = session(before, { ...step, talent: "strength" });
    expect(factsOf(form.complete()).jump).toBe((factsOf(before).jump ?? 0) + 1);
    form.set("talent", "adept");
    form.set("feature", "battlecry");
    const after = form.complete();
    expect(after.state.health).toBe(before.state.health + 2);
    expect(factsOf(after).jump).toBe(factsOf(before).jump);
    expect(engine.read<string[]>("fourthSummary", [], inputOf(after)).join(" ")).toContain(
      "Barbarian flavor feature",
    );
    form.set("feature", "tactics");
    expect(form.issues()).toContain("Review second-level feature.");
    form.set("talent", "novice");
    form.set("feature", "rage");
    expect(form.issues()).toContain("Review first-level feature.");
  });
  it("requires the Adept feature's own choices and clears them on replacement", () => {
    const before = champion();
    const form = session(before, { ...step, talent: "adept", feature: "meta" });
    expect(form.issues()).toContain("Review meta magic enhancements.");
    form.set("meta", ["Distant", "Careful"]);
    expect(form.issues()).toEqual([]);
    form.set("feature", "channel");
    expect(form.issues()).toContain("Review feature damage type.");
    form.set("damage", "Radiant");
    expect(form.complete().build.fourth).not.toHaveProperty("meta");
    const clericOrder = champion(
      { ...martial, talent: "novice", feature: "order" },
      {
        order: {
          divineDamage: "Radiant",
          first: { domain: "life" },
          second: { domain: "knowledge" },
        },
      },
    );
    expect(session(clericOrder, { ...step, talent: "adept", feature: "channel" }).issues()).toEqual(
      [],
    );
  });
  it("reuses the new feature's build controls and removes it when changing talent", () => {
    const form = session(champion(), { ...step, talent: "novice", feature: "stance" });
    form.set("stances", ["Wolf", "Gazelle"], ["stances"]);
    const monk = form.complete();
    expect(engine.read("stances", [], inputOf(monk))).toEqual(["Wolf", "Gazelle"]);
    form.set("talent", "skills");
    expect(form.complete().build).not.toHaveProperty("stances");
  });
  it("allows repeated domain expansion with six distinct slots", () => {
    const before = makeDc20Character("Star", {
      ...defaultBuild,
      ...cleric,
      level: 3,
      order: {
        ...cleric.order,
        third: { domain: "knowledge" },
        fourth: { domain: "war", maneuver: "heroic-bash" },
      },
      advancement: { path: "martial", talent: "expanded-order", maneuvers: ["protect"] },
      specialization: { subclass: "priest", attribute: "Agility", spells: ["dc20.spell.bane"] },
    });
    const form = session(before, { ...step, talent: "expanded-order" });
    expect(form.issues()).toContain("Review domain 5.");
    form.set("fifth", { domain: "magic", tag: "Fire", spell: "dc20.spell.fireball" }, [
      "order",
      "fifth",
    ]);
    form.set("sixth", { domain: "death" }, ["order", "sixth"]);
    expect(form.issues()).toEqual([]);
    const after = form.complete();
    expect(after.state.mana).toBe(before.state.mana + 1);
    form.set("talent", "skills");
    expect(form.complete().build.order).toEqual(before.build.order);
  });
  it("stacks two terrain expansions without offering any already owned terrain", () => {
    const hunter = makeDc20Character("Reed", {
      ...defaultBuild,
      className: "Hunter",
      level: 3,
      advancement: { ...martial, talent: "expanded-terrains", terrains: ["Desert", "Jungle"] },
      specialization: { ...third, subclass: "trapper" },
    });
    const form = session(hunter, {
      ...step,
      talent: "expanded-terrains",
      terrains: ["Desert", "Forest"],
    });
    expect(form.issues()).toContain("Review additional favored terrains.");
    form.set("terrains", ["Grassland", "Forest"]);
    const after = form.complete();
    expect(engine.read("terrains", [], inputOf(after))).toHaveLength(6);
    expect(factsOf(after).speed).toBe((factsOf(hunter).speed ?? 0) + 1);
  });
  it("applies spell and skill grants from a class talent unlocked by Novice Multiclass", () => {
    const before = champion({
      ...martial,
      talent: "novice",
      feature: "repertoire",
      secrets: ["dc20.spell.heal", "dc20.spell.charm"],
      expression: "Visual",
    });
    const form = session(before, {
      ...step,
      talent: "expanded-repertoire",
      secrets: ["dc20.spell.fireball", "dc20.spell.charm"],
    });
    expect(form.issues()).toContain("Review magical secrets.");
    form.set("secrets", ["dc20.spell.fireball", "dc20.spell.bless"]);
    const after = form.complete();
    expect(engine.read("learnedSpells", [], inputOf(after))).toHaveLength(4);
    expect(engine.read("unspent", [], inputOf(after))).toMatchObject({ skills: "10 skill points" });
  });
  it("learns Bane or a replacement, retaining earlier Warlock schools", () => {
    const build = { ...defaultBuild, className: "Warlock", level: 3, advancement: martial };
    const specialization = {
      subclass: "fey",
      aspect: "Charmed",
      attribute: "Agility",
      schools: ["Elemental", "Invocation", "Nullification"],
    };
    for (const known of ["fireball", "bane"]) {
      const before = makeDc20Character("Shade", {
        ...build,
        specialization: { ...specialization, spells: ["dc20.spell." + known] },
      });
      const form = session(before, { ...step, talent: "pact-bane" });
      if (known === "bane") {
        expect(form.issues()).toContain("Review new spells.");
        form.set("spells", ["dc20.spell.fireball"]);
      }
      const after = form.complete();
      expect(engine.read<string[]>("learnedSpells", [], inputOf(after)).sort()).toEqual([
        "dc20.spell.bane",
        "dc20.spell.fireball",
      ]);
    }
  });
  it("filters expanded Meta Magic against the earlier talent and subclass", () => {
    const sorcerer = makeDc20Character("Lark", {
      ...defaultBuild,
      className: "Sorcerer",
      level: 3,
      advancement: { ...martial, meta: ["Distant", "Subtle"] },
      specialization: {
        attribute: "Intelligence",
        subclass: "angelic",
        source: "Divine",
        spells: ["dc20.spell.heal"],
      },
    });
    const form = session(sorcerer, {
      ...step,
      talent: "expanded-meta",
      meta: ["Careful", "Vicious"],
    });
    expect(form.issues()).toContain("Review meta magic enhancements.");
    form.set("meta", ["Transmuted", "Quickened"]);
    expect(form.complete().state.mana).toBe(sorcerer.state.mana + 2);
  });
});
