import { z } from "zod";
import { confirmCampaignRequest } from "./campaign-api";
import { rolledDice, rollDetail, rollExpression, type DiceRollResult } from "./dice-roll";
import type { DiceExpressionResult } from "./dice-expression";
import { submitCampaignCommand } from "./campaign-command";

const colorSchema = z.string().regex(/^#[0-9a-f]{6}$/i);
export const diceStyleSchema = z.object({
  color: colorSchema,
  lowFace: z.string(),
  highFace: z.string(),
});

export const rollFeedSchema = z.object({
  revision: z.number().int().nonnegative(),
  rolls: z.array(
    z.object({
      sequence: z.number().int().positive(),
      actor: z.string(),
      character: z.string().nullable(),
      color: colorSchema,
      lowFace: z.string(),
      highFace: z.string(),
      secret: z.boolean(),
      mine: z.boolean(),
      dice: z.array(z.object({ size: z.number(), values: z.array(z.number()) })).optional(),
      label: z.string(),
      expression: z.string(),
      detail: z.string(),
      total: z.number(),
      createdAt: z.iso.datetime(),
    }),
  ),
  gmRollsPublic: z.boolean().optional(),
});

const rollReceiptSchema = z.object({
  initiative: z.object({ recorded: z.boolean(), score: z.number() }).optional(),
});

export async function publishCampaignRoll(
  path: string,
  result: DiceRollResult | DiceExpressionResult,
  characterId?: string,
  initiative = false,
) {
  const inputs = {
    label: result.label,
    expression: "kind" in result ? rollExpression(result) : result.expression,
    detail: "kind" in result ? rollDetail(result) : result.detail,
    total: result.total,
    dice: "kind" in result ? rolledDice(result) : result.dice,
  };
  const requestId = window.crypto.randomUUID();
  if (initiative && characterId) {
    return rollReceiptSchema.parse(
      await submitCampaignCommand(path.replace(/\/rolls$/, ""), {
        actionId: "record-initiative",
        requestId,
        actor: { id: characterId },
        inputs,
      }),
    );
  }
  return rollReceiptSchema.parse(
    await confirmCampaignRequest(path, { requestId, characterId, ...inputs }),
  );
}

export function sheetCampaignPath(sheetPath: string | undefined) {
  return sheetPath?.match(/^(\/api\/campaigns\/[^/]+)\/characters\//)?.[1];
}
