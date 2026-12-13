import { z } from "zod";
import { key, queryItems } from "./expression.mjs";
import { evaluateSheet, proposeSheetAction, resolveSheetRoll } from "./sheet.mjs";

const label = z.string().min(1);
const positive = z.number().int().positive();

/** An attack with a held item. Item numbers are read from the named properties. */
export const attackSchema = z
  .object({
    id: label,
    // The item collection, and the kind of item that can attack.
    items: key,
    where: z.object({ property: key, equals: label }).strict(),
    check: label,
    resource: label,
    cost: positive,
    damage: z
      .object({
        property: key,
        type: key,
        // Added once when the check beats the defense by at least one step.
        stepBonus: key.optional(),
      })
      .strict(),
    damageStep: positive,
    criticalBonus: positive,
    sourcePages: positive.array().min(1),
    defense: z.object({ label, max: positive }).strict(),
    // One label per step above the defense. The last covers every higher step.
    outcomes: z
      .object({
        hits: label.array().min(1),
        miss: label,
        critical: z.object({ label, note: label }).strict(),
        criticalMiss: z.object({ label, note: label }).strict(),
      })
      .strict(),
    unavailable: label,
    // Accepts initiative benefits with the attack.
    benefits: z.boolean().optional(),
  })
  .strict();

/** @typedef {z.infer<typeof attackSchema> & { timing?: import("./targeted-actions.mjs").ActionTiming | undefined }} Attack */
/** @typedef {import("./sheet.mjs").SheetDefinition} SheetDefinition */
/** @typedef {import("./sheet.mjs").SheetInputs} SheetInputs */
/** @typedef {{ slot: string, defense: number, advantage: number, timing?: string | undefined,
 *   benefits?: { encounterId: string, grants: string[] } | undefined }} AttackInput */

/** @param {Attack} attack @param {SheetDefinition} sheet @param {readonly string[]} slots
 * @returns {z.ZodType<AttackInput, z.ZodTypeDef, unknown>} */
export function attackInputs({ defense, timing, benefits }, sheet, slots) {
  const ids = /** @type {[string, ...string[]] | undefined} */ (
    timing?.options.map(({ id }) => id)
  );
  const schema = z
    .object({
      slot: z.enum(/** @type {[string, ...string[]]} */ ([...slots])),
      defense: z.number().int().min(1).max(defense.max),
      advantage: z
        .number()
        .int()
        .min(sheet.advantage?.min ?? 0)
        .max(sheet.advantage?.max ?? 0),
      ...(ids && { timing: z.enum(ids).default(ids[0]) }),
      ...(benefits && {
        benefits: z
          .object({
            encounterId: z.string().uuid(),
            grants: z
              .array(label.max(80))
              .min(1)
              .max(12)
              .refine(
                (grants) => new Set(grants).size === grants.length,
                "Choose distinct grants.",
              ),
          })
          .strict()
          .optional(),
      }),
    })
    .strict();
  return /** @type {z.ZodType<AttackInput, z.ZodTypeDef, unknown>} */ (
    /** @type {unknown} */ (schema)
  );
}

/** @param {Attack} attack @param {SheetDefinition} sheet @param {SheetInputs} inputs
 * @param {AttackInput} input @param {readonly string[]} [prepaid] Resources spent before this attack. */
export function proposeAttack(attack, sheet, inputs, input, prepaid = []) {
  const { check, resource, cost, damage } = attack;
  const view = evaluateSheet(sheet, inputs);
  const item = queryItems(view.read("items." + attack.items), {
    where: attack.where,
    selected: true,
  }).find(({ slot }) => slot === input.slot);
  if (!item) return undefined;
  const remaining =
    (view.resources[resource]?.value ?? 0) - (prepaid.includes(resource) ? 0 : cost);
  const action = sheet.actions[check];
  if (!action || !view.accepts(resource, remaining)) return undefined;
  const request = proposeSheetAction(view, action, input.advantage);
  if (request?.type !== "roll") return undefined;
  return {
    attack,
    weapon: {
      label: String(item.label),
      damage: Number(item[damage.property]),
      damageType: String(item[damage.type]),
      stepBonus: damage.stepBonus ? Number(item[damage.stepBonus] ?? 0) : 0,
    },
    request,
    defense: input.defense,
    changes: { [resource]: remaining },
  };
}

/** @param {NonNullable<ReturnType<typeof proposeAttack>>} proposal @param {readonly number[]} dice
 * @param {readonly {sides: number, value: number}[]} [bonus] */
export function resolveAttack({ attack, weapon, request, defense }, dice, bonus = []) {
  const { damageStep, criticalBonus, outcomes } = attack;
  const { kept, critical, total: base } = resolveSheetRoll(request, dice);
  const total = bonus.reduce((sum, { value }) => sum + value, base);
  const margin = total - defense;
  const hit = critical !== "failure" && (critical === "success" || margin >= 0);
  const degree = Math.max(0, Math.floor(margin / damageStep));
  const damage =
    weapon.damage +
    degree +
    (degree ? weapon.stepBonus : 0) +
    (critical === "success" ? criticalBonus : 0);
  const special =
    critical === "success"
      ? outcomes.critical
      : critical === "failure"
        ? outcomes.criticalMiss
        : undefined;
  const { hits, miss } = outcomes;
  return {
    label: weapon.label + " attack",
    total,
    expression: `${String(kept)} ${request.modifier < 0 ? "−" : "+"} ${String(Math.abs(request.modifier))}${bonus.map(({ value }) => ` + ${String(value)}`).join("")} = ${String(total)}`,
    detail: [
      dice.length > 1 ? "Rolled " + dice.join(", ") : "",
      ...bonus.map(({ sides, value }) => `bonus d${String(sides)}: ${String(value)}`),
      `${attack.defense.label} ${String(defense)}`,
      special?.label ?? (hit ? hits[Math.min(degree, hits.length - 1)] : miss),
      hit ? `${String(damage)} ${weapon.damageType} damage` : "",
      special?.note,
    ]
      .filter(Boolean)
      .join(" · "),
  };
}
