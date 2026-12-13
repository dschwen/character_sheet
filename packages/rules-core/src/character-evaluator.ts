import { z } from "zod";
import { startEvaluation } from "./package-rules.js";

import type {
  CalculationTrace,
  JsonScalar,
  JsonValue,
  SourceReference,
} from "@dnd/calculation-trace";
import { characterDocumentSchema, type CharacterDocument } from "@dnd/character-model";
import { isEditionReferenceSpan, type AuthoringIr, type ContentEntity } from "@dnd/content-schema";
import type {
  ActionSummary,
  AttackSummary,
  CharacterEvaluation,
  D20BonusDice,
  D20TestSummary,
  DerivedValue,
  EvaluateCharacterInput,
  InventoryItemSummary,
  LoadedRulesPackage,
  ResourceInstance,
  SpellcastingSummary,
  SpellSummary,
  ValidationMessage,
} from "@dnd/rules-api";

const abilities = [
  "strength",
  "dexterity",
  "constitution",
  "intelligence",
  "wisdom",
  "charisma",
] as const;

const backgroundBodySchema = z
  .object({
    toolProficiencies: z.array(z.string().min(1)).default([]),
    abilityScoreOptions: z.array(z.enum(abilities)).length(3),
    abilityScoreIncreasePatterns: z.array(z.array(z.number().int().positive())),
    featId: z.string().min(1),
    skillProficiencies: z.array(z.string().min(1)),
  })
  .passthrough();
const speciesBodySchema = z
  .object({
    creatureType: z.string().min(1),
    sizeOptions: z.array(z.enum(["small", "medium", "large"])).min(1),
    walkingSpeed: z.number().int().positive(),
    longRestGrantsHeroicInspiration: z.boolean().default(false),
    skillProficiencyChoice: z
      .object({
        minimum: z.number().int().nonnegative(),
        maximum: z.number().int().nonnegative(),
        options: z.union([z.literal("any-skill"), z.array(z.string().min(1)).min(1)]),
      })
      .optional(),
    originFeatChoice: z
      .object({
        minimum: z.number().int().nonnegative(),
        maximum: z.number().int().nonnegative(),
        category: z.literal("origin"),
      })
      .optional(),
    darkvisionRange: z.number().int().positive().optional(),
    damageResistances: z.array(z.string().min(1)).default([]),
    hitPointMaximumPerCharacterLevel: z.number().int().nonnegative().default(0),
    carryingCapacitySizeCategoryBonus: z.number().int().nonnegative().default(0),
    d20RerollValues: z.array(z.number().int().min(1).max(20)).default([]),
    d20RerollSource: z.string().min(1).optional(),
    factGrants: z.record(z.union([z.boolean(), z.number(), z.string()])).default({}),
    choices: z
      .array(
        z
          .object({
            id: z.string().min(1),
            prompt: z.string().min(1),
            minimum: z.number().int().nonnegative(),
            maximum: z.number().int().nonnegative(),
            options: z.array(
              z
                .object({
                  id: z.string().min(1),
                  name: z.string().min(1),
                  summary: z.string().min(1).optional(),
                  damageType: z.string().min(1).optional(),
                  ability: z.enum(abilities).optional(),
                  darkvisionRange: z.number().int().positive().optional(),
                  walkingSpeed: z.number().int().positive().optional(),
                  spellChoiceId: z.string().min(1).optional(),
                  spellGrants: z
                    .array(
                      z
                        .object({
                          spellId: z.string().min(1),
                          minimumLevel: z.number().int().positive(),
                          freeCastResourceId: z.string().min(1).optional(),
                          freeCastMaximum: z
                            .union([z.number().int().positive(), z.literal("proficiency-bonus")])
                            .optional(),
                        })
                        .strict(),
                    )
                    .default([]),
                })
                .passthrough(),
            ),
          })
          .strict(),
      )
      .default([]),
    spellChoices: z
      .array(
        z
          .object({
            id: z.string().min(1),
            prompt: z.string().min(1),
            minimum: z.number().int().nonnegative(),
            maximum: z.number().int().nonnegative(),
            requiredWhen: z
              .object({ choiceId: z.string().min(1), optionId: z.string().min(1) })
              .strict(),
            spellListClassId: z.string().min(1),
            spellLevel: z.number().int().nonnegative(),
            defaultSpellId: z.string().min(1),
            changeOn: z.array(z.string().min(1)).default([]),
          })
          .strict(),
      )
      .default([]),
    spellcastingAbilityChoiceId: z.string().min(1).optional(),
    savingThrowAdvantages: z.array(z.enum(abilities)).default([]),
    resistanceFromChoiceId: z.string().min(1).optional(),
    conditionalRollEffects: z
      .array(
        z
          .object({
            testIds: z.union([z.literal("saving-throws"), z.array(z.string().min(1))]),
            kind: z.enum(["advantage", "disadvantage"]),
            situationalTag: z.string().min(1),
            source: z.string().min(1),
          })
          .strict(),
      )
      .default([]),
    resources: z
      .array(
        z
          .object({
            id: z.string().min(1),
            maximum: z.union([z.number().int().positive(), z.literal("proficiency-bonus")]),
            minimumLevel: z.number().int().positive().default(1),
            recharge: z.array(
              z
                .object({
                  event: z.enum(["short-rest", "long-rest", "initiative", "dawn", "manual"]),
                  amount: z.union([z.number().nonnegative(), z.literal("all")]),
                })
                .strict(),
            ),
          })
          .strict(),
      )
      .default([]),
    actions: z
      .array(
        z
          .object({
            id: z.string().min(1),
            actionEconomy: z.string().min(1),
            resourceId: z.string().min(1).optional(),
            spends: z.number().int().positive().optional(),
            minimumLevel: z.number().int().positive().default(1),
            requiredWhen: z
              .object({ choiceId: z.string().min(1), optionId: z.string().min(1) })
              .strict()
              .optional(),
            sense: z.string().min(1).optional(),
            range: z.number().int().positive().optional(),
            duration: z.string().min(1).optional(),
            requirement: z.string().min(1).optional(),
            effect: z.string().min(1).optional(),
            requiredCurrentHitPoints: z.number().int().nonnegative().optional(),
            temporaryHitPointsFact: z.string().min(1).optional(),
            minimumCurrentHitPoints: z.number().int().positive().optional(),
            damage: z
              .union([
                z
                  .object({
                    diceCount: z.number().int().positive(),
                    diceSize: z.number().int().positive(),
                    type: z.string().min(1),
                  })
                  .strict(),
                z
                  .object({
                    diceSize: z.number().int().positive(),
                    diceCountByLevel: z.record(z.string(), z.number().int().positive()),
                    typeFromChoiceId: z.string().min(1),
                  })
                  .strict(),
              ])
              .optional(),
            roll: z
              .object({
                diceCount: z.number().int().positive(),
                diceSize: z.number().int().positive(),
                label: z.string().min(1),
                bonusAbility: z.enum(abilities).optional(),
              })
              .strict()
              .optional(),
            savingThrow: z
              .object({
                ability: z.enum(abilities),
                difficultyClassAbility: z.enum(abilities),
              })
              .strict()
              .optional(),
            areaOptions: z.array(z.string().min(1)).optional(),
            halfDamageOnSave: z.boolean().optional(),
          })
          .passthrough(),
      )
      .default([]),
  })
  .passthrough();

