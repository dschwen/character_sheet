import { describe, expect, it } from "vitest";
import type { CharacterDocument } from "../../../../packages/rules-core/src/test/dnd/character.js";
import { evaluateCharacter } from "../../../../packages/rules-core/src/test/dnd/index.js";
import {
  bardId,
  buildCharacter,
  characterBuilderCatalog,
  defaultBuilderDraft,
  type BuilderClassId,
  clericId,
  sorcererId,
  warlockId,
  wizardId,
} from "../test/dnd-forms";
import { loadPackageSheet } from "./declared-sheet";
import type { DicePoolRollRequest } from "./dice-roll";
import { loadDndData } from "../test/dnd-test-data";

const { rulesPackage } = loadDndData();
const catalog = characterBuilderCatalog(rulesPackage);
const program = loadPackageSheet(rulesPackage);
const spellId = (name: string) => `srd521.spell.${name}`;

interface Command {
  id: string;
  label: string;
  disabled?: boolean;
  action: [string, ...unknown[]];
}
interface Card {
  title: string;
  detail?: string;
  lines: string[];
  fields: { id: string; label: string; options?: { id: string }[] }[];
  commands: Command[];
  groups?: Card[];
}

/** A character with a spell ready, and the sheet that answers its commands with fixed dice. */
function caster(classId: BuilderClassId, level: number, name: string) {
  let character: CharacterDocument = buildCharacter(
    defaultBuilderDraft(classId, catalog, level, "Caster"),
    rulesPackage,
    { id: "caster", now: new Date("2026-12-14T12:00:00Z") },
  );
  const id = spellId(name);
  const known = () =>
    evaluateCharacter({ character, packages: [rulesPackage] }).spells.find(
      (spell) => spell.id === id,
    );
  if (!known()) {
    const { level: spellLevel } = rulesPackage.entities.find((entity) => entity.id === id)
      ?.body as { level: number };
    if (spellLevel === 0) character.build.learnedSpells[classId]?.splice(0, 1, id);
    else character.state.loadout.preparedSpells[classId]?.splice(0, 1, id);
  }
  expect(known(), name).toBeDefined();
  const controls: Record<string, string | number | boolean> = {};
  const pools: DicePoolRollRequest[] = [];
  let natural = 12;
  const open = () =>
    program.open({
      character,
      controls: { ...controls },
      externalEffects: [],
      targetedActions: [],
    });
  const run = ([command, ...args]: [string, ...unknown[]]) =>
    open().run(
      command,
      args,
      {},
      {
        message: () => undefined,
        set: (changes) => Object.assign(controls, changes),
        save: (value) => {
          character = (value as { character: CharacterDocument }).character;
        },
        rollCheck: (value) => {
          const { request } = value as { request: { modifier: number } };
          return Promise.resolve({ kept: natural, total: natural + request.modifier });
        },
        rollPool: (value) => {
          pools.push(value as DicePoolRollRequest);
          return Promise.resolve({ total: 10 });
        },
      },
    );
  const card = () => (open().block("castFeedback") as { cards: Card[] }).cards[0];
  const button = (label: RegExp, group?: number) => {
    const owner = group === undefined ? card() : card()?.groups?.[group];
    const found = owner?.commands.find((command) => label.test(command.label));
    if (!found) throw new Error(`No button ${String(label)}`);
    return found;
  };
  return {
    controls,
    pools,
    card,
    button,
    cast: (slot?: number) => run(["cast", id, false, null, slot]),
    press: (label: RegExp, group?: number) => run(button(label, group).action),
    attack: (value: number, group?: number) => {
      natural = value;
      return run(button(/^Attack/, group).action);
    },
  };
}

