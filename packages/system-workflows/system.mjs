import { z } from "zod";
import { attackInputs, attackSchema } from "./attacks.mjs";
import { creationOptions, finishCreation, groupApplies, loadCreation } from "./creation.mjs";
import { delayedInitiativeSchema } from "./delayed-initiative.mjs";
import { buildSchema, characterSchema } from "./document.mjs";
import { teamEncounterDefinitionSchema } from "./encounter.mjs";
import { key, listOf, path, valueAt } from "./expression.mjs";
import { initiativeBenefitsSchema } from "./initiative-benefits.mjs";
import { evaluateSheet, fitSheetResources, loadSheetDefinition } from "./sheet.mjs";
import { actionTimingSchema, loadSheetTargetedActions } from "./targeted-actions.mjs";

/** @typedef {import("./document.mjs").SystemCharacter} SystemCharacter */
/** @typedef {Pick<SystemCharacter, "build"> & { state?: SystemCharacter["state"] }} Choices */

const label = z.string().min(1);
// Paths in this schema are relative to the build.
const definitionSchema = z
  .object({
    document: z
      .object({
        schemaVersion: label,
        // The saved order of build keys that have no default.
        buildOrder: key.array().optional(),
      })
      .strict(),
    // Rulebook pages behind each part of the definition.
    sources: z.record(z.string(), z.number().int().positive().array().min(1)).optional(),
    creation: z.unknown(),
    sheet: z.unknown(),
    // Rows of numbers chosen by a build value. The sheet reads them as `<table>.<column>`.
    tables: z.record(
      key,
      z.object({ by: path, rows: z.record(z.string(), z.record(key, z.number())) }).strict(),
    ),
    // Catalog items the build has chosen. `selectedIn` lists the slots in use, such as held items.
    items: z
      .record(
        key,
        z
          .object({
            catalog: key,
            slots: z
              .object({ id: label, path, choices: z.record(key, path).optional() })
              .strict()
              .array()
              .min(1),
            selectedIn: path.optional(),
          })
          .strict(),
      )
      .default({}),
    // IDs gathered from several build values. The sheet reads them as `lists.<name>`.
    lists: z.record(key, path.array().min(1)).default({}),
    encounter: teamEncounterDefinitionSchema.optional(),
    initiativeBenefits: initiativeBenefitsSchema.optional(),
    delayedInitiative: delayedInitiativeSchema.optional(),
    // When targeted actions and attacks can happen.
    timing: actionTimingSchema.optional(),
    targetedActions: z
      .record(z.string(), z.object({ presentation: z.object({}).loose() }).loose())
      .optional(),
    attack: attackSchema.optional(),
  })
  .strict();

const reservedRoots = ["build", "state", "facts", "items", "lists"];

/**
 * Turns a composed definition into the rules that the sheet, the creation form and the campaign
 * server share.
 * @param {{ systemId: string, edition: string, label: string }} identity @param {unknown} source
 */
