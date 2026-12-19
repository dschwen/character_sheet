import { z } from "zod";

const caption = z.string().trim().min(1).max(240);
const coverage = z.object({ title: caption, help: caption });
const board = z.object({ title: caption, entry: caption, add: caption, empty: caption });

export const rosterDefinition = z
  .object({
    coverage: coverage.extend({ definitions: z.record(z.string(), z.unknown()) }).optional(),
    board: board.optional(),
  })
  .strict();

export const rosterPanels = z.object({
  coverage: coverage
    .extend({
      items: z.array(
        z.object({
          label: caption,
          group: caption,
          members: z.array(z.string()),
        }),
      ),
    })
    .optional(),
  board: board.optional(),
});

export const boardEntry = z
  .object({
    id: z.uuid(),
    title: z.string().trim().min(1).max(100),
    text: z.string().trim().min(1).max(2000),
    published: z.boolean(),
  })
  .strict();
export const boardSnapshot = z.object({
  revision: z.int().nonnegative(),
  entries: z.array(boardEntry).max(100),
});
