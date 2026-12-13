import { randomInt, randomUUID } from "node:crypto";
import { z } from "zod";
import {
  proposeSheetTargetedAction,
  sheetTargetedActor,
  sheetTargetEligible,
} from "../../../packages/system-workflows/targeted-actions.mjs";
import { RequestError } from "./campaign-errors.mjs";
import { appendCampaignRoll } from "./campaign-rolls.mjs";
import { parseRulesCharacter } from "./campaign-rules.mjs";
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