const spellcastingProgressionRowSchema = z
  .object({
    level: z.number().int().min(1).max(20),
    cantrips: z.number().int().nonnegative(),
    preparedSpells: z.number().int().nonnegative(),
    spellSlots: z.record(z.coerce.number().int().min(1).max(9), z.number().int().nonnegative()),
    pactSlots: z.number().int().positive().optional(),
    pactSlotLevel: z.number().int().min(1).max(5).optional(),
  })
  .passthrough();
const spellcastingClassBodySchema = z
  .object({
    spellcastingAbility: z.enum(abilities),
    spellPreparation: z.enum(["spellbook", "full-list"]).default("spellbook"),
    spellcastingModel: z.enum(["standard", "pact-magic"]).default("standard"),
    slotRecharge: z.enum(["long-rest", "short-rest"]).default("long-rest"),
    spellbookStartingSpells: z.number().int().positive().optional(),
    spellbookSpellsPerLevel: z.number().int().positive().optional(),
    spellList: z.array(z.string().min(1)),
    alwaysPreparedSpells: z.record(z.array(z.string().min(1))).default({}),
    progression: z.array(spellcastingProgressionRowSchema),
  })
  .passthrough();
const spellBodySchema = z
  .object({
    level: z.number().int().min(0).max(9),
    school: z.string().min(1),
    classes: z.array(z.string().min(1)),
    ritual: z.boolean(),
    castingTime: z.string().min(1),
    range: z.string().min(1),
    duration: z.string().min(1),
    concentration: z.boolean(),
    attackType: z.enum(["melee", "ranged"]).nullable(),
    savingThrows: z.array(z.string().min(1)),
    damage: z
      .array(
        z.object({
          diceCount: z.number().int().positive(),
          diceSize: z.number().int().positive(),
          type: z.string().min(1),
        }),
      )
      .nullish()
      .transform((damage) => damage ?? []),
    hasHigherLevelEffect: z.boolean().default(false),
    healing: z
      .array(
        z.object({
          diceCount: z.number().int().positive(),
          diceSize: z.number().int().positive(),
          addSpellcastingModifier: z.boolean().default(false),
          dicePerSlotLevel: z.number().int().nonnegative().default(0),
        }),
      )
      .default([]),
    appliedStatuses: z
      .array(
        z
          .object({
            statusId: z.string().min(1),
            statusName: z.string().min(1),
            target: z.literal("target"),
          })
          .strict(),
      )
      .default([]),
  })
  .passthrough();
