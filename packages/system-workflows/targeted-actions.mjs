import { z } from "zod";

const label = z.string().min(1);
const resourceId = z.string().regex(/^[a-z][\w-]*$/);

/** When an action happens. `activeTurn` requires the actor's turn. `prepaid` costs were already spent. */
export const actionTimingSchema = z
  .object({
    input: resourceId,
    label,
    options: z
      .object({
        id: label,
        label,
        activeTurn: z.boolean().optional(),
        prepaid: resourceId.array().optional(),
      })
      .strict()
      .array()
      .min(1),
  })
  .strict();

/** @typedef {z.infer<typeof actionTimingSchema>} ActionTiming */

/** How the sheet presents an action cast on other campaign characters. */
export const targetedActionPresentation = z
  .object({
    entity: label,
    action: label,
    title: label,
    submit: label,
    retry: label,
    close: label,
    placement: z.enum(["entity", "panel"]),
    resource: z.object({ input: resourceId, label, option: label }).strict(),
    confirmation: z.object({ input: resourceId, label }).strict(),
    timing: actionTimingSchema.optional(),
    info: label,
    unavailable: label,
    waitForSync: label,
    success: label,
  })
  .strict()
  .refine(
    ({ resource, confirmation, timing }) =>
      resource.input !== confirmation.input &&
      timing?.input !== resource.input &&
      timing?.input !== confirmation.input,
  );
