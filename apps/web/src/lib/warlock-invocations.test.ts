import { describe, expect, it } from "vitest";
import {
  evaluateCharacter,
  proposeRest,
  proposeSpellCast,
  restSelections,
} from "../../../../packages/rules-core/src/test/dnd/index.js";
import type { CharacterDocument } from "../../../../packages/rules-core/src/test/dnd/character.js";
import {
  buildCharacter,
  characterBuilderCatalog,
  createLevelUpDraft,
  defaultBuilderDraft,
  fighterId,
  formField,
  levelUpCharacter,
  previewLevelUp,
  updateBuilderFeatureChoice,
  validateBuilderDraft,
  warlockId,
} from "../test/dnd-forms";
import { loadDndData } from "../test/dnd-test-data";

const { rulesPackage } = loadDndData();
const catalog = characterBuilderCatalog(rulesPackage);
const options = { id: "invocations", now: new Date("2026-12-13T18:00:00Z") };
const choiceId = "srd521.choice.warlock.eldritch-invocation";
const invocation = (slug: string) => `srd521.option.warlock.invocation.${slug}`;
const spell = (slug: string) => `srd521.spell.${slug}`;
const skilled = "srd521.feat.origin.skilled";
const initiate = (list: string) => `srd521.feat.origin.magic-initiate.${list}`;
const lessons = (feat: string) => invocation(`lessons-of-the-first-ones.${feat}`);
const blast = spell("eldritch-blast");
const tome = invocation("pact-of-the-tome");
const bookCantrips = `${tome}.choice.cantrips`;
const bookRituals = `${tome}.choice.rituals`;

type Draft = ReturnType<typeof defaultBuilderDraft>;
const start = (level: number) => defaultBuilderDraft(warlockId, catalog, level, "Morrow");
const selected = (draft: Draft) => draft.featureChoiceSelections[choiceId] ?? [];
const toggle = (draft: Draft, ...ids: string[]) =>
  ids.reduce((next, id) => updateBuilderFeatureChoice(next, catalog, choiceId, id), draft);
/** Replace every invocation, as a player would by clearing the defaults first. */
const choose = (level: number, ...ids: string[]) => {
  let draft = start(level);
  while (selected(draft).length > 0 && level > 1) draft = toggle(draft, selected(draft)[0] ?? "");
  return toggle(draft, ...ids);
};
const build = (draft: Draft) => buildCharacter(draft, rulesPackage, options);
const evaluate = (character: CharacterDocument) =>
  evaluateCharacter({ character, packages: [rulesPackage] });
const errors = (character: CharacterDocument) =>
  evaluate(character).validations.filter(({ severity }) => severity === "error");
const codes = (character: CharacterDocument) => errors(character).map(({ code }) => code);
const findSpell = (character: CharacterDocument, id: string) =>
  evaluate(character).spells.find((entry) => entry.id === id);
const plain = ["armor-of-shadows", "eldritch-mind", "pact-of-the-blade"].map(invocation);

