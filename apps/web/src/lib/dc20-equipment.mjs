import { z } from "zod";
import data from "../../../../packages/content-dc20-0.10/starting-equipment.json" with { type: "json" };
import {
  creationValue,
  evaluateCreation,
} from "../../../../packages/system-workflows/creation.mjs";
import {
  evaluateSheet,
  loadSheetDefinition,
  proposeSheetAction,
  resolveSheetRoll,
} from "../../../../packages/system-workflows/sheet.mjs";
import { currentDc20CharacterSchema, makeCurrentDc20Character } from "./dc20-build.mjs";
import { dc20CreationPackage, dc20SheetDefinition, dc20SheetInputs } from "./dc20.mjs";

const label = z.string().min(1);
const positive = z.number().int().positive();
const bonus = z.number().int().nonnegative();
const itemLabel = z.object({ id: label, label }).strict();
const gear = {
  ...itemLabel.shape,
  sourcePage: positive,
  precision: bonus.default(0),
  area: bonus.default(0),
  speedPenalty: bonus.optional(),
};
const slots = ["first", "second", "third"];
const slotSchema = z.enum(["first", "second", "third"]);
const equipmentSchema = z
  .object({
    arsenal: z.object({ first: label, second: label, third: label }).strict(),
    armor: label,
    tools: label,
    held: slotSchema.array().max(2),
  })
  .strict();
const arsenalItem = { ...gear, detail: label };
export const dc20ArmorRecord = z
  .object({ ...gear, physicalReductionHalf: z.boolean().optional() })
  .strict();
export const dc20ShieldRecord = z.object({ ...arsenalItem, kind: z.literal("shield") }).strict();
export const dc20EquipmentRules = z
  .object({
    packageVersion: label,
    classes: z.record(
      z
        .object({
          sourcePage: positive,
          defaults: equipmentSchema,
          tools: itemLabel.array().min(1),
        })
        .strict(),
    ),
    armor: dc20ArmorRecord.array().min(1),
    arsenal: z
      .discriminatedUnion("kind", [
        z
          .object({
            ...arsenalItem,
            kind: z.literal("weapon"),
            damage: positive,
            damageType: label,
            reach: positive,
            impact: bonus.default(0),
          })
          .strict(),
        dc20ShieldRecord,
        z
          .object({ ...arsenalItem, kind: z.literal("focus"), spellCheck: bonus.default(0) })
          .strict(),
      ])
      .array()
      .min(1),
    weaponAttack: z
      .object({
        id: label,
        check: label,
        resource: label,
        cost: positive,
        damageStep: positive,
        criticalBonus: positive,
        sourcePages: positive.array().min(1),
      })
      .strict(),
  })
  .strict()
  .parse(data);

/** @typedef {z.infer<typeof equipmentSchema>} Equipment */
/** @typedef {import("../../../../packages/system-workflows/creation.mjs").CreationWorkflow} CreationWorkflow */
/** @typedef {import("./dc20-build.mjs").CurrentDc20Character} SpellCharacter */
/** @typedef {SpellCharacter & {build: SpellCharacter["build"] & {equipment?: Equipment}}} EquippedCharacter */

const armorById = new Map(dc20EquipmentRules.armor.map((item) => [item.id, item]));
const arsenalById = new Map(dc20EquipmentRules.arsenal.map((item) => [item.id, item]));
/** @typedef {Pick<typeof dc20EquipmentRules,"armor"|"arsenal">} EquipmentCatalog */

/** @param {unknown} build */
export function dc20EquipmentKit(build) {
  const name = creationValue(build, "className");
  return typeof name === "string" && Object.hasOwn(dc20EquipmentRules.classes, name)
    ? dc20EquipmentRules.classes[name]
    : undefined;
}