const tableBodySchema = z.object({ entries: z.record(z.number()) });

type SheetList<Key extends keyof CharacterEvaluation> = NonNullable<CharacterEvaluation[Key]>;

/** The sheet while the steps build it. A step may replace a part of it. */
interface EngineState {
  readonly facts: Record<string, JsonScalar>;
  readonly values: Record<string, DerivedValue>;
  readonly traces: Record<string, CalculationTrace>;
  readonly validations: ValidationMessage[];
  resources: ResourceInstance[];
  actions: ActionSummary[];
  resistances: string[];
  proficiencies: CharacterEvaluation["proficiencies"];
  d20Tests: Record<string, D20TestSummary>;
  inventory: InventoryItemSummary[];
  attacks: AttackSummary[];
  attackDamageRiders: SheetList<"attackDamageRiders">;
  spells: SpellSummary[];
  spellSlotRecoveries: SheetList<"spellSlotRecoveries">;
  spellProtections: SheetList<"spellProtections">;
  spellHealingEffects: SheetList<"spellHealingEffects">;
  savingThrowAuras: SheetList<"savingThrowAuras">;
  savingThrowDamageEffects: SheetList<"savingThrowDamageEffects">;
  movementCapabilities: SheetList<"movementCapabilities">;
  grappleBenefits: SheetList<"grappleBenefits">;
  coverageWarnings: SheetList<"coverageWarnings">;
  spellcasting?: SpellcastingSummary;
}

interface PackageIndex {
  readonly entities: Map<string, ContentEntity>;
  readonly authoringIr: AuthoringIr[];
  readonly tables: Record<string, Readonly<Record<string, JsonScalar>>>;
  /** Reads a definition of the package's rules for this character. */
  readonly read: (definition: string, args?: readonly unknown[]) => unknown;
}

interface OriginContext {
  readonly background?: ContentEntity;
  readonly backgroundBody?: z.infer<typeof backgroundBodySchema>;
  readonly species?: ContentEntity;
  readonly speciesBody?: z.infer<typeof speciesBodySchema>;
}

function addValidation(
  state: EngineState,
  code: string,
  message: string,
  paths: string[],
  severity: "error" | "warning" | "info" = "error",
): void {
  state.validations.push({
    id: `${code.toLowerCase()}-${String(state.validations.length + 1)}`,
    severity,
    code,
    message: { en: message },
    paths,
  });
}

function requireNumber(value: JsonScalar, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`${label} must evaluate to a finite number`);
  }
  return value;
}

function entitySourceReferences(entity: ContentEntity): SourceReference[] {
  return entity.source.map((source) => {
    // Edition-reference spans (ADR 0013) cite a book directly: they carry no pinned page or blocks,
    // so those stay absent instead of invented. Their quote hash still pins the record's own text.
    if (isEditionReferenceSpan(source)) {
      return { entityId: entity.id, sourceId: source.sourceId, quoteHash: source.quoteHash };
    }
    return {
      entityId: entity.id,
      sourceId: source.sourceId,
      page: source.page,
      ...(source.blocks === undefined ? {} : { blocks: source.blocks }),
      quoteHash: source.quoteHash,
    };
  });
}

function buildPackageIndex(
  packages: LoadedRulesPackage[],
  read: PackageIndex["read"],
): PackageIndex {
  const entities = new Map<string, ContentEntity>();
  const authoringIr: AuthoringIr[] = [];
  const tables: Record<string, Readonly<Record<string, JsonScalar>>> = {};
  for (const rulesPackage of packages) {
    for (const entity of rulesPackage.entities) {
      if (entities.has(entity.id)) {
        throw new Error(`Duplicate content entity ID: ${entity.id}`);
      }
      entities.set(entity.id, entity);
      if (entity.kind === "rule-table") {
        tables[entity.id] = tableBodySchema.parse(entity.body).entries;
      }
    }
    authoringIr.push(...(rulesPackage.authoringIr ?? []));
  }
  return { entities, authoringIr, tables, read };
}

function originContext({ read }: PackageIndex): OriginContext {
  const background = read("background") as ContentEntity | undefined;
  const species = read("species") as ContentEntity | undefined;
  return {
    ...(background && { background, backgroundBody: backgroundBodySchema.parse(background.body) }),
    ...(species && { species, speciesBody: speciesBodySchema.parse(species.body) }),
  };
}