export function loadSystem({ systemId, edition, label }, source) {
  const { document, tables, items, lists, timing, encounter, ...parts } =
    definitionSchema.parse(source);
  const fail = (/** @type {string} */ message) => {
    throw new Error(`Invalid ${label} definition. ${message}`);
  };
  const creation = loadCreation(parts.creation, label);
  const sheetDefinition = loadSheetDefinition(parts.sheet);

  const known = creation.sections.flatMap(({ fields }) => fields.map(({ path }) => path));
  const paths = [
    ...Object.values(tables).map(({ by }) => by),
    ...Object.values(lists).flat(),
    ...Object.values(items).flatMap(({ slots, selectedIn }) => [
      ...slots.flatMap(({ path, choices }) => [path, ...Object.values(choices ?? {})]),
      ...(selectedIn ? [selectedIn] : []),
    ]),
  ];
  for (const path of paths) if (!known.includes(path)) fail(`Unknown build path ${path}.`);
  for (const { catalog } of Object.values(items))
    if (!Object.hasOwn(creation.catalogs, catalog)) fail(`Unknown catalog ${catalog}.`);
  for (const [id, { by, rows }] of Object.entries(tables)) {
    if (reservedRoots.includes(id)) fail(`Reserved table name ${id}.`);
    const field = creation.sections.flatMap(({ fields }) => fields).find(({ path }) => path === by);
    const options =
      field && "catalog" in field
        ? creationOptions(creation, creation.defaults, field.catalog)
        : [];
    for (const option of options)
      if (!Object.hasOwn(rows, option.id)) fail(`Missing ${id} row for ${option.id}.`);
  }

  // A form opens each group on its defaults.
  for (const [id, { defaults }] of Object.entries(creation.groups))
    if (defaults === undefined) fail(`Missing defaults for ${id}.`);

  if (
    encounter &&
    (sheetDefinition.actions[encounter.initiative.action]?.type !== "roll" ||
      Object.values(encounter.resources).some(
        (id) => id !== undefined && sheetDefinition.actions[id]?.type !== "update",
      ))
  )
    fail("The encounter references missing sheet actions.");

  /** @param {Choices["build"]} build */
  function itemInputs(build) {
    return Object.fromEntries(
      Object.entries(items).map(([id, { catalog, slots, selectedIn }]) => {
        const options = creationOptions(creation, build, catalog);
        const selected = selectedIn ? listOf(valueAt(build, selectedIn)) : [];
        return [
          id,
          slots.flatMap(({ id: slot, path, choices = {} }) => {
            const choice = valueAt(build, path);
            const item = options.find(({ id }) => id === choice);
            if (!item) return [];
            const position = selected.indexOf(slot) + 1;
            return [
              {
                ...item,
                slot,
                // Counts from 1, in the order the slots were selected.
                ...(position && { position }),
                ...Object.fromEntries(
                  Object.entries(choices).flatMap(([name, path]) => {
                    const value = valueAt(build, path);
                    return value === undefined ? [] : [[name, value]];
                  }),
                ),
              },
            ];
          }),
        ];
      }),
    );
  }

  /** @param {Choices} character */
  function sheetInputs({ build, state }) {
    return {
      ...Object.fromEntries(
        Object.entries(tables).map(([id, { by, rows }]) => {
          const row = valueAt(build, by);
          if (typeof row !== "string" || !Object.hasOwn(rows, row))
            throw new Error(`Unknown ${id} row.`);
          return [id, rows[row] ?? {}];
        }),
      ),
      build,
      state,
      items: itemInputs(build),
      lists: Object.fromEntries(
        Object.entries(lists).map(([id, paths]) => [
          id,
          paths.flatMap((path) => {
            const value = valueAt(build, path);
            return Array.isArray(value) ? listOf(value) : value === undefined ? [] : [value];
          }),
        ]),
      ),
    };
  }

  /** @param {Choices} character */
  const evaluate = (character) => evaluateSheet(sheetDefinition, sheetInputs(character));
  const legalBuild = buildSchema(creation, document.buildOrder);
  const schema = characterSchema({
    systemId,
    edition,
    schemaVersion: document.schemaVersion,
    build: legalBuild,
    sheet: sheetDefinition,
    evaluate,
  });

  /** Creates a character, or applies an edit to a previous version and keeps its resources.
   * @param {string} name @param {Record<string, unknown>} choices @param {SystemCharacter} [previous] */
  function makeCharacter(name, choices, previous) {
    const build = legalBuild.parse(finishCreation(creation, choices));
    return schema.parse({
      system: systemId,
      edition,
      schemaVersion: document.schemaVersion,
      id: previous?.id ?? globalThis.crypto.randomUUID(),
      name,
      build,
      state: fitSheetResources(
        sheetDefinition,
        evaluate({ build }),
        previous && evaluate(previous),
      ),
    });
  }

  const attack = parts.attack && { ...parts.attack, ...(timing && { timing }) };
  const attackItems = attack && items[attack.items];
  if (
    attack &&
    (!attackItems?.selectedIn ||
      sheetDefinition.actions[attack.check]?.type !== "roll" ||
      !Object.hasOwn(sheetDefinition.resources, attack.resource))
  )
    fail("The attack references missing items, checks or resources.");

  return {
    systemId,
    edition,
    label,
    creation,
    schema,
    sheetDefinition,
    sheetInputs,
    makeCharacter,
    /** @param {string} group @param {unknown} build */
    supports: (group, build) => groupApplies(creation, group, build),
    encounter,
    initiativeBenefits: parts.initiativeBenefits,
    delayedInitiative: parts.delayedInitiative,
    sheetTargetedActions:
      parts.targetedActions &&
      loadSheetTargetedActions(
        Object.fromEntries(
          Object.entries(parts.targetedActions).map(([id, action]) => [
            id,
            timing ? { ...action, presentation: { ...action.presentation, timing } } : action,
          ]),
        ),
        sheetDefinition,
      ),
    attack: attack &&
      attackItems && {
        ...attack,
        inputs: attackInputs(
          attack,
          sheetDefinition,
          attackItems.slots.map(({ id }) => id),
        ),
      },
  };
}

/** @typedef {ReturnType<typeof loadSystem>} SystemRules */