describe("cantrip invocations", () => {
  it("improves the chosen cantrip only", () => {
    const character = build(
      choose(
        2,
        invocation("agonizing-blast.eldritch-blast"),
        invocation("eldritch-spear.eldritch-blast"),
        invocation("repelling-blast.eldritch-blast"),
      ),
    );
    expect(errors(character)).toEqual([]);
    const found = findSpell(character, blast);
    const charisma = evaluate(character).facts["ability.charisma.modifier"];
    expect(found?.damage).toEqual([{ diceCount: 1, diceSize: 10, type: "force", trigger: "hit" }]);
    expect(found?.attackCount).toBe(1);
    expect(found?.range).toBe("180 feet");
    expect(found?.notes).toEqual([expect.stringContaining("push a Large or smaller creature")]);
    expect(found?.castingOptions?.[0]?.cantripDamageBonuses).toMatchObject([
      { sourceName: "Agonizing Blast: Eldritch Blast", amount: charisma },
    ]);
    const other = findSpell(character, spell("chill-touch"));
    expect(other?.castingOptions?.[0]?.cantripDamageBonuses ?? []).toEqual([]);
    expect(other?.notes).toBeUndefined();
  });

  it("gives Eldritch Blast a second beam at character level 5, not more dice", () => {
    const character = build(start(5));
    expect(findSpell(character, blast)).toMatchObject({
      attackCount: 2,
      damage: [{ diceCount: 1, diceSize: 10, type: "force" }],
    });
    expect(findSpell(character, spell("chill-touch"))?.damage[0]?.diceCount).toBe(2);
  });

  it("replaces the first pick to reach three level 2 invocations, but not before level 2", () => {
    const late = ["agonizing-blast", "eldritch-spear", "repelling-blast"].map((slug) =>
      invocation(`${slug}.eldritch-blast`),
    );
    expect(selected(choose(2, ...late))).toEqual(late);
    expect(validateBuilderDraft(choose(2, ...late), catalog)).toEqual([]);
    expect(
      validateBuilderDraft(
        { ...start(1), featureChoiceSelections: { [choiceId]: late.slice(0, 1) } },
        catalog,
      ),
    ).toContain("Choose exactly 1 valid Warlock feature option.");
  });

  it("repeats with a different cantrip", () => {
    const character = build(
      choose(
        2,
        invocation("agonizing-blast.eldritch-blast"),
        invocation("agonizing-blast.chill-touch"),
        plain[0] ?? "",
      ),
    );
    expect(errors(character)).toEqual([]);
    for (const id of [blast, spell("chill-touch")])
      expect(findSpell(character, id)?.castingOptions?.[0]?.cantripDamageBonuses).toHaveLength(1);
  });

  it("offers only the targets that fit each invocation", () => {
    const ids = catalog.classes[warlockId].featureChoices[0]?.options.map(({ id }) => id) ?? [];
    const targets = (slug: string) =>
      ids.filter((id) => id.startsWith(`${invocation(slug)}.`)).map((id) => id.split(".").at(-1));
    expect(targets("agonizing-blast")).toEqual([
      "chill-touch",
      "eldritch-blast",
      "poison-spray",
      "true-strike",
    ]);
    expect(targets("eldritch-spear")).toEqual(["eldritch-blast", "poison-spray"]);
    expect(targets("repelling-blast")).toEqual(targets("agonizing-blast"));
  });

  it("requires the cantrip", () => {
    const draft = choose(2, invocation("agonizing-blast.eldritch-blast"), ...plain.slice(0, 2));
    const without = {
      ...draft,
      learnedSpellIds: draft.learnedSpellIds.map((id) => (id === blast ? spell("mage-hand") : id)),
    };
    expect(validateBuilderDraft(without, catalog)).toContain(
      "Agonizing Blast: Eldritch Blast: choose the Eldritch Blast cantrip.",
    );
    expect(selected(toggle(choose(2), invocation("agonizing-blast.poison-spray")))).toEqual([]);
    const character = build(draft);
    character.build.learnedSpells[warlockId] = without.learnedSpellIds;
    expect(codes(character)).toContain("CLASS_OPTION_SPELL_REQUIRED");
  });
});

