import { randomInt, randomUUID } from "node:crypto";
import {
  dc20WeaponInputs,
  proposeDc20WeaponAttack,
  resolveDc20WeaponAttack,
} from "../src/lib/dc20-equipment.mjs";
import { parseRulesCharacter } from "./campaign-rules.mjs";
import { RequestError } from "./campaign-errors.mjs";
import { appendCampaignRoll } from "./campaign-rolls.mjs";
import { loadEncounter } from "./campaign-encounters.mjs";

export const weaponAttackCommand = {
  actor: "revision",
  inputs: dc20WeaponInputs,
  apply({ db, rules, campaignId, actor, user, inputs }) {
    const encounter = loadEncounter(db, campaignId).teamEncounter;
    if (encounter?.phase === "turns" && encounter.participants.some(({ id }) => id === actor.id)) {
      const slot = encounter.slots[encounter.turn];
      if (slot?.side !== "party" || !slot.party.includes(actor.id))
        throw new RequestError(409, "Wait for this character’s turn to attack.");
    }
    const { character } = parseRulesCharacter(rules, JSON.parse(actor.document));
    const proposal = proposeDc20WeaponAttack(character, inputs);
    if (!proposal)
      throw new RequestError(422, "The weapon must be held and the character needs 1 AP.");
    const { diceCount, diceSize } = proposal.request.request;
    const roll = resolveDc20WeaponAttack(
      proposal,
      Array.from({ length: diceCount }, () => randomInt(1, diceSize + 1)),
    );
    const next = { ...character, state: { ...character.state, ...proposal.changes } };
    const document = parseRulesCharacter(rules, next).character;
    const { revision } = db
      .prepare(
        "UPDATE characters SET document=?,revision=revision+1 WHERE campaign_id=? AND id=? RETURNING revision",
      )
      .get(JSON.stringify(document), campaignId, actor.id);
    appendCampaignRoll(db, campaignId, user, randomUUID(), actor.name, roll);
    return { revision, roll };
  },
};
