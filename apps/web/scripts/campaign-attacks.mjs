import { randomInt, randomUUID } from "node:crypto";
import { z } from "zod";
import { proposeAttack, resolveAttack } from "../../../packages/system-workflows/attacks.mjs";
import { withInitiativeGrants } from "../../../packages/system-workflows/initiative-benefits.mjs";
import { requireActiveTurn, resolveTiming, timingInput } from "./campaign-action-timing.mjs";
import { RequestError } from "./campaign-errors.mjs";
import { claimRollGrants, rollBonusDice, spendGrants } from "./campaign-initiative-benefits.mjs";
import { appendCampaignRoll } from "./campaign-rolls.mjs";
import { parseRulesCharacter, readCharacterRule } from "./campaign-rules.mjs";

/** @param {import("../../../packages/system-workflows/attacks.mjs").Attack & { inputs: unknown }} attack */
export function attackCommand(attack) {
  const { timing } = attack;
  return {
    actor: "revision",
    inputs: attack.inputs,
    apply(context) {
      const { db, rules, campaignId, actor, user, inputs } = context;
      // Packages without timing choices only allow attacks on the character's own turn.
      if (!timing) requireActiveTurn(context, "Wait for this character’s turn to attack.");
      const prepaid = resolveTiming(context, timing);
      const claim = inputs.benefits && claimRollGrants({ ...context, inputs: inputs.benefits });
      const { character } = parseRulesCharacter(rules, JSON.parse(actor.document));
      const proposal = proposeAttack(
        attack,
        rules.sheetDefinition,
        rules.sheetInputs(character),
        inputs,
        prepaid,
      );
      if (!proposal) throw new RequestError(422, attack.unavailable);
      const boosted = withInitiativeGrants(proposal.request, claim?.grants ?? [], inputs.advantage);
      const { diceCount, diceSize } = boosted.proposal.request;
      const dice = Array.from({ length: diceCount }, () => randomInt(1, diceSize + 1));
      const bonus = rollBonusDice(boosted.bonusDice);
      const roll = resolveAttack({ ...proposal, request: boosted.proposal }, dice, bonus);
      const next = { ...character, state: { ...character.state, ...proposal.changes } };
      const document = parseRulesCharacter(rules, next).character;
      const { revision } = db
        .prepare(
          "UPDATE characters SET document=?,revision=revision+1 WHERE campaign_id=? AND id=? RETURNING revision",
        )
        .get(JSON.stringify(document), campaignId, actor.id);
      appendCampaignRoll(db, campaignId, user, randomUUID(), actor.name, {
        ...roll,
        dice: [
          { size: diceSize, values: dice },
          ...bonus.map(({ sides, value }) => ({ size: sides, values: [value] })),
        ],
      });
      if (claim) spendGrants(context, claim.encounter, claim.grants);
      return { revision, roll };
    },
  };
}

const benefitsInput = z
  .object({
    encounterId: z.uuid(),
    grants: z
      .array(z.string().min(1).max(80))
      .min(1)
      .max(12)
      .refine((grants) => new Set(grants).size === grants.length, "Choose distinct grants."),
  })
  .strict();

/**
 * An action of a package on the shared engine that rolls dice for the acting character, such as a
 * weapon attack. The package's `propose` rule works out the roll and the state changes from the
 * inputs; its `resolve` rule turns the dice into the result.
 */
export function rolledActionCommand(rules, { propose, resolve, benefits, unavailable }) {
  const { timing } = rules;
  return {
    actor: "revision",
    inputs: z
      .object({
        ...timingInput(timing),
        ...(benefits && { benefits: benefitsInput.optional() }),
      })
      .catchall(z.unknown()),
    apply(context) {
      const { db, campaignId, actor, user, inputs } = context;
      if (!timing) requireActiveTurn(context, "Wait for this character’s turn.");
      resolveTiming(context, timing);
      const claim = inputs.benefits && claimRollGrants({ ...context, inputs: inputs.benefits });
      const { character } = parseRulesCharacter(rules, JSON.parse(actor.document));
      const proposal = readCharacterRule(rules, propose, [inputs], character);
      if (!proposal?.available) throw new RequestError(422, unavailable);
      const advantage = Number.isInteger(inputs.advantage) ? inputs.advantage : 0;
      const boosted = withInitiativeGrants(
        { request: proposal.dice, keep: proposal.keep },
        claim?.grants ?? [],
        advantage,
      );
      const { diceCount, diceSize } = boosted.proposal.request;
      const dice = Array.from({ length: diceCount }, () => randomInt(1, diceSize + 1));
      const bonus = rollBonusDice(boosted.bonusDice);
      const roll = readCharacterRule(
        rules,
        resolve,
        [{ ...proposal, keep: boosted.proposal.keep, dice: boosted.proposal.request }, dice, bonus],
        character,
      );
      const next = { ...character, state: { ...character.state, ...proposal.changes } };
      const document = parseRulesCharacter(rules, next).character;
      const { revision } = db
        .prepare(
          "UPDATE characters SET document=?,revision=revision+1 WHERE campaign_id=? AND id=? RETURNING revision",
        )
        .get(JSON.stringify(document), campaignId, actor.id);
      appendCampaignRoll(db, campaignId, user, randomUUID(), actor.name, {
        ...roll,
        dice: [
          { size: diceSize, values: dice },
          ...bonus.map(({ sides, value }) => ({ size: sides, values: [value] })),
        ],
      });
      if (claim) spendGrants(context, claim.encounter, claim.grants);
      return { revision, roll };
    },
  };
}
