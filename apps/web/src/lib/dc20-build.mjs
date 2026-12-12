import { z } from "zod";
import spellData from "../../../../packages/content-dc20-0.10/spell-loadouts.json" with { type: "json" };
import {
  creationValue,
  evaluateCreation,
  loadCreationPackage,
} from "../../../../packages/system-workflows/creation.mjs";
import { dc20CharacterSchema, dc20CreationPackage, makeDc20Character } from "./dc20.mjs";

const label = z.string().min(1);
const sourcePage = z.number().int().positive();
export const dc20SpellRules = z
  .object({
    packageVersion: label,
    sourcePage,
    classes: z.record(
      z
        .object({
          catalog: label,
          minimum: z.number().int().nonnegative(),
          maximum: z.number().int().positive(),
          sourcePage,
        })
        .strict(),
    ),
    catalogs: z.record(z.array(z.object({ id: label, label }).strict())),
    targeting: z.record(z.object({ confirmation: label }).strict()),
  })
  .strict()
  .parse(spellData);

const base = dc20CreationPackage.creation;
const workflows = new Map(
  Object.entries(dc20SpellRules.classes).map(([className, { catalog, minimum, maximum }]) => {
    if (!base.catalogs.classes.some(({ id }) => id === className))
      throw new Error(`Unknown class in the spell loadout rules: ${className}.`);
    const workflow = loadCreationPackage({
      ...dc20CreationPackage,
      creation: {
        ...base,
        defaults: {
          ...base.defaults,
          className,
          spells: dc20SpellRules.catalogs[catalog]?.slice(0, minimum).map(({ id }) => id),
        },
        catalogs: { ...base.catalogs, ...dc20SpellRules.catalogs },
        sections: [
          ...base.sections,
          {
            id: "spells",
            label: "Known spells",
            help: [{ text: `Choose ${String(minimum)} spells from your class spell list.` }],
            fields: [
              {
                path: "spells",
                type: "multiple",
                label: "Spells",
                catalog,
                min: minimum,
                max: maximum,
              },
            ],
          },
        ],
      },
    }).creation;
    return [className, workflow];
  }),
);

/** @param {unknown} build */
export function dc20SpellWorkflow(build) {
  const className = creationValue(build, "className");
  return typeof className === "string" ? workflows.get(className) : undefined;
}

export const currentDc20CharacterSchema = z
  .object({ build: z.object({ spells: z.array(label).optional() }).passthrough() })
  .passthrough()
  .transform(({ build: { spells, ...build }, ...document }, context) => {
    const parsed = dc20CharacterSchema.safeParse({ ...document, build });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) context.addIssue(issue);
      return z.NEVER;
    }
    const character = parsed.data;
    const workflow = dc20SpellWorkflow(build);
    if (spells !== undefined) {
      if (!workflow) {
        context.addIssue({
          code: "custom",
          path: ["build", "spells"],
          message: "This class has no supported spell loadout.",
        });
        return z.NEVER;
      }
      for (const issue of evaluateCreation(workflow, { ...character.build, spells }).issues) {
        context.addIssue({
          code: "custom",
          path: ["build", ...(issue.path?.split(".") ?? [])],
          message: issue.message,
        });
      }
    }
    return { ...character, build: { ...character.build, ...(spells !== undefined && { spells }) } };
  });

/** @typedef {z.infer<typeof currentDc20CharacterSchema>} CurrentDc20Character */

/** @param {string} name @param {Record<string, unknown>} input @param {CurrentDc20Character} [previous] */
export function makeCurrentDc20Character(name, input, previous) {
  const { spells, ...build } = input;
  const character = makeDc20Character(name, build, previous);
  return currentDc20CharacterSchema.parse({
    ...character,
    build: { ...character.build, ...(dc20SpellWorkflow(build) && { spells }) },
  });
}
