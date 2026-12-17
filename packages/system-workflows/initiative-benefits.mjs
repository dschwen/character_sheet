import { z } from "zod";

const identifier = z.string().regex(/^[a-z][a-z0-9-]{0,79}$/);
const effect = z.discriminatedUnion("type", [
  z.object({ type: z.literal("bonus-die"), sides: z.number().int().min(2).max(100) }).strict(),
  z.object({ type: z.literal("advantage"), amount: z.number().int().min(1).max(10) }).strict(),
  z.object({ type: z.literal("incoming-advantage") }).strict(),
]);

export const initiativeBenefitsSchema = z
  .object({
    schemaVersion: z.literal(1),
    grants: z
      .array(
        z
          .object({
            id: identifier,
            label: z.string().min(1).max(100),
            trigger: z.enum(["success", "critical-success", "critical-failure"]),
            duration: z.enum(["encounter", "first-round"]),
            effect,
          })
          .strict(),
      )
      .max(12)
      .refine(
        (grants) => new Set(grants.map(({ id }) => id)).size === grants.length,
        "Initiative grant IDs must be unique.",
      ),
  })
  .strict();

export const initiativeBenefitUsesSchema = z
  .object({
    encounterId: z.uuid(),
    byParticipant: z.record(z.uuid(), z.array(identifier).max(12)),
  })
  .strict();

/** @typedef {z.infer<typeof initiativeBenefitsSchema>} InitiativeBenefits */
/** @typedef {InitiativeBenefits["grants"][number]} InitiativeGrant */
/** @typedef {z.infer<typeof initiativeBenefitUsesSchema>} InitiativeBenefitUses */
/** @typedef {import("./encounter.mjs").TeamEncounterState} TeamEncounterState */

/**
 * @param {InitiativeBenefits | undefined} definition
 * @param {TeamEncounterState | undefined} state
 * @param {InitiativeBenefitUses | undefined} uses
 * @param {string} participantId
 * @returns {InitiativeGrant[]}
 */
export function availableInitiativeGrants(definition, state, uses, participantId) {
  if (!definition || state?.phase !== "turns" || !state.id) return [];
  const result = state.participants.find(({ id }) => id === participantId)?.result;
  if (!result) return [];
  const spent = uses?.encounterId === state.id ? (uses.byParticipant[participantId] ?? []) : [];
  return definition.grants.filter(({ id, duration, trigger }) => {
    if (spent.includes(id) || (duration === "first-round" && state.round !== 1)) return false;
    switch (trigger) {
      case "success":
        return result.success;
      case "critical-success":
        return result.critical === "success";
      case "critical-failure":
        return result.critical === "failure";
    }
  });
}

/** @param {string} encounterId @param {InitiativeBenefitUses | undefined} uses
 * @param {string} participantId @param {readonly InitiativeGrant[]} grants
 * @returns {InitiativeBenefitUses}
 */
export function spendInitiativeGrants(encounterId, uses, participantId, grants) {
  const byParticipant = uses?.encounterId === encounterId ? uses.byParticipant : {};
  return {
    encounterId,
    byParticipant: {
      ...byParticipant,
      [participantId]: [
        ...new Set([...(byParticipant[participantId] ?? []), ...grants.map(({ id }) => id)]),
      ],
    },
  };
}

/**
 * @template {{request: {diceCount: number}, keep: string}} T
 * @param {T} proposal @param {readonly InitiativeGrant[]} grants
 */
export function withInitiativeGrants(proposal, grants) {
  // The rules have already combined the submitted modifier with the character's effects.
  const advantage = (proposal.request.diceCount - 1) * (proposal.keep === "lowest" ? -1 : 1);
  const { bonusDice, netAdvantage } = initiativeRollModifiers(grants, advantage);
  return {
    bonusDice,
    proposal: {
      ...proposal,
      request: { ...proposal.request, diceCount: 1 + Math.abs(netAdvantage) },
      keep: netAdvantage < 0 ? "lowest" : "highest",
    },
  };
}

/** @param {readonly InitiativeGrant[]} grants @param {number} advantage */
export function initiativeRollModifiers(grants, advantage) {
  const bonusDice = [];
  let netAdvantage = advantage;
  for (const { effect } of grants) {
    if (effect.type === "bonus-die") bonusDice.push(effect.sides);
    if (effect.type === "advantage") netAdvantage += effect.amount;
  }
  return { bonusDice, netAdvantage };
}
