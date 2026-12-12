import { z } from "zod";
import source from "../../../../packages/content-dc20-0.10/cleric-order.json" with { type: "json" };
import taggedSpells from "../../../../packages/content-dc20-0.10/spell-tags.json" with { type: "json" };
import {
  creationOptions,
  creationValue,
  evaluateCreation,
} from "../../../../packages/system-workflows/creation.mjs";
import {
  evaluateSheet,
  fitSheetResources,
  loadSheetDefinition,
} from "../../../../packages/system-workflows/sheet.mjs";
import { dc20BuildSchema, dc20CharacterSchema, dc20SheetInputs } from "./dc20.mjs";
import { dc20SpellWorkflow } from "./dc20-build.mjs";
import {
  dc20ArmorRecord,
  dc20EquipmentRules,
  dc20Gear,
  dc20ShieldRecord,
  equippedDc20CharacterSchema,
  equippedDc20SheetDefinition,
  makeEquippedDc20Character,
  withDc20Equipment,
} from "./dc20-equipment.mjs";

const label = z.string().min(1);
const positive = z.number().int().positive();
const named = { id: label, label };
const sourced = { ...named, sourcePage: positive };
const choice = z
  .object({
    domain: label,
    tag: label.optional(),
    spell: label.optional(),
    maneuver: label.optional(),
  })
  .strict();
const orderSchema = z.object({ divineDamage: label, first: choice, second: choice }).strict();
const maneuverTypes = z.enum(["attack", "defense"]);
const rules = z
  .object({
    packageVersion: label,
    className: label,
    sourcePage: positive,
    divineDamage: label.array().min(1),
    knowledgeTrades: label.array().min(1),
    domains: z
      .object({
        ...named,
        detail: label,
        repeatable: z.boolean().optional(),
        spellTag: z.boolean().optional(),
        mana: positive.optional(),
        skillPoints: positive.optional(),
        knowledgeRankDiscount: positive.optional(),
        darkvision: positive.optional(),
        divineResistance: positive.optional(),
        ancestryPoints: positive.optional(),
        training: label.array().optional(),
        heavyEquipment: z.boolean().optional(),
        maneuvers: maneuverTypes.optional(),
      })
      .strict()
      .array()
      .min(2),
    maneuvers: z
      .object({
        attack: z.object(sourced).strict().array(),
        defense: z.object(sourced).strict().array(),
      })
      .strict(),
    heavyArmor: dc20ArmorRecord.array(),
    heavyShields: dc20ShieldRecord.array(),
  })
  .strict()
  .parse(source);
const tagCatalog = z
  .object({ ...sourced, tags: label.array() })
  .strict()
  .array()
  .parse(taggedSpells);
const tagOptions = [...new Set(tagCatalog.flatMap(({ tags }) => tags))]
  .sort()
  .map((tag) => ({ id: tag }));
const domains = new Map(rules.domains.map((domain) => [domain.id, domain]));
const orderSlots = /** @type {const} */ (["first", "second"]);
const heavyCatalog = {
  armor: [...dc20EquipmentRules.armor, ...rules.heavyArmor],
  arsenal: [...dc20EquipmentRules.arsenal, ...rules.heavyShields],
};

export const dc20OrderVersion = rules.packageVersion;

/** @typedef {import("../../../../packages/system-workflows/creation.mjs").CreationWorkflow} CreationWorkflow */
/** @typedef {import("./dc20-equipment.mjs").EquippedCharacter} EquippedCharacter */
/** @typedef {EquippedCharacter & {build: EquippedCharacter["build"] & {order?: z.infer<typeof orderSchema>}}} OrderedCharacter */

/** @param {unknown} build */
export function supportsDc20Order(build) {
  return creationValue(build, "className") === rules.className;
}

export function emptyDc20Order() {
  return { divineDamage: "", first: { domain: "" }, second: { domain: "" } };
}

/** @param {unknown} build */
function selections(build) {
  return orderSlots.map((slot) => {
    const id = creationValue(build, `order.${slot}.domain`);
    const domain = typeof id === "string" ? domains.get(id) : undefined;
    const tag = creationValue(build, `order.${slot}.tag`);
    const spell = creationValue(build, `order.${slot}.spell`);
    const maneuver = creationValue(build, `order.${slot}.maneuver`);
    return { slot, domain, tag, spell, maneuver };
  });
}

/** @param {unknown} build */
function equipmentCatalog(build) {
  return selections(build).some(({ domain }) => domain?.heavyEquipment)
    ? heavyCatalog
    : dc20EquipmentRules;
}

