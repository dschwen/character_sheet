import { z } from "zod";
import type { Effects, OpenSheet } from "../../../../packages/system-workflows/sheet-program.mjs";
import { actionSchema, bindField, fieldSchema, type BoundAction } from "./guided-form-model";
import type { SheetButton, SheetCard, SheetContent } from "./sheet-content";
import type { SheetCheck } from "./sheet-checks";
import { iconNames } from "./icons";

const text = z.string();
const option = z
  .object({
    id: text,
    label: text,
    detail: text.optional(),
    disabled: z.boolean().optional(),
    action: actionSchema,
  })
  .strict();
const buttonSchema = option
  .extend({
    title: text.optional(),
    /** Names the button for assistive technology when its label is short, such as "Enable". */
    name: text.optional(),
    pressed: z.boolean().optional(),
    importance: z.enum(["primary", "secondary", "danger"]).optional(),
    /** Shows only this icon; the label names the button for assistive technology and tooltips. */
    icon: z.enum(iconNames).optional(),
    menu: z
      .object({ label: text, disabled: z.boolean().optional(), options: option.array() })
      .strict()
      .optional(),
  })
  .strict();
const cardShape = {
  id: text,
  title: text,
  detail: text.optional(),
  groupLabel: text.optional(),
  reveal: text.optional(),
  status: text.optional(),
  /** Highlights the card, such as a status that is turned on. */
  active: z.boolean().optional(),
  lines: text.array().optional(),
  fields: fieldSchema.array().optional(),
  primaryAction: buttonSchema.optional(),
  commands: buttonSchema.array().optional(),
  tags: text.array().optional(),
};
const groupSchema = z.object(cardShape).strict();
const checkSchema = z
  .object({
    id: text,
    label: text,
    modifier: z.number().optional(),
    detail: text.optional(),
    marker: text.optional(),
    action: actionSchema,
    inspect: actionSchema.optional(),
  })
  .strict();

/** What a package's templates can put in a panel. */
const contentSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("commands"),
      fields: fieldSchema.array().optional(),
      commands: buttonSchema.array(),
      help: text.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("cards"),
      cards: z
        .object({ ...cardShape, groups: groupSchema.array().optional() })
        .strict()
        .array(),
      layout: z.enum(["compact", "columns", "action-rows"]).optional(),
      empty: text.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("checks"),
      panel: z
        .object({
          id: text,
          title: text,
          eyebrow: text.optional(),
          layout: z.enum(["cards", "rows"]),
          entries: checkSchema.array(),
          responsive: z.boolean().optional(),
          help: text.array().optional(),
          controls: option.extend({ pressed: z.boolean().optional() }).array().optional(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      type: z.literal("facts"),
      layout: z.literal("vitals").optional(),
      values: z
        .object({
          label: text,
          value: text,
          presentationClass: text.optional(),
          action: actionSchema.optional(),
        })
        .strict()
        .array(),
      /** Rolls shown beside the character's name, apart from the values. */
      rolls: z
        .object({ id: text, label: text, value: text, title: text, action: actionSchema })
        .strict()
        .array()
        .optional(),
    })
    .strict(),
  z.object({ type: z.literal("paragraphs"), lines: text.array() }).strict(),
]);

interface Binding {
  sheet: OpenSheet;
  effects: Effects;
  /** Keeps what the player entered in a field that has no command of its own. */
  change: (id: string, value: unknown) => void;
  report: (message: string) => void;
}

export function sheetBinder({ sheet, effects, change, report }: Binding) {
  const run = ([command, ...args]: BoundAction, input: Record<string, unknown> = {}) =>
    sheet.run(command, args, input, effects);
  const start = (action: BoundAction, input?: Record<string, unknown>) => {
    run(action, input).catch((cause: unknown) => {
      report(cause instanceof Error ? cause.message : "Could not complete that change.");
    });
  };

  const field = (data: z.infer<typeof fieldSchema>) =>
    bindField(data, (action, input, id) => {
      if (action) start(action, { ...input });
      else change(id, input.value);
    });
  function button({ action, menu, ...data }: z.infer<typeof buttonSchema>): SheetButton {
    return {
      ...data,
      run: () => run(action),
      ...(menu && {
        menu: {
          ...menu,
          options: menu.options.map(({ action, ...entry }) => ({
            ...entry,
            run: () => run(action),
          })),
        },
      }),
    };
  }
  const card = ({
    fields,
    primaryAction,
    commands,
    ...data
  }: z.infer<typeof groupSchema>): SheetCard => ({
    ...data,
    ...(fields && { fields: fields.map(field) }),
    ...(primaryAction && { primaryAction: button(primaryAction) }),
    ...(commands && { commands: commands.map(button) }),
  });
  const check = ({ action, inspect, ...data }: z.infer<typeof checkSchema>): SheetCheck => ({
    ...data,
    roll: () => {
      start(action);
    },
    ...(inspect && {
      inspect: () => {
        start(inspect);
      },
    }),
  });

  return {
    buttons: (source: unknown) => buttonSchema.array().parse(source).map(button),
    /** Checks a panel's data and connects its controls to the package's commands. */
    content: (source: unknown): SheetContent => {
      const block = contentSchema.parse(source);
      switch (block.type) {
        case "commands":
          return {
            ...block,
            fields: block.fields?.map(field),
            commands: block.commands.map(button),
          };
        case "cards":
          return {
            ...block,
            cards: block.cards.map(({ groups, ...data }) => ({
              ...card(data),
              ...(groups && { groups: groups.map(card) }),
            })),
          };
        case "checks":
          return {
            type: "checks",
            panel: {
              ...block.panel,
              entries: block.panel.entries.map(check),
              controls: block.panel.controls?.map(({ action, ...control }) => ({
                ...control,
                activate: () => {
                  start(action);
                },
              })),
            },
          };
        case "facts": {
          const { rolls, ...facts } = block;
          return {
            ...facts,
            ...(rolls && {
              rolls: rolls.map(({ action, ...entry }) => ({
                ...entry,
                roll: () => {
                  start(action);
                },
              })),
            }),
            values: block.values.map(({ action, ...value }) => ({
              ...value,
              ...(action && {
                inspect: () => {
                  start(action);
                },
              }),
            })),
          };
        }
        case "paragraphs":
          return block;
      }
    },
  };
}
