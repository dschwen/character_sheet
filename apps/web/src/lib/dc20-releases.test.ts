import { describe, expect, it } from "vitest";
import forms from "../../../../packages/content-dc20-0.10/creation/index.mjs";
import { resolveCheckRoll } from "../../../../packages/system-workflows/check-roll.mjs";
import {
  advanceTeamTurn,
  beginTeamTurns,
  emptyTeamEncounter,
  initiativeOutcome,
} from "../../../../packages/system-workflows/encounter.mjs";
import { delayOptions } from "../../../../packages/system-workflows/delayed-initiative.mjs";
import { availableInitiativeGrants } from "../../../../packages/system-workflows/initiative-benefits.mjs";
import { campaignCommandDefinitions } from "../../scripts/campaign-commands.mjs";
import {
  evaluateCharacter,
  loadCampaignSystems,
  readCharacterRule,
} from "../../scripts/campaign-rules.mjs";

const defaults = forms.definitions.defaultBuild;
const spells = ["heal", "mass-heal", "bless", "light"].map((id) => "dc20.spell." + id);
const loadout = (armor = "defensive", shield = "buckler", off = "orb") => ({
  inventory: ["short-sword", "orb", shield, armor, "herbalist"].map((id) => ({ id, quantity: 1 })),
  armor,
  held: ["short-sword", off],
});
function document(id: string, build: object, state: object = {}) {
  return {
    system: "dc20",
    edition: "0.10",
    schemaVersion: "0.1.0",
    id,
    name: id,
    build: { ...defaults, ...build },
    state: {
      loadout: { inventory: [], held: [], armor: "" },
      health: 5,
      action: 3,
      stamina: 0,
      mana: 0,
      grit: 1,
      rest: 4,
      ...state,
    },
  };
}

const cleric = { className: "Cleric" };
const magic = {
  divineDamage: "Fire",
  first: { domain: "magic", tag: "Fire", spell: "dc20.spell.fireball" },
  second: { domain: "magic", tag: "Healing", spell: "dc20.spell.close-wound" },
};
const documents = [
  document("paragon", {
    level: 3,
    advancement: { path: "martial", talent: "ancestry", maneuvers: ["parry"] },
    specialization: { subclass: "paragon", attribute: "Agility", maneuvers: ["brace"] },
    paragon: { talent: "strength" },
    className: "Barbarian",
  }),
  document(
    "level-four",
    {
      level: 4,
      advancement: { path: "martial", talent: "novice", feature: "rage", maneuvers: ["brace"] },
      specialization: { subclass: "sentinel", attribute: "Agility", maneuvers: ["parry"] },
      fourth: {
        path: "spellcaster",
        talent: "strength",
        list: "Cleric",
        spells: ["dc20.spell.heal"],
      },
    },
    { mana: 3 },
  ),
  document("level-three", {
    level: 3,
    advancement: { path: "martial", talent: "ancestry", maneuvers: ["brace"] },
    specialization: { subclass: "hero", attribute: "Intelligence", maneuvers: ["parry"] },
  }),
  document(
    "multiclass",
    {
      level: 2,
      advancement: { path: "martial", talent: "novice", feature: "stance", maneuvers: ["parry"] },
      stances: ["Bear", "Gazelle"],
    },
    { stance: "Gazelle" },
  ),
  document(
    "favored",
    {
      className: "Hunter",
      level: 2,
      terrains: ["Forest", "Grassland"],
      advancement: {
        path: "martial",
        talent: "expanded-terrains",
        terrains: ["Desert", "Coast"],
        maneuvers: ["parry"],
      },
    },
    { terrain: "Grassland" },
  ),
  document(
    "advanced",
    {
      level: 2,
      advancement: {
        path: "spellcaster",
        list: "Cleric",
        talent: "attributes",
        first: "Agility",
        second: "Intelligence",
        spells: ["dc20.spell.heal"],
      },
    },
    { mana: 3 },
  ),
  document("champion", { skills: ["Athletics", "Awareness"] }, { stamina: 1 }),
  document("dead", {}, { health: -4, action: 0 }),
  document("down", {}, { health: 0, action: 1 }),
  document("cleric", cleric, { mana: 3 }),
  document("learned", { ...cleric, spells }, { mana: 3 }),
  document("equipped", { ...cleric, spells }, { loadout: loadout(), mana: 3 }),
  document("magic", { ...cleric, spells, order: magic }, { loadout: loadout(), mana: 8 }),
  document(
    "peace",
    {
      ...cleric,
      spells,
      order: {
        divineDamage: "Radiant",
        first: { domain: "peace", maneuver: "parry" },
        second: { domain: "knowledge" },
      },
      trades: [{ name: "Arcana", rank: 2 }],
    },
    { loadout: loadout("deflecting-heavy", "tower-shield", "tower-shield"), mana: 3 },
  ),
  document("overspent", { skillConversions: 6 }),
  document("too-much-mana", cleric, { mana: 7 }),
];

