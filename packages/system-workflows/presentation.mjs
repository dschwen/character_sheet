import { z } from "zod";
import { conditionSchema, key, path } from "./expression.mjs";

const label = z.string().min(1);
const note = z.object({ text: label, when: conditionSchema.optional() }).strict();
const rollBlock = z
  .object({
    type: z.enum(["roll-cards", "roll-rows"]),
    entries: z
      .object({ id: key, label: label.optional(), detail: label.optional() })
      .strict()
      .array(),
    masteryPath: path.optional(),
    expertisePath: path.optional(),
  })
  .strict();
const viewBlock = z.union([
  rollBlock,
  z
    .object({
      type: z.literal("projection"),
      source: key,
      presentation: z
        .object({ listClass: label.optional(), rowClass: label.optional() })
        .strict()
        .optional(),
    })
    .strict(),
  z.object({ type: z.literal("text"), text: label }).strict(),
  z.object({ type: z.literal("resources"), ids: key.array() }).strict(),
]);
const viewSchema = z
  .object({
    id: key,
    label,
    columns: z.enum(["two", "three"]).optional(),
    panels: z
      .union([
        key,
        z
          .object({
            id: key,
            title: label,
            wide: z.boolean().optional(),
            blocks: viewBlock.array(),
          })
          .strict(),
      ])
      .array(),
  })
  .strict();

/** A card's texts can read `item`, the sheet's inputs and its facts. */
const cardSchema = z
  .object({
    id: key.optional(),
    // One card for each item in a collection, or for each chosen option of a field.
    items: key.optional(),
    chosen: z.object({ list: key, field: path }).strict().optional(),
    title: label,
    detail: label.optional(),
    tags: note.array().optional(),
    lines: note.array().optional(),
    // Offers the package's attack on items that can make it.
    attack: z
      .object({
        lines: label.array(),
        benefits: label,
        defense: label,
        advantage: label,
        timing: label,
        submit: label,
        cost: label,
      })
      .strict()
      .optional(),
    // Links the campaign's targeted action for this option.
    action: z.object({ available: label, manual: label }).strict().optional(),
  })
  .strict()
  .refine(
    ({ id, items, chosen }) => [id, items, chosen].filter(Boolean).length === 1,
    "A card needs an ID, an item collection or a chosen list.",
  );
const contentSchema = z
  .object({
    // Shown while this creation group applies to the character.
    group: key,
    layout: z.enum(["compact", "columns", "action-rows"]).optional(),
    empty: label.optional(),
    // Offered when the character has not made the group's choices.
    setup: z.object({ id: key, label, title: label.optional() }).strict().optional(),
    cards: cardSchema.array().min(1),
  })
  .strict();

/** Wording and layout. It never changes results, so release digests leave it out. */
export const systemPresentationSchema = z
  .object({
    label,
    shortLabel: label,
    browserPath: z.string().startsWith("/"),
    showSystemInLibrary: z.boolean().optional(),
    navigation: z
      .object({
        steps: z.object({ id: key, label, sections: key.array() }).strict().array(),
        cardFields: path.array(),
        searchableFields: path.array().optional(),
      })
      .strict(),
    views: viewSchema.array().min(1),
    content: z.record(key, contentSchema).default({}),
  })
  .strict();

/** @typedef {z.infer<typeof systemPresentationSchema>} SystemPresentation */
/** @typedef {z.infer<typeof contentSchema>} ContentBlock */
/** @typedef {z.infer<typeof cardSchema>} ContentCard */