describe("Lessons of the First Ones", () => {
  it("grants Skilled on top of the species and background feats", () => {
    const draft = choose(2, lessons("skilled"), ...plain.slice(0, 2));
    expect(formField(draft, catalog, skilled)).toBeDefined();
    const character = build(draft);
    expect(errors(character)).toEqual([]);
    expect(character.build.featIds).toContain(skilled);
    const picks = character.build.proficiencyChoices.skills.filter((s) => s.sourceId === skilled);
    const times = character.build.featIds.filter((id) => id === skilled).length;
    expect(picks).toHaveLength(3 * times);
  });

  it("grants Magic Initiate with its own spells, and two lists for two invocations", () => {
    const draft = choose(
      2,
      lessons("magic-initiate.cleric"),
      lessons("magic-initiate.druid"),
      plain[0] ?? "",
    );
    const character = build(draft);
    expect(errors(character)).toEqual([]);
    for (const list of ["cleric", "druid"]) {
      expect(character.build.featIds).toContain(initiate(list));
      expect(character.build.choices.map((choice) => choice.choiceId)).toContain(
        `${initiate(list)}.choice.cantrips`,
      );
    }
  });

  it("does not repeat a feat that the character already has", () => {
    const draft = choose(2);
    const background = catalog.backgrounds[draft.backgroundId]?.featId ?? "";
    expect(background).not.toBe("");
    const option = lessons(background.replace("srd521.feat.origin.", ""));
    expect(selected(toggle(draft, option))).toEqual([]);
  });

  it("checks the recorded feat", () => {
    const character = build(choose(2, lessons("magic-initiate.wizard"), ...plain.slice(0, 2)));
    character.build.featIds = character.build.featIds.filter((id) => id !== initiate("wizard"));
    expect(codes(character)).toContain("CLASS_OPTION_FEAT_MISSING");
  });

  it("adds and later replaces a granted feat at level up", () => {
    const first = build(start(1));
    const second = createLevelUpDraft(first, catalog);
    const added = selected(second).find((id) => !selected(start(1)).includes(id)) ?? "";
    const withSkilled = toggle(toggle(second, added), lessons("skilled"));
    expect(formField(withSkilled, catalog, skilled)).toBeDefined();
    const character = levelUpCharacter(first, withSkilled, rulesPackage, options);
    expect(errors(character)).toEqual([]);
    const count = (document: CharacterDocument) =>
      document.build.proficiencyChoices.skills.filter((s) => s.sourceId === skilled).length;
    expect(count(character) - count(first)).toBe(3);

    const next = createLevelUpDraft(character, catalog);
    expect(next.originFeatSkillIds).toEqual(withSkilled.originFeatSkillIds);
    const swapped = toggle(next, lessons("skilled"), lessons("magic-initiate.cleric"));
    const replaced = levelUpCharacter(character, swapped, rulesPackage, options);
    expect(errors(replaced)).toEqual([]);
    expect(count(replaced)).toBe(count(first));
    expect(replaced.build.featIds).toContain(initiate("cleric"));

    const last = toggle(
      createLevelUpDraft(replaced, catalog),
      lessons("magic-initiate.cleric"),
      plain[0] ?? "",
    );
    const cleared = levelUpCharacter(replaced, last, rulesPackage, options);
    expect(errors(cleared)).toEqual([]);
    expect(cleared.build.featIds).not.toContain(initiate("cleric"));
    expect(
      cleared.build.choices.filter((choice) => choice.choiceId.startsWith(initiate("cleric"))),
    ).toEqual([]);
  });

  it("counts two changed invocations as two replacements", () => {
    const character = build(choose(2, lessons("skilled"), ...plain.slice(0, 2)));
    const draft = toggle(
      createLevelUpDraft(character, catalog),
      lessons("skilled"),
      plain[0] ?? "",
      lessons("magic-initiate.cleric"),
      plain[2] ?? "",
    );
    expect(previewLevelUp(character, draft, rulesPackage, options).issues).toContain(
      "Replace no more than 1 Warlock feature option during level up.",
    );
  });

  it("keeps the feat and its choices when another class gains a level", () => {
    const warlock = build(choose(2, lessons("skilled"), tome, plain[0] ?? ""));
    warlock.build.abilityScores.strength = 15;
    const fighter = levelUpCharacter(
      warlock,
      createLevelUpDraft(warlock, catalog, fighterId),
      rulesPackage,
      options,
    );
    expect(errors(fighter)).toEqual([]);
    expect([...fighter.build.featIds].sort()).toEqual(
      expect.arrayContaining([...warlock.build.featIds].sort()),
    );
    expect(fighter.build.choices).toEqual(expect.arrayContaining(warlock.build.choices));
  });
});

