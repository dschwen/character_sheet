import { z } from "zod";
import type { ActionInput } from "../../../../packages/system-workflows/guided-form.mjs";
import type { CreationFormModel, FormField } from "./creation-form";

const text = z.string();
const option = z
  .object({ id: text, label: text, detail: text.optional(), unavailable: text.optional() })
  .strict();
const field = { id: text, label: text, help: text.array().optional() };
export const actionSchema = z.tuple([text]).rest(z.unknown());
export type BoundAction = z.infer<typeof actionSchema>;
const action = actionSchema.optional();

/** Runs the action of a field. A field without one only reports its ID. */
type Act = (action: BoundAction | undefined, input: ActionInput, id: string) => void;
export type FieldData =
  | z.infer<typeof inputSchema>
  | { type: "summary"; id: string; label: string; entries: { label: string; value: string }[] }
  | (z.infer<typeof groupSchema> & { fields: FieldData[] });

const inputSchema = z.discriminatedUnion("type", [
  z
    .object({
      ...field,
      type: z.literal("checkbox"),
      checked: z.boolean(),
      disabled: z.boolean().optional(),
      action,
    })
    .strict(),
  z
    .object({
      ...field,
      type: z.literal("text"),
      value: text,
      multiline: z.boolean().optional(),
      maxLength: z.number().optional(),
      required: z.boolean().optional(),
      action,
    })
    .strict(),
  z
    .object({
      ...field,
      type: z.literal("integer"),
      // An emptied number input holds NaN while the player types.
      value: z.union([z.number(), z.nan()]),
      readOnly: z.boolean().optional(),
      min: z.number(),
      max: z.number(),
      appearance: z.literal("card").optional(),
      action,
    })
    .strict(),
  z
    .object({
      ...field,
      type: z.literal("select"),
      value: text,
      options: option.array(),
      disabled: z.boolean().optional(),
      appearance: z.literal("card").optional(),
      action,
    })
    .strict(),
  z
    .object({
      ...field,
      type: z.literal("choices"),
      selected: text.array(),
      options: option.array(),
      max: z.number().optional(),
      single: z.boolean().optional(),
      replaceAtLimit: z.boolean().optional(),
      layout: z.enum(["cards", "buttons", "checks", "rows"]).optional(),
      badge: text.optional(),
      showLabel: z.boolean().optional(),
      searchable: z.boolean().optional(),
      className: text.optional(),
      action,
    })
    .strict(),
]);
const groupSchema = z
  .object({
    ...field,
    type: z.literal("group"),
    layout: z.enum(["stack", "grid"]).optional(),
    appearance: z.enum(["fieldset", "collapsible", "plain"]).optional(),
    className: text.optional(),
  })
  .strict();
export const fieldSchema: z.ZodType<FieldData> = z.lazy(() =>
  z.union([
    inputSchema,
    z
      .object({
        id: text,
        label: text,
        type: z.literal("summary"),
        entries: z.object({ label: text, value: text }).strict().array(),
      })
      .strict(),
    groupSchema.extend({ fields: fieldSchema.array() }).strict(),
  ]),
);
const modelSchema = z
  .object({
    title: text,
    subtitle: text.optional(),
    closeLabel: text.optional(),
    submitLabel: text.optional(),
    continueLabel: text.optional(),
    submitDisabled: z.boolean().optional(),
    issuesLabel: text.optional(),
    issues: text.array(),
    steps: z.object({ id: text, label: text, fields: fieldSchema.array() }).strict().array(),
  })
  .strict();

export function bindField(source: FieldData, act: Act): FormField {
  if (source.type === "group")
    return { ...source, fields: source.fields.map((child) => bindField(child, act)) };
  if (source.type === "summary") return source;
  const { action, ...field } = source;
  if (field.type === "choices")
    return {
      ...field,
      change: (value, clicked) => {
        act(action, { value, clicked }, field.id);
      },
    };
  const change = (value: unknown) => {
    act(action, { value }, field.id);
  };
  return { ...field, change };
}

/** Checks a form that package data describes and connects its fields to their actions. */
export function guidedFormModel(
  data: unknown,
  act: (action: string, input: ActionInput) => void,
): CreationFormModel {
  const { steps, ...model } = modelSchema.parse(data);
  const run: Act = (action, input) => {
    if (action) act(action[0], { ...input, args: action.slice(1) });
  };
  return {
    ...model,
    steps: steps.map((step) => ({
      ...step,
      fields: step.fields.map((child) => bindField(child, run)),
    })),
  };
}