/** @param {unknown} build */
export function dc20OrderSpellCatalog(build) {
  const workflow = dc20SpellWorkflow(build);
  const field = workflow?.sections.find(({ id }) => id === "spells")?.fields[0];
  if (!workflow || field?.type !== "multiple") return [];
  const eligible = creationOptions(workflow, field.catalog);
  const tags = selections(build)
    .filter(({ domain }) => domain?.spellTag)
    .map(({ tag }) => tag);
  const byId = new Map(eligible.map((spell) => [spell.id, spell]));
  for (const spell of tagCatalog)
    if (spell.tags.some((tag) => tags.includes(tag))) byId.set(spell.id, spell);
  return [...byId.values()].sort((a, b) => (a.label ?? a.id).localeCompare(b.label ?? b.id));
}

/** @param {OrderedCharacter["build"]} build */
export function dc20OrderSpellIds(build) {
  return [
    ...(build.spells ?? []),
    ...selections(build).flatMap(({ domain, spell }) =>
      domain?.spellTag && typeof spell === "string" ? [spell] : [],
    ),
  ];
}

/** @param {unknown} build */
function knowledgeDiscount(build) {
  const discount = selections(build).reduce(
    (sum, { domain }) => sum + (domain?.knowledgeRankDiscount ?? 0),
    0,
  );
  const trades = creationValue(build, "trades");
  if (!discount || !Array.isArray(trades)) return 0;
  return (
    rules.knowledgeTrades.filter((name) =>
      trades.some(
        (entry) => creationValue(entry, "name") === name && creationValue(entry, "rank") === 2,
      ),
    ).length * discount
  );
}

/** @param {CreationWorkflow} base @param {unknown} build */
export function withDc20Order(base, build) {
  const choices = selections(build);
  const skillPoints = choices.reduce((sum, { domain }) => sum + (domain?.skillPoints ?? 0), 0);
  const knowledge = choices.some(({ domain }) => domain?.knowledgeRankDiscount);
  const workflow =
    creationValue(build, "equipment") === undefined
      ? base
      : withDc20Equipment(base, build, equipmentCatalog(build));
  const catalogs = {
    ...workflow.catalogs,
    orderSpells: dc20OrderSpellCatalog(build),
    divineDamage: rules.divineDamage.map((id) => ({ id })),
  };
  /** @type {import("../../../../packages/system-workflows/creation.mjs").CreationField[]} */
  const fields = [
    {
      path: "order.divineDamage",
      type: "choice",
      label: "Divine Damage type",
      catalog: "divineDamage",
    },
  ];
  for (const [index, { slot, domain, tag }] of choices.entries()) {
    const number = String(index + 1);
    const domainId = `domain-${slot}`;
    const other = choices[1 - index]?.domain;
    catalogs[domainId] = rules.domains.filter(
      ({ id, repeatable }) => repeatable === true || id !== other?.id,
    );
    fields.push({
      path: `order.${slot}.domain`,
      type: "choice",
      label: `Domain ${number}`,
      catalog: domainId,
    });
    if (domain?.spellTag) {
      fields.push({
        path: `order.${slot}.tag`,
        type: "choice",
        label: `Spell tag ${number}`,
        catalog: "spellTags",
      });
      catalogs.spellTags = tagOptions;
      if (typeof tag === "string" && tagOptions.some(({ id }) => id === tag)) {
        const catalog = `tagged-${slot}`;
        catalogs[catalog] = tagCatalog.filter(({ tags }) => tags.includes(tag));
        fields.push({
          path: `order.${slot}.spell`,
          type: "choice",
          label: `Granted spell ${number}`,
          catalog,
        });
      }
    }
    if (domain?.maneuvers) {
      const catalog = `maneuvers-${slot}`;
      catalogs[catalog] = rules.maneuvers[domain.maneuvers];
      fields.push({
        path: `order.${slot}.maneuver`,
        type: "choice",
        label: `Granted ${domain.maneuvers} maneuver`,
        catalog,
      });
    }
  }
  const discount = knowledgeDiscount(build);
  return {
    ...workflow,
    catalogs,
    budgets: workflow.budgets.map((budget) =>
      budget.id === "skills"
        ? { ...budget, amount: budget.amount + skillPoints }
        : budget.id === "trades"
          ? { ...budget, amount: budget.amount + discount }
          : budget,
    ),
    sections: [
      ...workflow.sections.map((section) => {
        if (section.id === "background" && skillPoints > 0) {
          return {
            ...section,
            fields: section.fields.map((field) => {
              if (field.type === "multiple" && field.path === "skills")
                return {
                  ...field,
                  max: Math.min(
                    field.max + skillPoints,
                    creationOptions(workflow, field.catalog).length,
                  ),
                };
              if (field.type === "integer" && field.path === "skillConversions")
                return { ...field, max: field.max + skillPoints };
              if (field.type === "integer" && field.path === "tradeConversions")
                return { ...field, max: field.max + 2 * skillPoints };
              return field;
            }),
          };
        }
        if (section.id === "spells") {
          return {
            ...section,
            fields: section.fields.map((field) =>
              field.type === "multiple" ? { ...field, catalog: "orderSpells" } : field,
            ),
          };
        }
        if (section.id === "trades" && knowledge) {
          return {
            ...section,
            help: [
              ...(section.help ?? []),
              { text: "Adept costs 2 points for Knowledge Trades and 3 points for other trades." },
            ],
            fields: section.fields.map((field) =>
              field.type === "ranked"
                ? {
                    ...field,
                    ranks: field.ranks.map((rank) =>
                      rank.value === 2 ? { ...rank, label: "Adept (2–3 points)" } : rank,
                    ),
                  }
                : field,
            ),
          };
        }
        return section;
      }),
      {
        id: "cleric-order",
        label: "Cleric Order",
        help: [
          { text: "Choose two domains. You can choose Magic twice." },
          ...choices.flatMap(({ domain }) =>
            domain ? [{ text: domain.label + ". " + domain.detail }] : [],
          ),
        ],
        fields,
      },
    ],
  };
}

