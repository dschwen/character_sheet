import { applyStateChanges } from "../src/lib/system-packages.mjs";
import { z } from "zod";
import { applySharedCast } from "./campaign-casting.mjs";
import {
  encounterOperationSchema,
  initiativeScore,
  loadEncounter,
  recordInitiative,
  updateEncounter,
} from "./campaign-encounters.mjs";
import { RequestError } from "./campaign-errors.mjs";
import { appendCampaignRoll, rollInputsSchema } from "./campaign-rolls.mjs";
import {
  descendingInitiative,
  parseRulesCharacter,
  proposeUpdate,
  readCharacterRule,
  sheetUpdateIds,
} from "./campaign-rules.mjs";
import {
  syncCastTimer,
  syncCharacterTimers,
  updateStatusTimers,
} from "./campaign-status-timers.mjs";
import { delayedTurnCommand, teamEncounterCommands } from "./campaign-team-encounter.mjs";
import { initiativeBenefitCommands } from "./campaign-initiative-benefits.mjs";
import { targetedRollCommand } from "./campaign-targeted-actions.mjs";
import { requireOutsideCombat } from "./campaign-action-timing.mjs";
import { rolledActionCommand } from "./campaign-attacks.mjs";
import { rulesEngineOf } from "../src/lib/system-packages.mjs";

const id = z.uuid();
const sheetRevision = z.number().int().positive();
const encounterRevision = z.number().int().nonnegative();
const target = z.object({ id, revision: sheetRevision }).strict();
const commandSchema = z
  .object({
    actionId: z.string().min(1).max(100),
    requestId: id,
    expectedViewer: z.string().optional(),
    actor: z.object({ id, revision: sheetRevision.optional() }).strict().optional(),
    targets: z.array(target).max(60).default([]),
    encounterRevision: encounterRevision.optional(),
    inputs: z.record(z.string(), z.unknown()).default({}),
  })
  .strict()
  .refine(
    ({ targets }) => new Set(targets.map(({ id }) => id)).size === targets.length,
    "Choose distinct target characters.",
  );

const initiativeInputs = rollInputsSchema.extend({ total: initiativeScore });
const encounterInputs = z.object({ operation: encounterOperationSchema }).strict();

/** Casts a spell of the package on campaign characters. */
function sharedCastCommand(rules, presentation) {
  const { rulesPackage } = rules;
  const names = rules.campaign.sharedCasts;
  const { entity: spellId, resource, confirmation } = presentation;
  return {
    presentation,
    actor: "revision",
    // The rules set the limit for the spell slot.
    targets: { min: 1, max: 60 },
    inputs: z
      .object({
        [resource.input]: z.number().int().positive(),
        [confirmation.input]: z.literal(true),
      })
      .strict(),
    options: (character) =>
      rulesEngineOf(rulesPackage).read(names.choices, [spellId], {
        character,
        packages: [rulesPackage],
      }),
    apply({ db, campaignId, actor, targets, inputs }) {
      const spell = { spellId, slotLevel: inputs[resource.input] };
      const cast = applySharedCast(db, rules, campaignId, actor, targets, spell);
      syncCastTimer(db, rules, campaignId, cast.castId);
      syncCharacterTimers(db, rules, campaignId, cast.caster);
      return { castId: cast.castId };
    },
  };
}

// Commands of an encounter whose participants act in descending order of initiative.
const descendingInitiativeCommands = new Map([
  [
    "record-initiative",
    {
      actor: "character",
      inputs: initiativeInputs,
      apply({ db, campaignId, user, command, actor, inputs }) {
        const initiative = recordInitiative(db, campaignId, actor.id, actor.name, inputs.total);
        if (!initiative.recorded) return { initiative };
        const roll = appendCampaignRoll(
          db,
          campaignId,
          user,
          command.requestId,
          actor.name,
          inputs,
        );
        if (!roll) throw new RequestError(409, "This request ID was already used for a roll.");
        return { ...roll, initiative };
      },
    },
  ],
  [
    "update-encounter",
    {
      gmOnly: true,
      encounter: true,
      inputs: encounterInputs,
      apply({ db, rules, campaignId, encounter, inputs }) {
        return {
          encounter: updateEncounter(
            db,
            campaignId,
            encounter,
            inputs.operation,
            (round, initial) => updateStatusTimers(db, rules, campaignId, round, initial),
          ),
        };
      },
    },
  ],
]);

const emptyInputs = z.object({}).strict();

function applySheetUpdate({ db, rules, campaignId, actor, inputs }, id, propose) {
  const { character } = parseRulesCharacter(rules, JSON.parse(actor.document));
  // Only the package computes changes. Never accept a client-supplied resource delta.
  const proposal = propose && readCharacterRule(rules, propose, [inputs], character);
  const changes = propose
    ? proposal?.available && !proposal.needsRoll
      ? proposal.changes
      : undefined
    : proposeUpdate(rules, character, id);
  if (!changes) throw new RequestError(422, "This action is unavailable on the saved sheet.");
  const next = applyStateChanges(rules.rulesPackage, character, changes);
  const validated = parseRulesCharacter(rules, next).character;
  return db
    .prepare(
      "UPDATE characters SET document=?,revision=revision+1 WHERE campaign_id=? AND id=? RETURNING revision",
    )
    .get(JSON.stringify(validated), campaignId, actor.id);
}