function addMagicInitiateSpell(
  character: CharacterDocument,
  spellId: string,
  prepared: boolean,
  castingOption: NonNullable<SpellSummary["castingOptions"]>[number],
  index: PackageIndex,
  state: EngineState,
): void {
  const entity = index.entities.get(spellId);
  if (entity?.kind !== "spell") return;
  const body = spellBodySchema.parse(entity.body);
  const existing = state.spells.find((spell) => spell.id === spellId);
  if (existing !== undefined) {
    existing.prepared ||= prepared;
    existing.castingOptions = [
      ...(existing.castingOptions ?? []),
      ...((existing.castingOptions ?? []).some(
        (option) => option.sourceId === castingOption.sourceId,
      )
        ? []
        : [castingOption]),
    ];
    return;
  }
  const cantripDamageMultiplier =
    body.level !== 0
      ? 1
      : character.build.levels.length >= 17
        ? 4
        : character.build.levels.length >= 11
          ? 3
          : character.build.levels.length >= 5
            ? 2
            : 1;
  state.spells.push({
    id: spellId,
    ...(body.automationLevel === "display-only" ? { effectsRequireReview: true } : {}),
    name: entity.name.en ?? spellId,
    level: body.level,
    school: body.school,
    prepared,
    ritual: body.ritual,
    concentration: body.concentration,
    castingTime: body.castingTime,
    range: body.range,
    duration: body.duration,
    ...(body.attackType === null ? {} : { attackType: body.attackType }),
    savingThrows: body.savingThrows,
    damage: body.damage.map((damage) => ({
      ...damage,
      diceCount: damage.diceCount * cantripDamageMultiplier,
    })),
    hasHigherLevelEffect: body.hasHigherLevelEffect,
    healing: body.healing,
    appliedStatuses: body.appliedStatuses,
    sources: entitySourceReferences(entity),
    castingOptions: [castingOption],
  });
}

// Mirrors the engine's Proficiency Bonus expression (evaluateProficiency) for an earlier level,
// used to bound the feat's spell count: equal to the bonus when taken, plus optional additions.

// 2014-variant evaluation: one chosen class spell list; a book of exactly initialSpellCount
// level-maximumInitialSpellLevel Ritual spells from that list; and an optional research record
// adding further Ritual spells from the same list at spell levels up to half the character's
// level, rounded up. The chosen class's spellcasting ability casts the book; grants are not
// prepared — they carry a free-at-will casting option that ritual casting requests use without
// expending a slot or a resource (docs/rules-engine/ritual-caster-2014.md).