/** @param {unknown} build */
export function dc20OrderIssues(build) {
  /** @type {import("../../../../packages/system-workflows/creation.mjs").CreationIssue[]} */
  const issues = [];
  const regular = creationValue(build, "spells");
  const known = new Set(Array.isArray(regular) ? regular : []);
  for (const { slot, domain, tag, spell, maneuver } of selections(build)) {
    if (domain?.spellTag && typeof tag === "string" && tagOptions.some(({ id }) => id === tag)) {
      if (typeof spell === "string" && known.has(spell))
        issues.push({
          path: `order.${slot}.spell`,
          message: "Choose a different spell for each learned spell.",
        });
      else known.add(spell);
    }
    if (
      (!domain?.spellTag && (tag !== undefined || spell !== undefined)) ||
      (!domain?.maneuvers && maneuver !== undefined)
    )
      issues.push({ path: `order.${slot}`, message: "Review the choices granted by this domain." });
  }
  return issues;
}

/** @param {Record<string, unknown>} build */
export function tidyDc20Order(build) {
  if (!supportsDc20Order(build) || !build.order) return undefined;
  return {
    divineDamage: creationValue(build, "order.divineDamage"),
    ...Object.fromEntries(
      selections(build).map(({ slot, domain, tag, spell, maneuver }) => [
        slot,
        {
          domain: domain?.id ?? "",
          ...(domain?.spellTag ? { tag, spell } : {}),
          ...(domain?.maneuvers ? { maneuver } : {}),
        },
      ]),
    ),
  };
}

const orderedBuild = dc20BuildSchema
  .innerType()
  .extend({
    spells: label.array().optional(),
    equipment: equippedDc20CharacterSchema.innerType().shape.build.shape.equipment,
    order: orderSchema,
  })
  .transform(({ spells, equipment, ...build }) => ({
    ...build,
    ...(spells !== undefined && { spells }),
    ...(equipment !== undefined && { equipment }),
  }));
const orderedDocument = dc20CharacterSchema.innerType().extend({ build: orderedBuild });

/** @param {OrderedCharacter["build"]} build */
export function dc20OrderGrants(build) {
  return selections(build).flatMap(({ domain, tag, maneuver, slot }) =>
    domain
      ? [
          {
            ...domain,
            slot,
            tag: typeof tag === "string" ? tag : undefined,
            learnedManeuver: domain.maneuvers
              ? rules.maneuvers[domain.maneuvers].find(({ id }) => id === maneuver)?.label
              : undefined,
          },
        ]
      : [],
  );
}

