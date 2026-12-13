import { z } from "zod";
import type { ActionInput } from "../../../../packages/system-workflows/guided-form.mjs";
import type { CreationFormModel, FormField } from "./creation-form";

const text = z.string();
const option = z
  .object({ id: text, label: text, detail: text.optional(), unavailable: text.optional() })
  .strict();
const field = { id: text, label: text, help: text.array().optional() };
const action = z.tuple([text]).rest(z.unknown());

type Act = (action: string, input: ActionInput) => void;
type Data =
  | z.infer<typeof inputSchema>
  | { type: "summary"; id: string; label: string; entries: { label: string; value: string }[] }
  | (z.infer<typeof groupSchema> & { fields: Data[] });

const inputSchema = z.discriminatedUnion("type", [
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
const fieldSchema: z.ZodType<Data, z.ZodTypeDef, unknown> = z.lazy(() =>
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

function bind(source: Data, act: Act): FormField {
  if (source.type === "group")
    return { ...source, fields: source.fields.map((child) => bind(child, act)) };
  if (source.type === "summary") return source;
  const { action, ...field } = source;
  const [name, ...args] = action;
  if (field.type === "choices")
    return {
      ...field,
      change: (value, clicked) => {
        act(name, { value, clicked, args });
      },
    };
  const change = (value: unknown) => {
    act(name, { value, args });
  };
  return { ...field, change };
}

/** Checks a form that package data describes and connects its fields to their actions. */
export function guidedFormModel(data: unknown, act: Act): CreationFormModel {
  const { steps, ...model } = modelSchema.parse(data);
  return {
    ...model,
    steps: steps.map((step) => ({ ...step, fields: step.fields.map((child) => bind(child, act)) })),
  };
}