/** @param {CreationWorkflow} workflow @param {unknown} build @param {EquipmentCatalog} catalog */
export function withDc20Equipment(workflow, build, catalog = dc20EquipmentRules) {
  const kit = dc20EquipmentKit(build);
  if (!kit) return workflow;
  const fields = slots.map((slot, index) => ({
    path: "equipment.arsenal." + slot,
    label: "Arsenal item " + String(index + 1),
    type: /** @type {const} */ ("choice"),
    catalog: "arsenal",
  }));
  return {
    ...workflow,
    catalogs: {
      ...workflow.catalogs,
      armor: catalog.armor,
      arsenal: catalog.arsenal,
      tools: kit.tools,
      held: slots.map((id, index) => {
        const choice = creationValue(build, "equipment.arsenal." + id);
        const item = catalog.arsenal.find(({ id }) => choice === id);
        return {
          id,
          label: item
            ? item.label + " · item " + String(index + 1)
            : "Arsenal item " + String(index + 1),
        };
      }),
    },
    sections: [
      ...workflow.sections,
      {
        id: "starting-equipment",
        label: "Starting equipment",
        help: [
          { text: "Choose three arsenal items, a set of light armor, and trade tools." },
          {
            text: "Choose which items you hold. Your armor and held items contribute to your defenses.",
          },
        ],
        fields: [
          ...fields,
          {
            path: "equipment.armor",
            label: "Armor",
            type: /** @type {const} */ ("choice"),
            catalog: "armor",
          },
          {
            path: "equipment.tools",
            label: "Trade tools",
            type: /** @type {const} */ ("choice"),
            catalog: "tools",
          },
          {
            path: "equipment.held",
            label: "Held items",
            type: /** @type {const} */ ("multiple"),
            catalog: "held",
            min: 0,
            max: 2,
            slots: ["Main hand", "Off hand"],
          },
        ],
      },
    ],
  };
}

/** @param {unknown} build */
function validateEquipment(build) {
  const base = dc20CreationPackage.creation;
  if (!dc20EquipmentKit(build))
    return [{ path: "equipment", message: "This class has no starting equipment kit." }];
  return evaluateCreation(withDc20Equipment(base, build), build).issues;
}

for (const [className, kit] of Object.entries(dc20EquipmentRules.classes)) {
  const issues = validateEquipment({
    ...dc20CreationPackage.creation.defaults,
    className,
    equipment: kit.defaults,
  });
  if (issues.length)
    throw new Error(`Invalid equipment defaults for ${className}: ${issues[0].message}`);
}

export const equippedDc20CharacterSchema = z
  .object({ build: z.object({ equipment: equipmentSchema.optional() }).passthrough() })
  .passthrough()
  .transform(({ build: { equipment, ...build }, ...input }, context) => {
    const parsed = currentDc20CharacterSchema.safeParse({ ...input, build });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) context.addIssue(issue);
      return z.NEVER;
    }
    const character = parsed.data;
    const nextBuild = { ...character.build, ...(equipment && { equipment }) };
    if (equipment) {
      for (const { path, message } of validateEquipment(nextBuild)) {
        context.addIssue({ code: "custom", path: ["build", ...(path?.split(".") ?? [])], message });
      }
    }
    return { ...character, build: nextBuild };
  });

/** @param {string} name @param {Record<string, unknown>} input @param {EquippedCharacter} [previous] */
export function makeEquippedDc20Character(name, input, previous) {
  const { equipment, ...build } = input;
  const character = makeCurrentDc20Character(name, build, previous);
  return equippedDc20CharacterSchema.parse({
    ...character,
    build: { ...character.build, ...(dc20EquipmentKit(build) && { equipment }) },
  });
}

/** @param {EquippedCharacter["build"]} build @param {EquipmentCatalog} catalog */
export function dc20Gear(build, catalog = dc20EquipmentRules) {
  const equipment = build.equipment;
  if (!equipment) return undefined;
  const armorItems =
    catalog === dc20EquipmentRules
      ? armorById
      : new Map(catalog.armor.map((item) => [item.id, item]));
  const arsenalItems =
    catalog === dc20EquipmentRules
      ? arsenalById
      : new Map(catalog.arsenal.map((item) => [item.id, item]));
  const kit = dc20EquipmentKit(build);
  const arsenal = slotSchema.options.flatMap((slot) => {
    const item = arsenalItems.get(equipment.arsenal[slot]);
    return item ? [{ slot, item, held: equipment.held.includes(slot) }] : [];
  });
  const held = equipment.held.flatMap((slot) => {
    const item = arsenalItems.get(equipment.arsenal[slot]);
    return item ? [item] : [];
  });
  const armor = armorItems.get(equipment.armor);
  const shield = held.find(({ kind }) => kind === "shield");
  return {
    arsenal,
    armor,
    shield,
    tools: kit?.tools.find(({ id }) => id === equipment.tools),
    precision:
      (armor?.precision ?? 0) +
      (shield?.precision ?? 0) +
      Math.max(
        0,
        ...held.filter(({ kind }) => kind === "weapon").map(({ precision }) => precision),
      ),
    area:
      (armor?.area ?? 0) +
      (shield?.area ?? 0) +
      Math.max(0, ...held.filter(({ kind }) => kind === "focus").map(({ area }) => area)),
    spellCheck: Math.max(0, ...held.map((item) => (item.kind === "focus" ? item.spellCheck : 0))),
  };
}