describe("Pact of the Tome", () => {
  const withBook = () => toggle(choose(1), tome);

  it("prepares three cantrips and two rituals from any spell list", () => {
    const draft = withBook();
    const character = build({
      ...draft,
      spellGrantChoices: {
        [bookCantrips]: ["sacred-flame", "fire-bolt", "guidance"].map(spell),
        [bookRituals]: ["detect-magic", "find-familiar"].map(spell),
      },
    });
    expect(errors(character)).toEqual([]);
    expect(findSpell(character, spell("sacred-flame"))).toMatchObject({
      prepared: true,
      notes: ["From your Book of Shadows cantrips."],
      castingOptions: [{ sourceId: warlockId, ability: "charisma" }],
    });
    const ritual = proposeSpellCast(
      { character, packages: [rulesPackage] },
      { spellId: spell("detect-magic"), asRitual: true },
    );
    expect(ritual.applicable).toBe(true);
    expect(ritual.nextState.expendedSpellSlots).toEqual(character.state.expendedSpellSlots);
    expect(
      proposeSpellCast(
        { character, packages: [rulesPackage] },
        { spellId: spell("detect-magic"), slotLevel: 1 },
      ).nextState.expendedSpellSlots,
    ).toEqual({ pact: 1 });
  });

  it("offers only spells that the character does not already have", () => {
    const draft = withBook();
    const field = formField(draft, catalog, bookCantrips);
    const ids = field && "options" in field ? field.options.map(({ id }) => id) : [];
    for (const id of draft.learnedSpellIds) expect(ids).not.toContain(id);
    expect(
      validateBuilderDraft(
        {
          ...draft,
          spellGrantChoices: {
            ...draft.spellGrantChoices,
            [bookCantrips]: [blast, spell("light"), spell("mending")],
          },
        },
        catalog,
      ),
    ).toContain("Choose 3 Book of Shadows cantrips that you do not already know.");
  });

  it("changes the book on a Short or Long Rest", () => {
    const character = build(withBook());
    const context = { character, packages: [rulesPackage] };
    const book = restSelections(character, rulesPackage).find(({ id }) => id === bookRituals);
    expect(book).toMatchObject({
      limits: [
        { event: "short-rest", maximum: 2 },
        { event: "long-rest", maximum: 2 },
      ],
    });
    const before = book?.selected.map(({ id }) => id) ?? [];
    const to = book?.options.map(({ id }) => id).find((id) => !before.includes(id)) ?? "";
    const replacement = { selectionId: bookRituals, from: before[0] ?? "", to };
    for (const event of ["short-rest", "long-rest"] as const) {
      const proposal = proposeRest(context, { event, selectionReplacements: [replacement] });
      expect(proposal.applicable).toBe(true);
      expect(
        proposal.nextBuild?.choices.find((c) => c.choiceId === bookRituals)?.optionIds,
      ).toEqual([to, before[1]]);
    }
    expect(
      proposeRest(context, {
        event: "short-rest",
        selectionReplacements: [{ ...replacement, to: spell("fireball") }],
      }).applicable,
    ).toBe(false);
  });

  it("keeps the book at level up and drops it with the invocation", () => {
    const character = build(withBook());
    const draft = createLevelUpDraft(character, catalog);
    expect(formField(draft, catalog, bookCantrips)).toBeDefined();
    const kept = levelUpCharacter(character, draft, rulesPackage, options);
    expect(errors(kept)).toEqual([]);
    expect(kept.build.choices).toEqual(expect.arrayContaining(character.build.choices));
    const dropped = levelUpCharacter(
      character,
      toggle(draft, tome, plain[1] ?? ""),
      rulesPackage,
      options,
    );
    expect(errors(dropped)).toEqual([]);
    expect(dropped.build.choices.map((choice) => choice.choiceId)).not.toContain(bookCantrips);
  });

  it.each([
    [bookCantrips, ["light"], "OPTION_SPELL_COUNT_INVALID"],
    [bookRituals, ["detect-magic", "shield"], "OPTION_SPELL_INVALID"],
  ])("reports invalid saved picks in %s", (id, slugs, code) => {
    const character = build(withBook());
    character.build.choices = character.build.choices.map((choice) =>
      choice.choiceId === id ? { ...choice, optionIds: slugs.map(spell) } : choice,
    );
    expect(codes(character)).toContain(code);
  });
});