function evaluateSpeciesTraits(
  character: CharacterDocument,
  origins: OriginContext,
  index: PackageIndex,
  state: EngineState,
): void {
  const species = origins.species;
  const body = origins.speciesBody;
  if (species === undefined || body === undefined) return;
  const sources = entitySourceReferences(species);
  if (body.darkvisionRange !== undefined) {
    const traceId = "sense.darkvision.range";
    state.facts[traceId] = body.darkvisionRange;
    state.values[traceId] = { value: body.darkvisionRange, traceId };
    state.traces[traceId] = {
      id: traceId,
      result: body.darkvisionRange,
      nodes: [
        {
          id: `${traceId}.species`,
          operation: "grant-sense-range",
          inputs: [species.id],
          output: body.darkvisionRange,
          label: species.name.en ?? species.id,
        },
      ],
      sourceReferences: sources,
    };
  }
  body.damageResistances.forEach((damageType) => {
    state.resistances.push(damageType);
  });
  if (body.carryingCapacitySizeCategoryBonus > 0) {
    const traceId = "species.carryingCapacitySizeCategoryBonus";
    state.facts[traceId] = body.carryingCapacitySizeCategoryBonus;
    state.values[traceId] = { value: body.carryingCapacitySizeCategoryBonus, traceId };
    state.traces[traceId] = {
      id: traceId,
      result: body.carryingCapacitySizeCategoryBonus,
      nodes: [
        {
          id: `${traceId}.species`,
          operation: "increase-carrying-capacity-size-category",
          inputs: [species.id],
          output: body.carryingCapacitySizeCategoryBonus,
        },
      ],
      sourceReferences: sources,
    };
  }
  for (const [factId, value] of Object.entries(body.factGrants)) {
    state.facts[factId] = value;
    if (typeof value === "number") {
      state.values[factId] = { value, traceId: factId };
    }
    state.traces[factId] = {
      id: factId,
      result: value,
      nodes: [
        {
          id: `${factId}.species`,
          operation: "grant-species-fact",
          inputs: [species.id],
          output: value,
        },
      ],
      sourceReferences: sources,
    };
  }
  const selectedSpeciesOptions = new Map<
    string,
    z.infer<typeof speciesBodySchema>["choices"][number]["options"][number]
  >();
  for (const choice of body.choices) {
    const recorded = character.build.choices.filter(
      (selection) => selection.choiceId === choice.id,
    );
    const optionIds = recorded[0]?.optionIds ?? [];
    if (
      recorded.length !== 1 ||
      optionIds.length < choice.minimum ||
      optionIds.length > choice.maximum ||
      new Set(optionIds).size !== optionIds.length
    ) {
      addValidation(
        state,
        "SPECIES_CHOICE_COUNT_INVALID",
        `${species.name.en ?? species.id} requires ${String(choice.minimum)} selection for ${choice.prompt}.`,
        ["build.choices"],
      );
    }
    for (const optionId of optionIds) {
      const option = choice.options.find((candidate) => candidate.id === optionId);
      if (option === undefined) {
        addValidation(
          state,
          "SPECIES_CHOICE_OPTION_INVALID",
          `${optionId} is not available for ${choice.prompt}.`,
          ["build.choices"],
        );
      } else {
        selectedSpeciesOptions.set(choice.id, option);
      }
    }
  }
  if (body.resistanceFromChoiceId !== undefined) {
    const damageType = selectedSpeciesOptions.get(body.resistanceFromChoiceId)?.damageType;
    if (damageType !== undefined) state.resistances.push(damageType);
  }
  const proficiencyBonus = requireNumber(state.facts.proficiencyBonus ?? null, "Proficiency Bonus");
  const characterLevel = character.build.levels.length;
  const selectedDarkvisionRange = [...selectedSpeciesOptions.values()].find(
    (option) => option.darkvisionRange !== undefined,
  )?.darkvisionRange;
  if (selectedDarkvisionRange !== undefined) {
    const traceId = "sense.darkvision.range";
    state.facts[traceId] = selectedDarkvisionRange;
    state.values[traceId] = { value: selectedDarkvisionRange, traceId };
    state.traces[traceId] = {
      id: traceId,
      result: selectedDarkvisionRange,
      nodes: [
        {
          id: `${traceId}.species-choice`,
          operation: "grant-lineage-sense-range",
          inputs: [species.id],
          output: selectedDarkvisionRange,
        },
      ],
      sourceReferences: sources,
    };
  }

  const selectedSpellIds: string[] = [];
  for (const choice of body.spellChoices) {
    const active =
      selectedSpeciesOptions.get(choice.requiredWhen.choiceId)?.id === choice.requiredWhen.optionId;
    const recorded = character.build.choices.filter(
      (selection) => selection.choiceId === choice.id,
    );
    if (!active) {
      if (recorded.length > 0) {
        addValidation(
          state,
          "INACTIVE_SPECIES_SPELL_CHOICE",
          `${choice.prompt} is not available for the selected species option.`,
          ["build.choices"],
        );
      }
      continue;
    }
    const optionIds = recorded[0]?.optionIds ?? [];
    if (
      recorded.length !== 1 ||
      optionIds.length < choice.minimum ||
      optionIds.length > choice.maximum ||
      new Set(optionIds).size !== optionIds.length
    ) {
      addValidation(
        state,
        "SPECIES_SPELL_CHOICE_COUNT_INVALID",
        `${species.name.en ?? species.id} requires ${String(choice.minimum)} selection for ${choice.prompt}.`,
        ["build.choices"],
      );
    }
    const listClass = index.entities.get(choice.spellListClassId);
    const spellList =
      listClass?.kind === "class"
        ? new Set(spellcastingClassBodySchema.parse(listClass.body).spellList)
        : new Set<string>();
    for (const spellId of optionIds) {
      const spell = index.entities.get(spellId);
      if (
        spell?.kind !== "spell" ||
        !spellList.has(spellId) ||
        spellBodySchema.parse(spell.body).level !== choice.spellLevel
      ) {
        addValidation(
          state,
          "SPECIES_SPELL_CHOICE_INVALID",
          `${spellId} is not an available level ${String(choice.spellLevel)} spell for ${choice.prompt}.`,
          ["build.choices"],
        );
      } else {
        selectedSpellIds.push(spellId);
      }
    }
  }

  const spellGrants = [...selectedSpeciesOptions.values()].flatMap((option) =>
    option.spellGrants.filter((grant) => grant.minimumLevel <= characterLevel),
  );
  if (spellGrants.length > 0 || selectedSpellIds.length > 0) {
    const ability =
      body.spellcastingAbilityChoiceId === undefined
        ? undefined
        : selectedSpeciesOptions.get(body.spellcastingAbilityChoiceId)?.ability;
    if (ability === undefined) {
      addValidation(
        state,
        "SPECIES_SPELLCASTING_ABILITY_INVALID",
        `${species.name.en ?? species.id} requires a spellcasting ability choice.`,
        ["build.choices"],
      );
    } else {
      const abilityModifier = requireNumber(
        state.facts[`ability.${ability}.modifier`] ?? null,
        `${species.name.en ?? species.id} spellcasting ability modifier`,
      );
      const attackBonus = abilityModifier + proficiencyBonus;
      const saveDifficultyClass = 8 + abilityModifier + proficiencyBonus;
      const attackTraceId = `spellcasting.${species.id}.attackBonus`;
      const saveTraceId = `spellcasting.${species.id}.saveDifficultyClass`;
      for (const [traceId, result, operation, inputs] of [
        [
          attackTraceId,
          attackBonus,
          "add-ability-and-proficiency",
          [abilityModifier, proficiencyBonus],
        ],
        [
          saveTraceId,
          saveDifficultyClass,
          "add-spell-save-base-ability-and-proficiency",
          [8, abilityModifier, proficiencyBonus],
        ],
      ] as const) {
        state.facts[traceId] = result;
        state.values[traceId] = { value: result, traceId };
        state.traces[traceId] = {
          id: traceId,
          result,
          nodes: [{ id: `${traceId}.sum`, operation, inputs: [...inputs], output: result }],
          sourceReferences: sources,
        };
      }
      const baseCastingOption = {
        sourceId: species.id,
        ability,
        attackBonus,
        saveDifficultyClass,
        attackTraceId,
        saveTraceId,
      };
      selectedSpellIds.forEach((spellId) => {
        addMagicInitiateSpell(character, spellId, false, baseCastingOption, index, state);
      });
      for (const grant of spellGrants) {
        let castingOption: NonNullable<SpellSummary["castingOptions"]>[number] = baseCastingOption;
        if (grant.freeCastResourceId !== undefined) {
          const resourceId = grant.freeCastResourceId;
          const maximum =
            grant.freeCastMaximum === "proficiency-bonus"
              ? proficiencyBonus
              : (grant.freeCastMaximum ?? 1);
          const expended = character.state.expendedResources[resourceId] ?? 0;
          const current = Math.max(0, maximum - expended);
          const maximumTraceId = `${resourceId}.maximum`;
          const currentTraceId = `${resourceId}.current`;
          if (expended > maximum) {
            addValidation(
              state,
              "RESOURCE_EXPENDED_ABOVE_MAXIMUM",
              `Expended ${resourceId} uses exceed its maximum.`,
              [`state.expendedResources.${resourceId}`],
            );
          }
          state.resources.push({
            id: resourceId,
            maximum,
            expended,
            current,
            recharge: [{ event: "long-rest", amount: "all" }],
            traceId: currentTraceId,
          });
          state.facts[maximumTraceId] = maximum;
          state.facts[currentTraceId] = current;
          state.values[maximumTraceId] = { value: maximum, traceId: maximumTraceId };
          state.values[currentTraceId] = { value: current, traceId: currentTraceId };
          state.traces[maximumTraceId] = {
            id: maximumTraceId,
            result: maximum,
            nodes: [
              {
                id: `${maximumTraceId}.species-spell`,
                operation: "grant-free-species-spell-cast",
                inputs: [species.id, grant.spellId],
                output: maximum,
              },
            ],
            sourceReferences: sources,
          };
          state.traces[currentTraceId] = {
            id: currentTraceId,
            result: current,
            nodes: [
              {
                id: `${currentTraceId}.subtract`,
                operation: "subtract-expended",
                inputs: [maximum, expended],
                output: current,
              },
            ],
            sourceReferences: sources,
          };
          castingOption = {
            ...baseCastingOption,
            freeCastResourceId: resourceId,
            freeCastAvailable: current > 0,
          };
        }
        addMagicInitiateSpell(
          character,
          grant.spellId,
          grant.freeCastResourceId !== undefined,
          castingOption,
          index,
          state,
        );
      }
      state.spells.sort(
        (left, right) => left.level - right.level || left.name.localeCompare(right.name),
      );
    }
  }
  for (const resource of body.resources) {
    if (resource.minimumLevel > characterLevel) continue;
    const maximum = resource.maximum === "proficiency-bonus" ? proficiencyBonus : resource.maximum;
    const expended = character.state.expendedResources[resource.id] ?? 0;
    const current = Math.max(0, maximum - expended);
    const maximumTraceId = `${resource.id}.maximum`;
    const traceId = `${resource.id}.current`;
    if (expended > maximum) {
      addValidation(
        state,
        "RESOURCE_EXPENDED_ABOVE_MAXIMUM",
        `Expended ${resource.id} uses exceed its maximum.`,
        [`state.expendedResources.${resource.id}`],
      );
    }
    state.resources.push({
      id: resource.id,
      maximum,
      expended,
      current,
      recharge: resource.recharge,
      traceId,
    });
    state.facts[maximumTraceId] = maximum;
    state.facts[traceId] = current;
    state.values[maximumTraceId] = { value: maximum, traceId: maximumTraceId };
    state.values[traceId] = { value: current, traceId };
    state.traces[maximumTraceId] = {
      id: maximumTraceId,
      result: maximum,
      nodes: [
        {
          id: `${maximumTraceId}.species`,
          operation:
            resource.maximum === "proficiency-bonus"
              ? "use-proficiency-bonus"
              : "grant-species-resource",
          inputs: [resource.maximum],
          output: maximum,
        },
      ],
      sourceReferences: sources,
    };
    state.traces[traceId] = {
      id: traceId,
      result: current,
      nodes: [
        {
          id: `${traceId}.subtract`,
          operation: "subtract-expended",
          inputs: [maximum, expended],
          output: current,
        },
      ],
      sourceReferences: sources,
    };
  }
  for (const action of body.actions) {
    if (action.minimumLevel > characterLevel) continue;
    if (
      action.requiredWhen !== undefined &&
      selectedSpeciesOptions.get(action.requiredWhen.choiceId)?.id !== action.requiredWhen.optionId
    ) {
      continue;
    }
    const resource =
      action.resourceId === undefined
        ? undefined
        : state.resources.find((candidate) => candidate.id === action.resourceId);
    const resourceAvailable =
      action.resourceId === undefined ||
      (resource !== undefined && resource.current >= (action.spends ?? 0));
    const stateAvailable =
      action.requiredCurrentHitPoints === undefined ||
      character.state.currentHitPoints === action.requiredCurrentHitPoints;
    const available = resourceAvailable && stateAvailable;
    const traceId = `${action.id}.available`;
    const actionParameters: Record<string, JsonValue> = {
      ...(action.resourceId === undefined ? {} : { resourceId: action.resourceId }),
      ...(action.spends === undefined ? {} : { spends: action.spends }),
      ...(action.effect === undefined ? {} : { effect: action.effect }),
      ...(action.requirement === undefined ? {} : { requirement: action.requirement }),
      ...(action.minimumCurrentHitPoints === undefined
        ? {}
        : { minimumCurrentHitPoints: action.minimumCurrentHitPoints }),
      ...(action.areaOptions === undefined ? {} : { areaOptions: action.areaOptions }),
      ...(action.halfDamageOnSave === undefined
        ? {}
        : { halfDamageOnSave: action.halfDamageOnSave }),
    };
    if (action.sense !== undefined) {
      actionParameters.effect = `${action.sense}${action.range === undefined ? "" : ` ${String(action.range)} feet`}${action.duration === undefined ? "" : ` for ${action.duration}`}`;
    } else if (action.effect !== undefined && action.duration !== undefined) {
      actionParameters.effect = `${action.effect} for ${action.duration}`;
    }
    if (action.damage !== undefined) {
      const diceCount =
        "diceCount" in action.damage
          ? action.damage.diceCount
          : Object.entries(action.damage.diceCountByLevel)
              .filter(([level]) => Number(level) <= characterLevel)
              .sort(([left], [right]) => Number(right) - Number(left))[0]?.[1];
      const damageType =
        "type" in action.damage
          ? action.damage.type
          : selectedSpeciesOptions.get(action.damage.typeFromChoiceId)?.damageType;
      if (diceCount !== undefined && damageType !== undefined) {
        actionParameters.damage = {
          diceCount,
          diceSize: action.damage.diceSize,
          type: damageType,
        };
      }
    }
    if (action.roll !== undefined) {
      const modifier =
        action.roll.bonusAbility === undefined
          ? 0
          : requireNumber(
              state.facts[`ability.${action.roll.bonusAbility}.modifier`] ?? null,
              `${action.id} roll ability modifier`,
            );
      actionParameters.roll = {
        diceCount: action.roll.diceCount,
        diceSize: action.roll.diceSize,
        label: action.roll.label,
        modifier,
      };
    }
    if (action.temporaryHitPointsFact !== undefined) {
      actionParameters.temporaryHitPoints = requireNumber(
        state.facts[action.temporaryHitPointsFact] ?? null,
        `${action.id} Temporary Hit Points`,
      );
    }
    if (action.savingThrow !== undefined) {
      const abilityModifier = requireNumber(
        state.facts[`ability.${action.savingThrow.difficultyClassAbility}.modifier`] ?? null,
        `${action.id} difficulty class ability modifier`,
      );
      const difficultyClass = 8 + abilityModifier + proficiencyBonus;
      const saveTraceId = `${action.id}.saveDifficultyClass`;
      actionParameters.savingThrow = {
        ability: action.savingThrow.ability,
        difficultyClass,
        traceId: saveTraceId,
      };
      state.facts[saveTraceId] = difficultyClass;
      state.values[saveTraceId] = { value: difficultyClass, traceId: saveTraceId };
      state.traces[saveTraceId] = {
        id: saveTraceId,
        result: difficultyClass,
        nodes: [
          {
            id: `${saveTraceId}.sum`,
            operation: "add-save-base-ability-and-proficiency",
            inputs: [8, abilityModifier, proficiencyBonus],
            output: difficultyClass,
          },
        ],
        sourceReferences: sources,
      };
    }
    state.actions.push({
      id: action.id,
      available,
      reasons: available
        ? []
        : [
            ...(resourceAvailable || action.resourceId === undefined
              ? []
              : [`${action.resourceId} has no uses remaining.`]),
            ...(stateAvailable
              ? []
              : [`Current Hit Points must be ${String(action.requiredCurrentHitPoints)}.`]),
          ],
      actionEconomy: action.actionEconomy,
      parameters: actionParameters,
      traceId,
    });
    state.traces[traceId] = {
      id: traceId,
      result: available,
      nodes: [
        {
          id: `${traceId}.${action.resourceId === undefined ? "grant" : "resource"}`,
          operation:
            action.resourceId === undefined ? "grant-species-action" : "resource-availability",
          inputs: [
            ...(action.resourceId === undefined
              ? [species.id]
              : [resource?.current ?? 0, action.spends ?? 0]),
            ...(action.requiredCurrentHitPoints === undefined
              ? []
              : [character.state.currentHitPoints, action.requiredCurrentHitPoints]),
          ],
          output: available,
        },
      ],
      sourceReferences: sources,
    };
    state.facts[traceId] = available;
  }
}