describe("the casting result", () => {
  it("offers damage only after the attack, and each roll once", async () => {
    const { cast, card, button, attack, press, pools } = caster(clericId, 5, "guiding-bolt");
    expect(card()).toBeUndefined();
    await cast(1);
    expect(button(/^Attack/).disabled).toBe(false);
    expect(button(/damage$/)).toMatchObject({
      label: "Roll 4d6 radiant damage",
      disabled: true,
    });
    await press(/damage$/);
    expect(pools).toEqual([]);
    await attack(12);
    expect(button(/^Attack/).disabled).toBe(true);
    expect(button(/damage$/).disabled).toBe(false);
    await press(/damage$/);
    expect(pools).toMatchObject([{ diceCount: 4, diceSize: 6, modifier: 0 }]);
    expect(button(/damage$/).disabled).toBe(true);
    await press(/damage$/);
    expect(pools).toHaveLength(1);
    expect(card()?.lines).toContain("10 radiant damage");
    await cast(1);
    expect(button(/^Attack/).disabled).toBe(false);
    expect(button(/damage$/).disabled).toBe(true);
  });

  it("doubles the dice after a natural 20 and stops after a natural 1", async () => {
    const { cast, card, button, attack, press, pools } = caster(clericId, 5, "guiding-bolt");
    await cast(3);
    await attack(20);
    expect(button(/damage$/).label).toBe("Critical: roll 12d6 radiant damage");
    expect(card()?.lines.join(" ")).toContain("Critical Hit");
    await press(/damage$/);
    expect(pools).toMatchObject([{ diceCount: 12, diceSize: 6 }]);
    await cast(1);
    await attack(1);
    expect(card()?.lines.join(" ")).toContain("natural 1: the attack misses");
    expect(button(/damage$/).disabled).toBe(true);
  });

  it("rolls each beam and ray separately, with one more ray for a higher slot", async () => {
    const warlock = caster(warlockId, 5, "eldritch-blast");
    await warlock.cast();
    expect(warlock.card()?.groups?.map(({ title }) => title)).toEqual(["Attack 1", "Attack 2"]);
    await warlock.attack(20, 0);
    expect(warlock.button(/damage$/, 0).label).toMatch(/^Critical: roll 2d10/);
    expect(warlock.button(/damage$/, 1).disabled).toBe(true);
    const sorcerer = caster(sorcererId, 5, "scorching-ray");
    await sorcerer.cast(3);
    expect(sorcerer.card()?.groups?.map(({ title }) => title)).toEqual([
      "Ray 1",
      "Ray 2",
      "Ray 3",
      "Ray 4",
    ]);
  });

  it("adds Elemental Affinity to one damage roll of a casting", async () => {
    const { cast, attack, press, pools } = caster(sorcererId, 7, "scorching-ray");
    await cast(2);
    for (const ray of [0, 1]) {
      await attack(10, ray);
      await press(/damage$/, ray);
    }
    expect(pools.map(({ modifier }) => modifier)).toEqual([3, 0]);
  });

  it("rolls the damage of a saving throw without an attack, scaled by the slot", async () => {
    const { cast, card, button, press, pools } = caster(sorcererId, 7, "fireball");
    await cast(4);
    expect(card()?.commands.map(({ label }) => label)).toEqual(["Roll 9d6+3 fire damage", "Done"]);
    expect(card()?.lines[0]).toMatch(/^Dexterity save DC \d+ · half damage on a success$/);
    await press(/damage$/);
    expect(pools).toMatchObject([{ diceCount: 9, diceSize: 6 }]);
    expect(card()?.lines).toContain("10 fire damage, or 5 on a successful save");
    expect(button(/damage$/).disabled).toBe(true);
  });

  it("rolls each dart of Magic Missile without an attack", async () => {
    const { cast, card, button } = caster(wizardId, 5, "magic-missile");
    await cast(2);
    expect(card()?.groups).toHaveLength(4);
    expect(card()?.groups?.[0]?.commands).toHaveLength(1);
    expect(button(/damage$/, 3)).toMatchObject({
      label: "Roll 1d4+1 force damage",
      disabled: false,
    });
  });

  it("lets the caster choose the damage type", async () => {
    const { cast, card, controls, attack, press, pools } = caster(sorcererId, 1, "chromatic-orb");
    await cast(1);
    const field = card()?.fields.find(({ label }) => label === "Damage type");
    expect(field?.options?.map(({ id }) => id)).toContain("thunder");
    controls[field?.id ?? ""] = "thunder";
    await attack(15);
    await press(/thunder damage$/);
    expect(pools[0]?.label).toContain("thunder damage");
  });

  it("keeps half of the initial damage when Acid Arrow misses", async () => {
    const { cast, card, button, attack, press } = caster(wizardId, 5, "acid-arrow");
    await cast(2);
    await attack(1);
    expect(button(/4d4/).disabled).toBe(false);
    expect(button(/2d4/).disabled).toBe(true);
    await press(/4d4/);
    expect(card()?.lines).toContain("10 acid damage, so 5 on the miss");
  });

  it("keeps the notes of a casting as separate, complete lines", async () => {
    const { cast, card } = caster(clericId, 5, "shield-of-faith");
    await cast(1);
    expect(card()?.lines).toEqual([
      "Concentration started",
      `Set "Shield of Faith" on the target's sheet.`,
    ]);
    const familiar = caster(wizardId, 5, "find-familiar");
    Object.assign(familiar.controls, {
      "cast-id": spellId("find-familiar"),
      "cast-notes": "One note.\nAnother note.",
    });
    expect(familiar.card()?.lines).toEqual(["One note.", "Another note."]);
  });

  it("heals once and disappears when done", async () => {
    const { cast, card, button, press, pools } = caster(bardId, 5, "healing-word");
    await cast(2);
    await press(/^Heal/);
    expect(pools).toMatchObject([{ diceCount: 4, diceSize: 4 }]);
    expect(button(/^Heal/).disabled).toBe(true);
    expect(card()?.lines).toContain("10 Hit Points restored");
    await press(/^Done$/);
    expect(card()).toBeUndefined();
  });
});

it("has the damage of every spell that makes a spell attack", () => {
  for (const { id, kind, body } of rulesPackage.entities)
    if (kind === "spell" && (body as { attackType: string | null }).attackType)
      expect((body as { damage: unknown[] }).damage, id).not.toEqual([]);
});