/** @param {EquippedCharacter} character */
export function equippedDc20SheetInputs(character) {
  const { precision = 0, area = 0, spellCheck = 0 } = dc20Gear(character.build) ?? {};
  return { ...dc20SheetInputs(character), equipment: { precision, area, spellCheck } };
}

/** @param {import("../../../../packages/system-workflows/sheet.mjs").Expression} expression @param {string} bonusPath */
function withBonus(expression, bonusPath) {
  return {
    kind: /** @type {const} */ ("add"),
    args: [expression, { kind: /** @type {const} */ ("ref"), path: bonusPath }],
  };
}

const originalSpell = dc20SheetDefinition.actions.spell;
if (originalSpell?.type !== "roll") throw new Error("Expected a DC20 Spell Check.");
export const equippedDc20SheetDefinition = loadSheetDefinition({
  ...dc20SheetDefinition,
  facts: {
    ...dc20SheetDefinition.facts,
    precision: withBonus(dc20SheetDefinition.facts.precision, "equipment.precision"),
    area: withBonus(dc20SheetDefinition.facts.area, "equipment.area"),
  },
  actions: {
    ...dc20SheetDefinition.actions,
    spell: {
      ...originalSpell,
      modifier: withBonus(originalSpell.modifier, "equipment.spellCheck"),
    },
  },
});

export const dc20WeaponInputs = z
  .object({
    slot: slotSchema,
    defense: z.number().int().min(1).max(99),
    advantage: z.number().int().min(-10).max(10),
  })
  .strict();

/** @param {EquippedCharacter} character @param {z.infer<typeof dc20WeaponInputs>} input */
export function proposeDc20WeaponAttack(character, input) {
  const { check, resource, cost } = dc20EquipmentRules.weaponAttack;
  const weapon = dc20Gear(character.build)?.arsenal.find(
    ({ slot, held }) => held && slot === input.slot,
  )?.item;
  if (weapon?.kind !== "weapon") return undefined;
  const view = evaluateSheet(equippedDc20SheetDefinition, equippedDc20SheetInputs(character));
  const remaining = (view.resources[resource]?.value ?? 0) - cost;
  const action = equippedDc20SheetDefinition.actions[check];
  if (!action || !view.accepts(resource, remaining)) return undefined;
  const request = proposeSheetAction(view, action, input.advantage);
  if (request?.type !== "roll") return undefined;
  return { weapon, request, defense: input.defense, changes: { [resource]: remaining } };
}

/** @param {NonNullable<ReturnType<typeof proposeDc20WeaponAttack>>} proposal @param {readonly number[]} dice */
export function resolveDc20WeaponAttack(proposal, dice) {
  const { weapon, request, defense } = proposal;
  const { damageStep, criticalBonus } = dc20EquipmentRules.weaponAttack;
  const result = resolveSheetRoll(request, dice);
  const margin = result.total - defense;
  const criticalHit = result.critical === "success";
  const hit = result.critical !== "failure" && (criticalHit || margin >= 0);
  const degree = Math.max(0, Math.floor(margin / damageStep));
  const damage = hit
    ? weapon.damage + degree + (degree ? weapon.impact : 0) + (criticalHit ? criticalBonus : 0)
    : 0;
  const outcome = criticalHit
    ? "Critical hit"
    : result.critical === "failure"
      ? "Critical miss"
      : !hit
        ? "Miss"
        : degree >= 2
          ? "Brutal hit"
          : degree === 1
            ? "Heavy hit"
            : "Hit";
  return {
    label: weapon.label + " attack",
    total: result.total,
    expression: `${String(result.kept)} ${request.modifier < 0 ? "−" : "+"} ${String(Math.abs(request.modifier))} = ${String(result.total)}`,
    detail: [
      dice.length > 1 ? "Rolled " + dice.join(", ") : "",
      "PD " + String(defense),
      outcome,
      hit ? `${String(damage)} ${weapon.damageType} damage` : "",
      criticalHit
        ? "Bypasses damage reduction"
        : result.critical === "failure"
          ? "Resolve Exposed at the table"
          : "",
    ]
      .filter(Boolean)
      .join(" · "),
  };
}