interface Rules {
  packageVersion: string;
  bundleDigest: string;
  campaign: {
    rolledActions: { id: string; propose: string; resolve: string }[];
    targetedRolls: { choices: string; target: string; propose: string; resolve: string };
  };
  targetedPresentations: { action: string }[];
  encounter?: Parameters<typeof beginTeamTurns>[0];
  initiativeBenefits?: Parameters<typeof availableInitiativeGrants>[0];
  delayedInitiative?: Parameters<typeof delayOptions>[0];
}
interface Check {
  id: string;
  modifier: number;
  diceSize: number;
  critical?: { success: number; failure: number };
}
type Character = ReturnType<typeof document>;

// What a character's sheet and the campaign commands make of it, with fixed dice.
function traceCharacters(rules: Rules) {
  const evaluated = documents.map((character) => {
    try {
      const evaluation = evaluateCharacter(rules, character) as unknown as {
        validations: { code: string; message: { en: string } }[];
      };
      return { character, evaluation };
    } catch (error) {
      return { character, error: (error as Error).message };
    }
  });
  const valid = evaluated.flatMap(({ character, evaluation }) =>
    evaluation?.validations.length === 0 ? [character] : [],
  );
  const read = (name: string, args: unknown[], character: Character) =>
    readCharacterRule(rules, name, args, character) as Record<string, unknown>;
  const { targetedRolls } = rules.campaign;
  return evaluated.map(({ character, evaluation, error }) => {
    if (!evaluation) return { id: character.id, error };
    const { validations, checks, ...sheet } = evaluation as typeof evaluation & {
      checks: Check[];
    };
    if (validations.length > 0)
      return { id: character.id, rejected: validations.map(({ message }) => message.en) };
    return {
      id: character.id,
      sheet,
      checks: checks.map((check) => ({
        check,
        results: [1, 12, 20].map((die) =>
          resolveCheckRoll(
            { ...check, request: { diceCount: 2, diceSize: check.diceSize }, keep: "highest" },
            [die, 1],
          ),
        ),
      })),
      targeted: rules.targetedPresentations.map(({ action }) => {
        const targets = valid.filter(
          (target) => read(targetedRolls.target, [action], target).eligible,
        );
        const proposal = read(
          targetedRolls.propose,
          [{ action, prepaid: [], targets: [read(targetedRolls.target, [action], character)] }],
          character,
        );
        return {
          action,
          choices: read(targetedRolls.choices, [action, [[]]], character),
          eligible: targets.map(({ id }) => id),
          casts: proposal.available
            ? [1, 12, 20].map((die) =>
                read(targetedRolls.resolve, [proposal, [die], []], character),
              )
            : proposal.available,
        };
      }),
      rolled: rules.campaign.rolledActions.map(({ id, propose, resolve }) => ({
        id,
        results: (id === "sheet.weapon-attack"
          ? ["short-sword", "longbow"].map((item) => ({ item, defense: 10, advantage: 0 }))
          : id === "sheet.rest-save"
            ? [{ kind: "long", first: "light", second: "light" }]
            : [{ grit: 1 }]
        ).map((request) => {
          const proposal = read(propose, [request], character);
          return proposal.available
            ? [1, 4, 12, 20].map((die) => read(resolve, [proposal, [die], []], character))
            : false;
        }),
      })),
    };
  });
}

function traceEncounter({ encounter, initiativeBenefits, delayedInitiative }: Rules) {
  if (!encounter) return;
  const [first, second] = [
    "00000000-0000-4000-8000-000000000001",
    "00000000-0000-4000-8000-000000000002",
  ] as const;
  const setup = {
    ...emptyTeamEncounter(),
    id: first,
    phase: "initiative" as const,
    difficulty: 13,
  };
  let state = beginTeamTurns(encounter, {
    ...setup,
    participants: [
      { id: first, name: "A", result: initiativeOutcome(encounter, setup, 13, "success") },
      { id: second, name: "B", result: initiativeOutcome(encounter, setup, 2, "failure") },
    ],
  });
  state = {
    ...state,
    slots: state.slots.map((slot, index) => ({
      ...slot,
      party: index === 0 ? [first] : index === 2 ? [second] : [],
      label: index === 1 ? "Goblins" : "",
    })),
  };
  return Array.from({ length: 5 }, () => {
    const turn = state;
    state = advanceTeamTurn(state);
    return {
      turn,
      grants: [first, second].map((id) =>
        availableInitiativeGrants(initiativeBenefits, turn, undefined, id),
      ),
      delays: delayOptions(delayedInitiative, turn, first, undefined),
    };
  });
}

const { dc20 } = loadCampaignSystems() as unknown as { dc20: Rules };

describe("released DC20 packages", () => {
  it("keeps the released behavior", async () => {
    const rules = dc20;
    const version = rules.packageVersion;
    const trace = {
      commands: [...campaignCommandDefinitions(rules).keys()],
      encounter: traceEncounter(rules),
      characters: traceCharacters(rules),
    };
    await expect(JSON.stringify(trace, null, 1) + "\n").toMatchFileSnapshot(
      `__snapshots__/dc20-package-${version}.snap`,
    );
  });
});