export function campaignCommandDefinitions(rules) {
  const definitions = new Map(descendingInitiative(rules) ? descendingInitiativeCommands : []);
  // A package casts spells on other characters either as sustained shared casts or as one roll.
  for (const presentation of rules.targetedPresentations ?? [])
    definitions.set(
      presentation.action,
      rules.campaign.targetedRolls
        ? targetedRollCommand(rules, presentation)
        : sharedCastCommand(rules, presentation),
    );
  if (rules.encounter) {
    for (const [id, action] of teamEncounterCommands) definitions.set(id, action);
  }
  if (rules.initiativeBenefits) {
    for (const [id, action] of initiativeBenefitCommands) definitions.set(id, action);
  }
  if (rules.delayedInitiative) definitions.set("team.delay-turn", delayedTurnCommand);
  for (const action of rules.campaign?.rolledActions ?? [])
    definitions.set(action.id, rolledActionCommand(rules, action));
  for (const action of rules.campaign?.sheet?.inputUpdates ?? []) {
    definitions.set("sheet." + action.id, {
      actor: "revision",
      inputs: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
      apply(context) {
        if (action.window === "outside-combat") requireOutsideCombat(context);
        return applySheetUpdate(context, action.id, action.propose);
      },
    });
  }
  for (const id of sheetUpdateIds(rules)) {
    definitions.set("sheet." + id, {
      actor: "revision",
      inputs: emptyInputs,
      apply(context) {
        const { partyTurnEnd, combatEnd } = rules.encounter?.resources ?? {};
        if (id === partyTurnEnd || id === combatEnd) {
          const state = loadEncounter(context.db, context.campaignId).teamEncounter;
          if (
            state?.phase === "turns" &&
            state.participants.some(({ id }) => id === context.actor.id)
          )
            throw new RequestError(
              409,
              `The encounter refreshes these points when ${id === combatEnd ? "combat" : "a turn"} ends.`,
            );
        }
        return applySheetUpdate(context, id);
      },
    });
  }
  return definitions;
}

// The transaction includes authorization, revision checks, the action and its receipt.
export function runCampaignCommand({ db, rules, definitions, campaignId, user, role }, body) {
  const parsed = commandSchema.safeParse(body);
  if (!parsed.success) throw new RequestError(400, "Invalid campaign command.");
  const command = parsed.data;
  const definition = definitions.get(command.actionId);
  if (!definition)
    throw new RequestError(409, "This action is unavailable in this campaign's rules.");
  const { targets, actor: reference, encounterRevision } = command;
  if (definition.gmOnly && role !== "gm")
    throw new RequestError(403, "Only the campaign GM can perform this action.");
  const input = definition.inputs.safeParse(command.inputs);
  const limit = definition.targets ?? { min: 0, max: 0 };
  if (
    !input.success ||
    targets.length < limit.min ||
    targets.length > limit.max ||
    Boolean(reference) !== Boolean(definition.actor) ||
    (definition.actor === "revision" && reference?.revision === undefined) ||
    (encounterRevision !== undefined) !== Boolean(definition.encounter)
  )
    throw new RequestError(400, "Check the campaign action's choices and revisions.");
  const normalized = { ...command, expectedViewer: undefined, inputs: input.data };
  const find = db.prepare(
    "SELECT id,owner_id,name,document,revision FROM characters WHERE campaign_id=? AND id=?",
  );
  const actor = reference && find.get(campaignId, reference.id);
  if (reference && !actor)
    throw new RequestError(404, "Acting character not found in this campaign.");
  if (actor && actor.owner_id !== user.id && role !== "gm")
    throw new RequestError(
      403,
      "Only the character owner or campaign GM can act for this character.",
    );

  const payload = JSON.stringify(normalized);
  const receipt = db
    .prepare(
      "SELECT payload,result FROM campaign_commands WHERE campaign_id=? AND actor_id=? AND request_id=?",
    )
    .get(campaignId, user.id, command.requestId);
  if (receipt) {
    if (receipt.payload !== payload)
      throw new RequestError(
        409,
        "This request ID was already used for a different campaign action.",
      );
    return JSON.parse(receipt.result);
  }

  const conflict = () =>
    new RequestError(409, "A participating sheet changed. Refresh the roster and try again.");
  if (reference?.revision !== undefined && reference.revision !== actor.revision) throw conflict();
  const targetRows = targets.map((target) => {
    const row = find.get(campaignId, target.id);
    if (!row) throw new RequestError(404, "A target does not belong to this campaign.");
    if (row.revision !== target.revision) throw conflict();
    return row;
  });
  const encounter = definition.encounter ? loadEncounter(db, campaignId) : undefined;
  if (encounter && encounter.revision !== encounterRevision)
    throw new RequestError(409, "The encounter changed. Review the latest tracker and try again.");
  const result = definition.apply({
    db,
    campaignId,
    rules,
    user,
    command,
    actor,
    targets,
    targetRows,
    encounter,
    inputs: input.data,
  });
  db.prepare("INSERT INTO campaign_commands VALUES (?,?,?,?,?)").run(
    campaignId,
    user.id,
    command.requestId,
    payload,
    JSON.stringify(result),
  );
  return result;
}
