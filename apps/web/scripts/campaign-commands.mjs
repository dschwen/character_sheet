import { randomUUID } from "node:crypto";
import { z } from "zod";
import { evaluateSheet, proposeSheetAction } from "../../../packages/system-workflows/sheet.mjs";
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
import { parseRulesCharacter } from "./campaign-rules.mjs";
import {
  syncCastTimer,
  syncCharacterTimers,
  updateStatusTimers,
} from "./campaign-status-timers.mjs";
import { delayedTurnCommand, teamEncounterCommands } from "./campaign-team-encounter.mjs";
import { initiativeBenefitCommands } from "./campaign-initiative-benefits.mjs";
import { sheetTargetedCommand } from "./campaign-targeted-actions.mjs";
import { attackCommand } from "./campaign-attacks.mjs";
import { sharedCastChoices } from "@dnd/rules-core";

const id = z.string().uuid();
const sheetRevision = z.number().int().positive().safe();
const encounterRevision = z.number().int().nonnegative().safe();
const target = z.object({ id, revision: sheetRevision }).strict();
const commandSchema = z
  .object({
    actionId: z.string().min(1).max(100),
    requestId: id,
    expectedViewer: z.string().optional(),
    actor: z.object({ id, revision: sheetRevision.optional() }).strict().optional(),
    targets: z.array(target).max(60).default([]),
    encounterRevision: encounterRevision.optional(),
    inputs: z.record(z.unknown()).default({}),
  })
  .strict()
  .refine(
    ({ targets }) => new Set(targets.map(({ id }) => id)).size === targets.length,
    "Choose distinct target characters.",
  );

const initiativeInputs = rollInputsSchema.extend({ total: initiativeScore });
const encounterInputs = z.object({ operation: encounterOperationSchema }).strict();

const legacyInitiative = z
  .object({
    requestId: id,
    characterId: id,
    kind: z.literal("initiative"),
    ...initiativeInputs.shape,
  })
  .strict();
const legacyEncounter = z.object({
  expectedRevision: encounterRevision,
  operation: encounterOperationSchema,
});

export function adaptInitiativeCommand(body) {
  const parsed = legacyInitiative.safeParse(body);
  if (!parsed.success)
    throw new RequestError(400, "Initiative requires a campaign character and a valid score.");
  const { requestId, characterId, label, expression, detail, total } = parsed.data;
  return {
    actionId: "record-initiative",
    requestId,
    actor: { id: characterId },
    inputs: { label, expression, detail, total },
  };
}

export function adaptEncounterCommand(body) {
  const parsed = legacyEncounter.safeParse(body);
  if (!parsed.success) throw new RequestError(400, "Invalid encounter command.");
  return {
    actionId: "update-encounter",
    requestId: randomUUID(),
    encounterRevision: parsed.data.expectedRevision,
    inputs: { operation: parsed.data.operation },
  };
}

/** Casts a spell of the package on campaign characters. */
function sharedCastCommand({ rulesPackage }, presentation) {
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
    options: (character) => sharedCastChoices({ character, packages: [rulesPackage] }, spellId),
    apply({ db, campaignId, actor, targets, inputs }) {
      const spell = { spellId, slotLevel: inputs[resource.input] };
      const cast = applySharedCast(db, rulesPackage, campaignId, actor, targets, spell);
      syncCastTimer(db, rulesPackage, campaignId, cast.castId);
      syncCharacterTimers(db, rulesPackage, campaignId, cast.caster);
      return { castId: cast.castId };
    },
  };
}

const dndCommands = new Map([
  [
    "record-initiative",
    {
      actor: "character",
      inputs: initiativeInputs,
      legacyPayload: ({ requestId, actor, inputs }) =>
        actor.revision === undefined
          ? {
              requestId,
              characterId: actor.id,
              kind: "initiative",
              ...inputs,
            }
          : undefined,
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
            (round, initial) =>
              updateStatusTimers(db, rules.rulesPackage, campaignId, round, initial),
          ),
        };
      },
    },
  ],
]);

const emptyInputs = z.object({}).strict();

function applySheetUpdate({ db, rules, campaignId, actor }, definition) {
  const { character } = parseRulesCharacter(rules, JSON.parse(actor.document));
  const view = evaluateSheet(rules.sheetDefinition, rules.sheetInputs(character));
  const proposal = proposeSheetAction(view, definition);
  if (proposal?.type !== "update")
    throw new RequestError(422, "This action is unavailable on the saved sheet.");
  const next = { ...character, state: { ...character.state, ...proposal.changes } };
  const validated = parseRulesCharacter(rules, next).character;
  return db
    .prepare(
      "UPDATE characters SET document=?,revision=revision+1 WHERE campaign_id=? AND id=? RETURNING revision",
    )
    .get(JSON.stringify(validated), campaignId, actor.id);
}

export function campaignCommandDefinitions(rules) {
  const definitions = new Map(rules.legacyCombat ? dndCommands : []);
  for (const presentation of rules.targetedPresentations ?? [])
    definitions.set(presentation.action, sharedCastCommand(rules, presentation));
  for (const action of rules.sheetTargetedActions ?? []) {
    if (definitions.has(action.presentation.action))
      throw new Error(`Duplicate campaign command ${action.presentation.action}.`);
    definitions.set(action.presentation.action, sheetTargetedCommand(rules, action));
  }
  if (rules.encounter) {
    for (const [id, action] of teamEncounterCommands) definitions.set(id, action);
  }
  if (rules.initiativeBenefits) {
    for (const [id, action] of initiativeBenefitCommands) definitions.set(id, action);
  }
  if (rules.delayedInitiative) definitions.set("team.delay-turn", delayedTurnCommand);
  if (rules.attack) definitions.set(rules.attack.id, attackCommand(rules.attack));
  for (const [id, definition] of Object.entries(rules.sheetDefinition?.actions ?? {})) {
    if (definition.type === "update") {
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
          return applySheetUpdate(context, definition);
        },
      });
    }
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
    const legacy = definition.legacyPayload && JSON.stringify(definition.legacyPayload(normalized));
    if (receipt.payload !== payload && receipt.payload !== legacy)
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
