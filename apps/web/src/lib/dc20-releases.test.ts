import { describe, expect, it } from "vitest";
import creation from "../../../../packages/content-dc20-0.10/creation.json";
import {
  advanceTeamTurn,
  beginTeamTurns,
  emptyTeamEncounter,
  initiativeOutcome,
} from "../../../../packages/system-workflows/encounter.mjs";
import { proposeAttack, resolveAttack } from "../../../../packages/system-workflows/attacks.mjs";
import { delayOptions } from "../../../../packages/system-workflows/delayed-initiative.mjs";
import { availableInitiativeGrants } from "../../../../packages/system-workflows/initiative-benefits.mjs";
import {
  evaluateSheet,
  proposeSheetAction,
  resolveSheetRoll,
} from "../../../../packages/system-workflows/sheet.mjs";
import {
  proposeSheetTargetedAction,
  sheetTargetEligible,
} from "../../../../packages/system-workflows/targeted-actions.mjs";
import { campaignCommandDefinitions } from "../../scripts/campaign-commands.mjs";
import { campaignRuleVersions, loadCampaignSystems } from "../../scripts/campaign-rules.mjs";
import type { SystemRules } from "./system-packages.mjs";

const { defaults } = creation.creation;
const spells = ["heal", "mass-heal", "bless", "light"].map((id) => "dc20.spell." + id);
const equipment = {
  arsenal: { first: "short-sword", second: "orb", third: "buckler" },
  armor: "defensive",
  tools: "herbalist",
  held: ["first", "second"],
};

function document(id: string, build: object, state: object = {}) {
  return {
    system: "dc20",
    edition: "0.10",
    schemaVersion: "0.1.0",
    id,
    name: id,
    build: { ...defaults, ...build },
    state: { health: 5, action: 3, stamina: 0, mana: 0, grit: 1, rest: 4, ...state },
  };
}

const cleric = { className: "Cleric" };
const magic = {
  divineDamage: "Fire",
  first: { domain: "magic", tag: "Fire", spell: "dc20.spell.fireball" },
  second: { domain: "magic", tag: "Healing", spell: "dc20.spell.close-wound" },
};
const documents = [
  document("champion", { skills: ["Athletics", "Awareness"] }, { stamina: 1 }),
  document("dead", {}, { health: -4 }),
  document("cleric", cleric, { mana: 3 }),
  document("learned", { ...cleric, spells }, { mana: 3 }),
  document("equipped", { ...cleric, spells, equipment }, { mana: 3 }),
  document("magic", { ...cleric, spells, equipment, order: magic }, { mana: 8 }),
  document(
    "peace",
    {
      ...cleric,
      spells,
      equipment: {
        ...equipment,
        armor: "deflecting-heavy",
        arsenal: { ...equipment.arsenal, third: "tower-shield" },
        held: ["first", "third"],
      },
      order: {
        divineDamage: "Radiant",
        first: { domain: "peace", maneuver: "parry" },
        second: { domain: "knowledge" },
      },
      trades: [{ name: "Arcana", rank: 2 }],
    },
    { mana: 3 },
  ),
  document("overspent", { skillConversions: 6 }),
  document("too-much-mana", cleric, { mana: 7 }),
];

type Rules = SystemRules & { packageVersion: string; bundleDigest: string };

function traceCharacters(rules: Rules) {
  const parsed = documents.map((input) => ({ input, result: rules.schema.safeParse(input) }));
  const targets = parsed.flatMap(({ result }) => (result.success ? [result.data] : []));
  return parsed.map(({ input, result }) => {
    if (!result.success)
      return { id: input.id, rejected: result.error.issues.map(({ message }) => message) };
    const character = result.data;
    const inputs = rules.sheetInputs(character);
    const view = evaluateSheet(rules.sheetDefinition, inputs);
    return {
      id: input.id,
      character,
      facts: Object.fromEntries(
        Object.keys(rules.sheetDefinition.facts).map((id) => [id, view.read("facts." + id)]),
      ),
      readouts: rules.sheetDefinition.summary.readouts.map(view.text),
      resources: view.resources,
      actions: Object.fromEntries(
        Object.entries(rules.sheetDefinition.actions).map(([id, action]) => {
          const proposal = proposeSheetAction(view, action, 1);
          return [
            id,
            proposal?.type === "roll"
              ? {
                  proposal,
                  results: [1, 12, 20].map((die) => resolveSheetRoll(proposal, [die, 1])),
                }
              : proposal,
          ];
        }),
      ),
      targeted: (rules.sheetTargetedActions ?? []).map((action) => ({
        action: action.presentation.action,
        eligible: targets
          .filter((target) =>
            sheetTargetEligible(action, rules.sheetDefinition, rules.sheetInputs(target)),
          )
          .map(({ id }) => id),
        casts: [1, 12, 20].map((die) =>
          proposeSheetTargetedAction(
            action,
            rules.sheetDefinition,
            inputs,
            [rules.sheetInputs(character)],
            () => die,
          ),
        ),
      })),
      attacks: rules.attack
        ? ["first", "second"].map((slot) => {
            const proposal =
              rules.attack &&
              proposeAttack(rules.attack, rules.sheetDefinition, inputs, {
                slot,
                defense: 10,
                advantage: 0,
              });
            return proposal && [1, 4, 12, 20].map((die) => resolveAttack(proposal, [die]));
          })
        : undefined,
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
const versions = campaignRuleVersions<Rules>(dc20);

describe("released DC20 packages", () => {
  // A campaign keeps its package after a deployment. Add a release instead of updating a snapshot.
  it.each(versions.map((rules) => [rules.packageVersion, rules] as const))(
    "package %s keeps its released behavior",
    async (version, rules) => {
      const trace = {
        commands: [...campaignCommandDefinitions(rules).keys()],
        encounter: traceEncounter(rules),
        characters: traceCharacters(rules),
      };
      await expect(JSON.stringify(trace, null, 1) + "\n").toMatchFileSnapshot(
        `__snapshots__/dc20-package-${version}.snap`,
      );
    },
  );
});
