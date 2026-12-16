import { randomInt, randomUUID } from "node:crypto";
import { z } from "zod";
import {
  proposeSheetTargetedAction,
  sheetTargetedActor,
  sheetTargetEligible,
} from "../../../packages/system-workflows/targeted-actions.mjs";
import { RequestError } from "./campaign-errors.mjs";
import { appendCampaignRoll } from "./campaign-rolls.mjs";
import { parseRulesCharacter, readCharacterRule } from "./campaign-rules.mjs";
import { resolveTiming, timingInput } from "./campaign-action-timing.mjs";

export function sheetTargetedCommand(rules, action) {
  const { presentation, target, effect } = action;
  const sheet = rules.sheetDefinition;
  const { timing } = presentation;
  const actorStatus = (character, prepaid) =>
    sheetTargetedActor(action, sheet, rules.sheetInputs(character), prepaid);
  const payments = timing?.options.map(({ prepaid }) => prepaid ?? []) ?? [[]];
  return {
    presentation,
    actor: "revision",
    targets: { min: 1, max: target.maximum },
    inputs: z
      .object({
        [presentation.resource.input]: z.literal(1),
        [presentation.confirmation.input]: z.literal(true),
        ...timingInput(timing),
      })
      .strict(),
    // Entity commands are placed on learned spell rows by the sheet.
    visible: (character) => presentation.placement === "entity" || actorStatus(character).eligible,
    options: (character) => {
      const usable = payments.some((prepaid) => {
        const { eligible, canPay } = actorStatus(character, prepaid);
        return eligible && canPay;
      });
      return usable ? [{ value: 1, maximumTargets: target.maximum }] : [];
    },
    eligibleTarget: (character) => sheetTargetEligible(action, sheet, rules.sheetInputs(character)),
    apply(context) {
      const { db, campaignId, user, actor, targetRows } = context;
      const prepaid = resolveTiming(context, timing);
      const character = parseRulesCharacter(rules, JSON.parse(actor.document)).character;
      const targets = targetRows.map(
        (row) => parseRulesCharacter(rules, JSON.parse(row.document)).character,
      );
      const proposal = proposeSheetTargetedAction(
        action,
        sheet,
        rules.sheetInputs(character),
        targets.map(rules.sheetInputs),
        (sides) => randomInt(1, sides + 1),
        prepaid,
      );
      if (!proposal)
        throw new RequestError(
          422,
          "The actor or targets no longer meet the action’s requirements.",
        );

      const updated = new Map([
        [character.id, { ...character, state: { ...character.state, ...proposal.cost } }],
      ]);
      targets.forEach((target, index) => {
        const current = updated.get(target.id) ?? target;
        updated.set(target.id, {
          ...current,
          state: {
            ...current.state,
            [effect.resource]: current.state[effect.resource] + proposal.healing[index],
          },
        });
      });
      const write = db.prepare(
        "UPDATE characters SET document=?,revision=revision+1 WHERE campaign_id=? AND id=?",
      );
      for (const document of updated.values()) {
        const { character: valid } = parseRulesCharacter(rules, document);
        write.run(JSON.stringify(valid), campaignId, valid.id);
      }

      const { result, check } = proposal;
      const healed = proposal.healing.reduce((sum, amount) => sum + amount, 0);
      const detail =
        `d${check.request.diceSize}: ${result.kept} · DC ${effect.difficulty}` +
        (result.critical ? ` · Critical ${result.critical}` : "") +
        ` · ${healed} HP restored`;
      const expression = `${result.kept} ${check.modifier < 0 ? "−" : "+"} ${Math.abs(check.modifier)} = ${result.total}`;
      // The command receipt handles retries. A separate roll ID keeps it independent of quick-roll IDs.
      appendCampaignRoll(db, campaignId, user, randomUUID(), actor.name, {
        label: `${presentation.title} · ${check.request.label}`,
        expression,
        detail,
        total: result.total,
      });
      return { healed, total: result.total, detail, expression };
    },
  };
}

/**
 * A spell of a package on the shared engine that one roll resolves for its targets, such as a
 * healing spell. The package's `campaign.targetedRolls` names the rules: `choices` for the caster,
 * `target` for each target, `propose` for the roll and costs, and `resolve` for the outcome.
 */
export function targetedRollCommand(rules, presentation) {
  const names = rules.campaign.targetedRolls;
  const { timing, resource, confirmation } = presentation;
  const payments = timing?.options.map(({ prepaid }) => prepaid ?? []) ?? [[]];
  const read = (name, args, character) => readCharacterRule(rules, name, args, character);
  const choices = (character) => read(names.choices, [presentation.action, payments], character);
  const target = (character) => read(names.target, [presentation.action], character);
  return {
    presentation,
    actor: "revision",
    // The rules set the largest number of targets.
    targets: { min: 1, max: 60 },
    inputs: z
      .object({
        [resource.input]: z.literal(1),
        [confirmation.input]: z.literal(true),
        ...timingInput(timing),
      })
      .strict(),
    // Entity commands are placed on learned spell rows by the sheet.
    visible: (character) => presentation.placement === "entity" || choices(character).length > 0,
    options: choices,
    eligibleTarget: (character) => target(character).eligible,
    apply(context) {
      const { db, campaignId, user, actor, targetRows } = context;
      const prepaid = resolveTiming(context, timing);
      const character = parseRulesCharacter(rules, JSON.parse(actor.document)).character;
      const targets = targetRows.map(
        (row) => parseRulesCharacter(rules, JSON.parse(row.document)).character,
      );
      const request = { action: presentation.action, prepaid, targets: targets.map(target) };
      const proposal = read(names.propose, [request], character);
      if (!proposal?.available)
        throw new RequestError(
          422,
          "The actor or targets no longer meet the action’s requirements.",
        );
      const { diceCount, diceSize } = proposal.dice;
      const dice = Array.from({ length: diceCount }, () => randomInt(1, diceSize + 1));
      const outcome = read(names.resolve, [proposal, dice, []], character);

      const updated = new Map([
        [character.id, { ...character, state: { ...character.state, ...proposal.changes } }],
      ]);
      targets.forEach((target, index) => {
        const current = updated.get(target.id) ?? target;
        updated.set(target.id, {
          ...current,
          state: { ...current.state, ...outcome.targets[index] },
        });
      });
      const write = db.prepare(
        "UPDATE characters SET document=?,revision=revision+1 WHERE campaign_id=? AND id=?",
      );
      for (const document of updated.values()) {
        const { character: valid } = parseRulesCharacter(rules, document);
        write.run(JSON.stringify(valid), campaignId, valid.id);
      }
      const { label, total, expression, detail } = outcome;
      // The command receipt handles retries. A separate roll ID keeps it independent of quick-roll IDs.
      appendCampaignRoll(db, campaignId, user, randomUUID(), actor.name, {
        label,
        expression,
        detail,
        total,
        dice: [{ size: diceSize, values: dice }],
      });
      return { ...outcome.values, detail, expression };
    },
  };
}