export function evaluateCharacter(input: EvaluateCharacterInput): CharacterEvaluation {
  const character = characterDocumentSchema.parse(input.character);
  const state: EngineState = {
    facts: {},
    values: {},
    traces: {},
    validations: [],
    resources: [],
    actions: [],
    resistances: [],
    proficiencies: { savingThrows: {}, skills: {} },
    d20Tests: {},
    inventory: [],
    attacks: [],
    attackDamageRiders: [],
    spells: [],
    spellSlotRecoveries: [],
    spellProtections: [],
    spellHealingEffects: [],
    savingThrowAuras: [],
    savingThrowDamageEffects: [],
    movementCapabilities: [],
    grappleBenefits: [],
    coverageWarnings: [],
  };
  const { run, read } = startEvaluation({ ...input, character }, state);
  const index = buildPackageIndex(input.packages, read);
  run("packagePins");
  run("origins");
  run("progression");
  run("advancementFeats");
  run("featureOptions");
  const origins = originContext(index);
  run("characterFacts");
  run("effects");
  const classLevels = new Map<string, number>();
  for (const { classId } of character.build.levels)
    classLevels.set(classId, (classLevels.get(classId) ?? 0) + 1);
  run("conditions");
  run("abilities");
  run("equipment");
  run("statusResistances");
  run("walkingSpeed");
  run("ruleSpeeds");
  run("statusMovement");
  run("statusActions");
  run("savingThrowAuras");
  run("ruleRolls");
  run("proficiencyChoices");
  run("d20Tests");
  run("hitPoints");
  run("spellcasting");
  run("elementalAffinity");
  run("featSpellcasting");
  evaluateSpeciesTraits(character, origins, index, state);
  run("resources");
  run("spellRecovery");
  run("armorClass");
  run("ruleActions");
  run("attackRules");
  run("weaponMasteries");
  run("weaponAttacks");
  run("unarmedStrike");
  run("unarmedDamage");
  run("conditionMovement");
  run("conditionEffects");
  run("grappleBenefits");
  run("attackOptions");
  run("spellcastingStatuses");
  run("conditionAttackModifiers");
  run("spellAttackSources");
  run("optionDamage");
  run("dieMinimums");
  run("actionEnhancements");
  run("movementCapabilities");
  run("concentration");
  run("characterState");
  run("savingThrowDamage");
  run("spellBenefits");
  run("coverage");
  const { grappleBenefits, resistances, spellcasting, ...sheet } = state;
  return {
    ...sheet,
    ...(grappleBenefits.length === 0 ? {} : { grappleBenefits }),
    ...(spellcasting === undefined ? {} : { spellcasting }),
    attackRollBonusDice: read("attackBonusDice") as D20BonusDice[],
    resistances: [...new Set(resistances)].sort(),
  };
}
