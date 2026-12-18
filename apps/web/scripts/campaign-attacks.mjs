import { applyStateChanges } from "../src/lib/system-packages.mjs";
import { randomInt, randomUUID } from "node:crypto";
import { z } from "zod";
import { withInitiativeGrants } from "../../../packages/system-workflows/initiative-benefits.mjs";
import {
  requireActiveTurn,
  requireOutsideCombat,
  resolveTiming,
  timingInput,
} from "./campaign-action-timing.mjs";
import { RequestError } from "./campaign-errors.mjs";
import { claimRollGrants, rollBonusDice, spendGrants } from "./campaign-initiative-benefits.mjs";
import { appendCampaignRoll } from "./campaign-rolls.mjs";
import { parseRulesCharacter, readCharacterRule } from "./campaign-rules.mjs";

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
export function rolledActionCommand(rules, { propose, resolve, benefits, unavailable, window }) {
  const timing = window ? undefined : rules.timing;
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
      if (window === "outside-combat") requireOutsideCombat(context);
      else if (!timing) requireActiveTurn(context, "Wait for this character’s turn.");
      else resolveTiming(context, timing);
      const claim =
        benefits && inputs.benefits && claimRollGrants({ ...context, inputs: inputs.benefits });
      const { character } = parseRulesCharacter(rules, JSON.parse(actor.document));
      const proposal = readCharacterRule(rules, propose, [inputs], character);
      if (!proposal?.available) throw new RequestError(422, unavailable);
      const boosted = withInitiativeGrants(
        { request: proposal.dice, keep: proposal.keep },
        claim?.grants ?? [],
      );
      const { diceCount, diceSize } = boosted.proposal.request;
      const dice = Array.from({ length: diceCount }, () => randomInt(1, diceSize + 1));
      const bonus = rollBonusDice(boosted.bonusDice);
      const { changes, ...roll } = readCharacterRule(
        rules,
        resolve,
        [{ ...proposal, keep: boosted.proposal.keep, dice: boosted.proposal.request }, dice, bonus],
        character,
      );
      const next = applyStateChanges(rules.rulesPackage, character, changes ?? proposal.changes);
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