/** @param {{build: OrderedCharacter["build"], state?: OrderedCharacter["state"]}} character */
export function dc20OrderedSheetInputs(character) {
  const gear = dc20OrderGear(character.build);
  const { precision = 0, area = 0, spellCheck = 0 } = gear ?? {};
  const inputs = dc20SheetInputs(character);
  const mana = dc20OrderGrants(character.build).reduce(
    (total, grant) => total + (grant.mana ?? 0),
    0,
  );
  return {
    ...inputs,
    build: { ...character.build, spells: dc20OrderSpellIds(character.build) },
    profile: { ...inputs.profile, mana: inputs.profile.mana + mana },
    equipment: { precision, area, spellCheck, speedPenalty: -(gear?.speedPenalty ?? 0) },
  };
}

/** @param {OrderedCharacter["build"]} build */
export function dc20OrderGear(build) {
  const gear = dc20Gear(build, equipmentCatalog(build));
  return (
    gear && {
      ...gear,
      speedPenalty: (gear.armor?.speedPenalty ?? 0) + (gear.shield?.speedPenalty ?? 0),
    }
  );
}

export const dc20OrderedSheetDefinition = loadSheetDefinition({
  ...equippedDc20SheetDefinition,
  facts: {
    ...equippedDc20SheetDefinition.facts,
    speed: {
      kind: "max",
      args: [
        0,
        {
          kind: "add",
          args: [
            equippedDc20SheetDefinition.facts.speed,
            { kind: "ref", path: "equipment.speedPenalty" },
          ],
        },
      ],
    },
  },
});

export const orderedDc20CharacterSchema = z.unknown().transform((input, context) => {
  if (creationValue(input, "build.order") === undefined) {
    const previous = equippedDc20CharacterSchema.safeParse(input);
    if (previous.success) return /** @type {OrderedCharacter} */ (previous.data);
    for (const issue of previous.error.issues) context.addIssue(issue);
    return z.NEVER;
  }
  const result = orderedDocument.safeParse(input);
  if (!result.success) {
    for (const issue of result.error.issues) context.addIssue(issue);
    return z.NEVER;
  }
  const character = result.data;
  const base = supportsDc20Order(character.build) ? dc20SpellWorkflow(character.build) : undefined;
  if (!base) {
    context.addIssue({
      code: "custom",
      path: ["build", "order"],
      message: "This class has no Cleric Order.",
    });
    return z.NEVER;
  }
  const workflow = withDc20Order(base, character.build);
  const issues = evaluateCreation(
    {
      ...workflow,
      sections: workflow.sections.filter(
        ({ id }) =>
          (id !== "spells" || character.build.spells !== undefined) &&
          (id !== "starting-equipment" || character.build.equipment !== undefined),
      ),
    },
    character.build,
  ).issues;
  for (const { path, message } of [...issues, ...dc20OrderIssues(character.build)])
    context.addIssue({ code: "custom", path: ["build", ...(path?.split(".") ?? [])], message });
  const sheet = evaluateSheet(dc20OrderedSheetDefinition, dc20OrderedSheetInputs(character));
  for (const [id, value] of Object.entries(character.state))
    if (!sheet.accepts(id, value))
      context.addIssue({
        code: "custom",
        path: ["state", id],
        message: `${sheet.resources[id]?.label ?? id} is outside the character’s limits.`,
      });
  return character;
});

/** @param {string} name @param {Record<string, unknown>} input @param {OrderedCharacter} [previous] */
export function makeOrderedDc20Character(name, input, previous) {
  if (!supportsDc20Order(input) || input.order === undefined) {
    const build = { ...input };
    delete build.order;
    const legacy = makeEquippedDc20Character(name, build, previous);
    return orderedDc20CharacterSchema.parse(legacy);
  }
  const build = orderedBuild.parse({ ...input, order: tidyDc20Order(input) });
  const draft = {
    id: previous?.id ?? globalThis.crypto.randomUUID(),
    name,
    system: /** @type {const} */ ("dc20"),
    edition: /** @type {const} */ ("0.10"),
    schemaVersion: /** @type {const} */ ("0.1.0"),
    build,
  };
  const newSheet = evaluateSheet(dc20OrderedSheetDefinition, dc20OrderedSheetInputs(draft));
  const priorSheet =
    previous && evaluateSheet(dc20OrderedSheetDefinition, dc20OrderedSheetInputs(previous));
  const manaChange = (newSheet.resources.mana?.max ?? 0) - (priorSheet?.resources.mana?.max ?? 0);
  const state = fitSheetResources(
    newSheet,
    previous && { ...previous.state, mana: previous.state.mana + manaChange },
  );
  return orderedDc20CharacterSchema.parse({ ...draft, state });
}
