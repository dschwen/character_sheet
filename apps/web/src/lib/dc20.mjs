import { z } from "zod";
import creationData from "../../../../packages/content-dc20-0.10/creation.json" with { type: "json" };
import classData from "../../../../packages/content-dc20-0.10/class-profiles.json" with { type: "json" };
import sheetData from "../../../../packages/content-dc20-0.10/sheet.json" with { type: "json" };
import {
  creationOptions,
  evaluateCreation,
  loadCreationPackage,
} from "../../../../packages/system-workflows/creation.mjs";
import {
  evaluateSheet,
  fitSheetResources,
  loadSheetDefinition,
} from "../../../../packages/system-workflows/sheet.mjs";

export const dc20CreationPackage = loadCreationPackage(creationData);
export const dc20SheetDefinition = loadSheetDefinition(sheetData);

export const dc20RulesId = "dc20-beta-0.10-v1";
const integer = z.number().int();
const points = integer.min(0).max(999);

// Use the class tables where values differ from the examples on printed p. 152.
const classProfiles = z
  .record(
    z
      .object({
        health: points,
        stamina: points,
        mana: points,
        maneuvers: points,
        spells: points,
      })
      .strict(),
  )
  .parse(classData);

for (const { id } of creationOptions(dc20CreationPackage.creation, "classes")) {
  if (!Object.hasOwn(classProfiles, id)) throw new Error(`Missing class profile for ${id}.`);
}

const training = z.array(z.object({ name: z.string(), rank: integer }).strict()).default([]);

// Keep the existing document shape. The workflow owns choices, bounds and budgets.
export const dc20BuildSchema = z
  .object({
    level: z.literal(1),
    className: z.string(),
    ancestries: z.array(z.string()),
    method: z.string(),
    attributes: z
      .object({
        Might: integer,
        Agility: integer,
        Intelligence: integer,
        Charisma: integer,
      })
      .strict(),
    skills: z.array(z.string()),
    trades: training,
    languages: training,
    skillConversions: integer,
    tradeConversions: integer,
    bonuses: z
      .object({
        health: integer,
        precision: integer,
        area: integer,
        speed: integer,
        stamina: integer,
        mana: integer,
        physicalReduction: integer.default(0),
        elementalReduction: integer.default(0),
        mysticalReduction: integer.default(0),
      })
      .strict(),
    notes: z.string(),
  })
  .strict()
  .superRefine((build, context) => {
    const { issues } = evaluateCreation(dc20CreationPackage.creation, build);
    for (const { path, message } of issues)
      context.addIssue({ code: "custom", path: path?.split(".") ?? [], message });
  });

/** @typedef {z.infer<typeof dc20BuildSchema>} Dc20Build */

const dc20StateSchema = z
  .object({
    health: integer.min(-999).max(999),
    action: points,
    stamina: points,
    mana: points,
    grit: points,
    rest: points,
  })
  .strict();

/** @param {{ build: Dc20Build, state?: z.infer<typeof dc20StateSchema> }} character */
export function dc20SheetInputs({ build, state }) {
  const profile = classProfiles[build.className];
  if (!profile) throw new Error("Unknown DC20 class.");
  return { build, state, profile };
}

export const dc20CharacterSchema = z
  .object({
    system: z.literal("dc20"),
    edition: z.literal("0.10"),
    schemaVersion: z.literal("0.1.0"),
    id: z.string().min(1),
    name: z.string().trim().min(1).max(80),
    build: dc20BuildSchema,
    state: dc20StateSchema,
  })
  .strict()
  .transform((character, context) => {
    const sheet = evaluateSheet(dc20SheetDefinition, dc20SheetInputs(character));
    for (const [key, value] of Object.entries(character.state)) {
      if (!sheet.accepts(key, value))
        context.addIssue({
          code: "custom",
          path: ["state", key],
          message: `${sheet.resources[key]?.label ?? key} is outside the character’s limits.`,
        });
    }
    return character;
  });

/** @param {Dc20Build} build @param {z.infer<typeof dc20StateSchema>} [previous] */
export function initialDc20State(build, previous) {
  const sheet = evaluateSheet(dc20SheetDefinition, dc20SheetInputs({ build }));
  return dc20StateSchema.parse(fitSheetResources(sheet, previous));
}

/**
 * @param {string} name
 * @param {unknown} input
 * @param {z.infer<typeof dc20CharacterSchema>} [initial]
 */
export function makeDc20Character(name, input, initial) {
  const build = dc20BuildSchema.parse(input);
  return dc20CharacterSchema.parse({
    system: "dc20",
    edition: "0.10",
    schemaVersion: "0.1.0",
    id: initial?.id ?? globalThis.crypto.randomUUID(),
    name,
    build,
    state: initialDc20State(build, initial?.state),
  });
}
