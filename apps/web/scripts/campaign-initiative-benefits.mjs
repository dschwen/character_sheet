import { randomInt } from "node:crypto";
import { z } from "zod";
import {
  availableInitiativeGrants,
  spendInitiativeGrants,
  withInitiativeGrants,
} from "../../../packages/system-workflows/initiative-benefits.mjs";
import {
  evaluateSheet,
  proposeSheetAction,
  resolveSheetRoll,
} from "../../../packages/system-workflows/sheet.mjs";
import { loadEncounter, saveEncounter } from "./campaign-encounters.mjs";
import { RequestError } from "./campaign-errors.mjs";
import { appendCampaignRoll } from "./campaign-rolls.mjs";
import { parseRulesCharacter } from "./campaign-rules.mjs";

const encounterId = z.uuid();

function requireActiveEncounter(context) {
  const encounter = context.encounter ?? loadEncounter(context.db, context.campaignId);
  if (
    encounter.teamEncounter?.id !== context.inputs.encounterId ||
    encounter.teamEncounter.phase !== "turns"
  )
    throw new RequestError(409, "These initiative benefits are no longer active.");
  if (encounter.initiativeBenefitUses?.encounterId !== encounter.teamEncounter.id)
    throw new RequestError(409, "This encounter tracks its initiative benefits at the table.");
  return encounter;
}

function grantsFor({ rules, actor }, encounter) {
  return availableInitiativeGrants(
    rules.initiativeBenefits,
    encounter.teamEncounter,
    encounter.initiativeBenefitUses,
    actor.id,
  );
}

export function spendGrants({ db, campaignId, actor }, encounter, grants) {
  return saveEncounter(db, campaignId, {
    ...encounter,
    initiativeBenefitUses: spendInitiativeGrants(
      encounter.teamEncounter.id,
      encounter.initiativeBenefitUses,
      actor.id,
      grants,
    ),
  });
}

/** Returns the selected roll grants, or rejects the command when one is spent or expired. */
export function claimRollGrants(context) {
  const encounter = requireActiveEncounter(context);
  const { grants: selected } = context.inputs;
  const grants = grantsFor(context, encounter).filter(
    ({ id, effect }) => effect.type !== "incoming-advantage" && selected.includes(id),
  );
  if (grants.length !== selected.length)
    throw new RequestError(409, "One of the selected initiative benefits was spent or expired.");
  return { encounter, grants };
}

export function rollBonusDice(bonusDice) {
  return bonusDice.map((sides) => ({ sides, value: randomInt(1, sides + 1) }));
}

function rollWithGrants(context) {
  const { db, rules, campaignId, actor, user, command, inputs } = context;
  const { encounter, grants } = claimRollGrants(context);

  const { character } = parseRulesCharacter(rules, JSON.parse(actor.document));
  const definition = Object.hasOwn(rules.sheetDefinition.actions, inputs.check)
    ? rules.sheetDefinition.actions[inputs.check]
    : undefined;
  if (definition?.type !== "roll" || inputs.check === rules.encounter.initiative.action)
    throw new RequestError(422, "Choose a check or save for this initiative benefit.");
  const view = evaluateSheet(rules.sheetDefinition, rules.sheetInputs(character));
  const proposal = proposeSheetAction(view, definition, inputs.advantage);
  if (proposal?.type !== "roll")
    throw new RequestError(422, "This check is unavailable on the saved sheet.");
  const boosted = withInitiativeGrants(proposal, grants, inputs.advantage);
  const { request, keep } = boosted.proposal;
  const dice = Array.from({ length: request.diceCount }, () => randomInt(1, request.diceSize + 1));
  const base = resolveSheetRoll(boosted.proposal, dice);
  const bonus = rollBonusDice(boosted.bonusDice);
  const total = base.total + bonus.reduce((sum, die) => sum + die.value, 0);
  const keepNotation = request.diceCount > 1 ? (keep === "lowest" ? "kl1" : "kh1") : "";
  const modifier = proposal.modifier > 0 ? "+" + proposal.modifier : proposal.modifier || "";
  const result = {
    label: request.label,
    total,
    expression: `${request.diceCount}d${request.diceSize}${keepNotation}${modifier}${bonus.map(({ sides }) => `+d${sides}`).join("")}`,
    detail: [
      `kept ${base.kept} from ${dice.join(", ")}`,
      ...grants.filter(({ effect }) => effect.type === "advantage").map(({ label }) => label),
      ...bonus.map(({ sides, value }) => `bonus d${sides}: ${value}`),
      ...(base.critical ? [`critical ${base.critical}`] : []),
    ].join(" · "),
    dice: [
      { size: request.diceSize, values: dice },
      ...bonus.map(({ sides, value }) => ({ size: sides, values: [value] })),
    ],
  };
  const receipt = appendCampaignRoll(db, campaignId, user, command.requestId, actor.name, result);
  if (!receipt) throw new RequestError(409, "This request ID was already used for a roll.");
  const saved = spendGrants(context, encounter, grants);
  return { roll: result, encounterRevision: saved.revision };
}

function resolveIncomingAttack(context) {
  const encounter = requireActiveEncounter(context);
  const grants = grantsFor(context, encounter).filter(
    ({ effect }) => effect.type === "incoming-advantage",
  );
  if (!grants.length)
    throw new RequestError(409, "This character has no active first incoming attack benefit.");
  return { encounter: spendGrants(context, encounter, grants) };
}

export const initiativeBenefitCommands = [
  [
    "team.roll-with-benefits",
    {
      actor: "revision",
      inputs: z
        .object({
          encounterId,
          check: z.string().min(1).max(100),
          advantage: z.number().int().min(-10).max(10).default(0),
          grants: z
            .array(z.string().min(1).max(80))
            .min(1)
            .max(12)
            .refine((grants) => new Set(grants).size === grants.length, "Choose distinct grants."),
        })
        .strict(),
      apply: rollWithGrants,
    },
  ],
  [
    "team.resolve-incoming-attack",
    {
      gmOnly: true,
      actor: "character",
      encounter: true,
      inputs: z.object({ encounterId }).strict(),
      apply: resolveIncomingAttack,
    },
  ],
];
