import { z } from "zod";
import { resolveToolGrants } from "./build-choices.js";
import { preparedSpellLists } from "./spell-preparation.js";
import { startEvaluation } from "./package-rules.js";
import {
  healingPotionSchema,
  magicItemPowerSchema,
  timedMagicItemPowerSchema,
} from "./magic-item-power.js";

import type {
  CalculationTrace,
  JsonScalar,
  JsonValue,
  SourceReference,
  TraceNode,
} from "@dnd/calculation-trace";
import {
  characterDocumentSchema,
  type CharacterDocument,
  type CharacterLevel,
} from "@dnd/character-model";
import {
  classFeatureChoiceSchema,
  featureAutomationBodySchema,
  isEditionReferenceSpan,
  savingThrowAuraRecipientSchema,
  featureChoiceEnabled,
  toolBodySchema,
  type AuthoringIr,
  type ContentEntity,
  type DraftRule,
  type Expr,
  type Predicate,
} from "@dnd/content-schema";
import type {
  ActionSummary,
  AttackSummary,
  CharacterEvaluation,
  D20BonusDice,
  D20RollEffect,
  D20TestSummary,
  DerivedValue,
  EvaluateCharacterInput,
  InventoryItemSummary,
  LoadedRulesPackage,
  ProficiencyEntry,
  ProficiencyLevel,
  ResourceInstance,
  SpellcastingSummary,
  SpellSummary,
  ValidationMessage,
} from "@dnd/rules-api";

import { proficiencyContribution, resolveProficiencyLevel, resolveRollMode } from "./d20.js";
import { ExpressionEvaluator } from "./evaluator.js";

const abilities = [
  "strength",
  "dexterity",
  "constitution",
  "intelligence",
  "wisdom",
  "charisma",
] as const;

type Ability = (typeof abilities)[number];

const skillDefinitions = [
  { id: "acrobatics", ability: "dexterity" },
  { id: "animal-handling", ability: "wisdom" },
  { id: "arcana", ability: "intelligence" },
  { id: "athletics", ability: "strength" },
  { id: "deception", ability: "charisma" },
  { id: "history", ability: "intelligence" },
  { id: "insight", ability: "wisdom" },
  { id: "intimidation", ability: "charisma" },
  { id: "investigation", ability: "intelligence" },
  { id: "medicine", ability: "wisdom" },
  { id: "nature", ability: "intelligence" },
  { id: "perception", ability: "wisdom" },
  { id: "performance", ability: "charisma" },
  { id: "persuasion", ability: "charisma" },
  { id: "religion", ability: "intelligence" },
  { id: "sleight-of-hand", ability: "dexterity" },
  { id: "stealth", ability: "dexterity" },
  { id: "survival", ability: "wisdom" },
] as const satisfies readonly { id: string; ability: Ability }[];

const skillEntityPrefix = "srd521.skill.";

const d20RollEffectBodySchema = z
  .object({
    scope: z.enum(["ability-checks", "attack-rolls", "initiative", "saving-throw"]),
    ability: z.enum(abilities).optional(),
    kind: z.enum(["advantage", "disadvantage"]),
  })
  .strict();

const d20BonusDiceBodySchema = z
  .object({
    scope: z.enum(["ability-checks", "attack-rolls", "initiative", "saving-throw"]),
    ability: z.enum(abilities).optional(),
    diceCount: z.number().int().positive(),
    diceSize: z.number().int().min(2),
    selection: z.literal("skill").optional(),
  })
  .strict();

const statusBodySchema = z
  .object({
    description: z.string(),
    sourceSpellId: z.string().optional(),
    sourceFeatureId: z.string().optional(),
    spellcastingEnhancement: z
      .object({
        castingClassId: z.string().min(1),
        saveDifficultyClassBonus: z.number().int(),
        attackRollAdvantage: z.boolean(),
      })
      .strict()
      .optional(),
    savingThrowAuraRecipient: savingThrowAuraRecipientSchema.optional(),
    duration: z.string(),
    concentration: z.boolean(),
    speedBonus: z.number().optional(),
    speedMultiplier: z.number().positive().optional(),
    speedOverrides: z.record(z.string(), z.number().nonnegative()).default({}),
    speedMaximum: z.number().nonnegative().optional(),
    grantsConditions: z.array(z.string()).default([]),
    armorClassBonus: z.number().int().optional(),
    armorClassMinimum: z.number().int().optional(),
    abilityCheckAdvantageChoices: z.array(z.enum(abilities)).default([]),
    damageResistanceChoices: z.array(z.string().min(1)).default([]),
    damageResistances: z.array(z.string().min(1)).default([]),
    savingThrowBonus: z.number().int().optional(),
    armorClassCandidate: z
      .object({
        base: z.number().int(),
        ability: z.enum(abilities),
        requiresUnarmored: z.boolean().default(false),
      })
      .strict()
      .optional(),
    d20RollEffects: z.array(d20RollEffectBodySchema).default([]),
    d20BonusDice: z.array(d20BonusDiceBodySchema).default([]),
    d20Modifiers: z
      .array(
        z
          .object({
            target: z.string().min(1),
            bonus: z.number(),
          })
          .strict(),
      )
      .default([]),
    factGrants: z.record(z.union([z.boolean(), z.number(), z.string()])).default({}),
    hitPointBonus: z
      .object({
        base: z.number().int(),
        minimumSelection: z.number().int(),
        maximumSelection: z.number().int(),
        perSelectedLevel: z.number().int(),
      })
      .strict()
      .optional(),
    conditionImmunities: z.array(z.string()).default([]),
    turnStartTemporaryHitPoints: z
      .object({
        selectionLabel: z.string().min(1),
        minimum: z.number().int().nonnegative(),
        maximum: z.number().int().nonnegative(),
      })
      .strict()
      .optional(),
    grantedAction: z
      .object({
        id: z.string().min(1),
        name: z.string().min(1),
        actionEconomy: z.string().min(1),
        area: z.string().min(1),
        savingThrowAbility: z.enum(abilities),
        difficultyClassParameter: z.string().min(1),
        damage: z
          .object({
            diceCount: z.number().int().positive(),
            diceSize: z.number().int().min(2),
            minimumSlotLevel: z.number().int().positive(),
            maximumSlotLevel: z.number().int().positive(),
            dicePerSlotLevel: z.number().int().nonnegative(),
            types: z.array(z.string().min(1)).min(1),
          })
          .strict(),
      })
      .strict()
      .optional(),
  })
  .passthrough();

type StatusBody = z.infer<typeof statusBodySchema>;

const magicEquipmentBodySchema = statusBodySchema.extend({
  duration: z.string().default("While equipped"),
  concentration: z.boolean().default(false),
  requiresAttunement: z.boolean().default(false),
  wearSlot: z.string().optional(),
  power: magicItemPowerSchema.optional(),
  healingPotion: healingPotionSchema.optional(),
  statusPotionId: z.string().min(1).optional(),
  timedPower: timedMagicItemPowerSchema.optional(),
});

interface ActiveStatus {
  readonly entity: ContentEntity;
  readonly body: StatusBody;
}

const classBodySchema = z
  .object({
    toolProficiencies: z.array(z.string().min(1)).default([]),
    hitPointDie: z.number().int().positive(),
    savingThrowProficiencies: z.array(z.enum(abilities)).default([]),
    weaponProficiencies: z.array(z.enum(["simple", "martial"])).default([]),
    weaponMasteryChoice: z
      .object({
        categories: z.array(z.enum(["simple", "martial"])),
        attackTypes: z.array(z.enum(["melee", "ranged"])),
        conditionalCategories: z
          .array(
            z
              .object({
                category: z.enum(["simple", "martial"]),
                attackType: z.enum(["melee", "ranged"]),
                requiredProperties: z.array(z.string()),
              })
              .strict(),
          )
          .default([]),
      })
      .strict()
      .optional(),
    conditionalWeaponProficiencies: z
      .array(
        z
          .object({
            category: z.enum(["simple", "martial"]),
            attackType: z.enum(["melee", "ranged"]),
            requiredProperties: z.array(z.string()),
          })
          .strict(),
      )
      .default([]),
    armorTraining: z.array(z.enum(["light", "medium", "heavy", "shield"])).default([]),
    skillProficiencyChoice: z
      .object({
        minimum: z.number().int().min(0),
        maximum: z.number().int().min(0),
        options: z.array(z.string()),
        countByLevel: z.record(z.string(), z.number().int().nonnegative()).optional(),
      })
      .optional(),
    progression: z.array(
      z.object({
        level: z.number().int().min(1).max(20),
        weaponMastery: z.number().int().min(0).optional(),
        martialArtsDie: z
          .object({
            diceCount: z.number().int().positive(),
            diceSize: z.number().int().positive(),
          })
          .strict()
          .optional(),
        focusPoints: z.number().int().nonnegative().optional(),
        unarmoredMovement: z.number().int().nonnegative().optional(),
        walkingSpeedBonus: z.number().int().nonnegative().optional(),
        sneakAttack: z
          .object({
            diceCount: z.number().int().positive(),
            diceSize: z.number().int().positive(),
          })
          .strict()
          .optional(),
        features: z.array(
          z.object({
            name: z.string(),
            entityId: z.string().nullable(),
          }),
        ),
      }),
    ),
    featureSaveAbility: z.enum(abilities).optional(),
    martialArts: z
      .object({
        ability: z.enum(abilities),
        grappleSave: z
          .object({ ability: z.enum(abilities), sourceFeatureId: z.string().min(1) })
          .strict()
          .optional(),
        monkWeapon: z
          .object({
            attackType: z.enum(["melee", "ranged"]),
            categories: z.array(z.enum(["simple", "martial"])),
            conditionalCategories: z.array(
              z
                .object({
                  category: z.enum(["simple", "martial"]),
                  requiredProperties: z.array(z.string()),
                })
                .strict(),
            ),
          })
          .strict(),
      })
      .strict()
      .optional(),
  })
  .passthrough();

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
const featBodySchema = z
  .object({
    category: z.string().min(1),
    repeatable: z.boolean().default(false),
    // A prerequisite block may state ability minimums only: that is the whole of some editions'
    // feat prerequisites (e.g. the 2014-style Ritual Caster record), so the level floor is
    // optional and treated as 0 (no level gate) when absent.
    prerequisite: z
      .object({
        minimumCharacterLevel: z.number().int().positive().optional(),
        anyAbilityScoreMinimums: z
          .array(
            z.object({
              ability: z.enum(abilities),
              minimum: z.number().int().positive(),
            }),
          )
          .optional(),
      })
      .optional(),
    abilityScoreIncreasePatterns: z.array(z.array(z.number().int().positive())).optional(),
    abilityScoreIncreaseAbilities: z.array(z.enum(abilities)).optional(),
    maximumAbilityScore: z.number().int().positive().optional(),
    proficiencyChoice: z
      .object({
        minimum: z.number().int().nonnegative(),
        maximum: z.number().int().nonnegative(),
        categories: z.array(z.enum(["skill", "tool"])),
      })
      .optional(),
  })
  .passthrough();
const elementalAffinityOptionBodySchema = z
  .object({
    choiceId: z.literal("srd521.choice.sorcerer.draconic.elemental-affinity"),
    damageType: z.enum(["acid", "cold", "fire", "lightning", "poison"]),
  })
  .passthrough();
const magicInitiateFeatBodySchema = z
  .object({
    category: z.literal("origin"),
    spellListClassId: z.string().min(1),
    spellcastingAbilityChoice: z.array(z.enum(abilities)).min(1),
    cantripChoice: z
      .object({
        minimum: z.number().int().nonnegative(),
        maximum: z.number().int().nonnegative(),
      })
      .strict(),
    levelOneSpellChoice: z
      .object({
        minimum: z.number().int().nonnegative(),
        maximum: z.number().int().nonnegative(),
      })
      .strict(),
    freeCastRecharge: z.literal("long-rest"),
    spellChange: z
      .object({
        event: z.literal("level-up"),
        replacementMaximum: z.number().int().nonnegative(),
        sameLevel: z.boolean().default(true),
      })
      .strict(),
  })
  .passthrough();
// 2024-variant Ritual Caster (out-of-SRD edition reference; docs/adr/0013): its always-prepared
// level 1 Ritual spell count tracks the character's Proficiency Bonus, and its spellcasting
// ability is the ability the feat increases. The two variants have distinct bodies and distinct
// semantics; the 2014 record parses only the schema below it, never this one.
const ritualCasterFeatBodySchema = z
  .object({
    category: z.literal("general"),
    abilityScoreIncreaseAbilities: z.array(z.enum(abilities)).min(1),
    ritualCaster: z
      .object({
        edition: z.literal("2024"),
        requiredSpellTag: z.literal("ritual"),
        maximumSpellLevel: z.number().int().positive(),
        spellListSource: z.literal("all"),
        spellCountSource: z.literal("proficiency-bonus"),
        growsWithProficiencyBonus: z.literal(true),
        castingAbilitySource: z.literal("feat-increased-ability"),
        quickRitualRecharge: z.literal("long-rest"),
      })
      .strict(),
  })
  .passthrough();
// 2014-variant Ritual Caster: choose one class spell list; the ritual book starts with exactly
// two level 1 Ritual spells from that list, and research may extend it with further Ritual spells
// from the same list up to half the character's level, rounded up (the recorded owner policy —
// printed 2014 renderings diverge; see docs/extraction/edition-references.md).
const ritualCaster2014FeatBodySchema = z
  .object({
    category: z.literal("general"),
    ritualCaster: z
      .object({
        edition: z.literal("2014"),
        requiredSpellTag: z.literal("ritual"),
        initialSpellCount: z.number().int().positive(),
        maximumInitialSpellLevel: z.number().int().positive(),
        researchSpellLevelCap: z.literal("half-character-level-rounded-up"),
        spellListSource: z.literal("chosen-class-list"),
        castingAbilitySource: z.literal("chosen-class-list"),
        classListOptions: z.array(z.string().min(1)).min(1),
        growsWithProficiencyBonus: z.literal(false),
        quickRitualRecharge: z.null(),
      })
      .strict(),
  })
  .passthrough();
const subclassBodySchema = z
  .object({
    parentClassId: z.string().min(1),
    progression: z.array(
      z
        .object({
          level: z.number().int().min(1).max(20),
          features: z.array(z.string().min(1)),
        })
        .strict(),
    ),
  })
  .passthrough();
const spellcastingSubclassBodySchema = subclassBodySchema.and(
  z
    .object({
      alwaysPreparedSpells: z.record(z.array(z.string().min(1))).default({}),
      alwaysPreparedSpellChoices: z.record(z.record(z.array(z.string().min(1)))).default({}),
    })
    .passthrough(),
);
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
  readonly proficiencies: {
    readonly savingThrows: Record<string, ProficiencyEntry>;
    readonly skills: Record<string, ProficiencyEntry>;
  };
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

interface D20TestBonusDice extends D20BonusDice {
  readonly testId: string;
  readonly sourceReferences: SourceReference[];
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

function sourceReferences(ir: AuthoringIr): SourceReference[] {
  return ir.source.map((source) => ({
    entityId: ir.id,
    sourceId: source.sourceId,
    page: source.page,
    ...(source.blocks === undefined ? {} : { blocks: source.blocks }),
    quoteHash: source.quoteHash,
  }));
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

function evaluateExpression(
  expression: Expr,
  traceId: string,
  state: EngineState,
  index: PackageIndex,
  entities: ReadonlySet<string>,
  resourceAmounts?: Readonly<Record<string, number>>,
): CalculationTrace {
  const result = new ExpressionEvaluator({
    facts: state.facts,
    tables: index.tables,
    entities,
    ...(resourceAmounts === undefined ? {} : { resourceAmounts }),
  }).evaluate(expression, traceId);
  state.traces[traceId] = result.trace;
  return result.trace;
}

function evaluatePredicate(
  predicate: Predicate,
  traceId: string,
  state: EngineState,
  index: PackageIndex,
  entities: ReadonlySet<string>,
  resourceAmounts?: Readonly<Record<string, number>>,
): CalculationTrace {
  const result = new ExpressionEvaluator({
    facts: state.facts,
    tables: index.tables,
    entities,
    ...(resourceAmounts === undefined ? {} : { resourceAmounts }),
  }).evaluatePredicate(predicate, traceId);
  state.traces[traceId] = result.trace;
  return result.trace;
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

function normalizedSkillId(value: string): string {
  return value.trim().toLowerCase().replaceAll(/\s+/g, "-");
}

function proficiencyEntry(
  level: ProficiencyLevel,
  proficiencyBonus: number,
  sources: string[],
): ProficiencyEntry {
  return {
    level,
    bonus: proficiencyContribution(level, proficiencyBonus),
    sources: [...new Set(sources)].sort(),
  };
}

function referencesForSources(sources: readonly string[], index: PackageIndex): SourceReference[] {
  return [...new Set(sources)].flatMap((sourceId) => {
    const entity = index.entities.get(sourceId);
    return entity === undefined ? [] : entitySourceReferences(entity);
  });
}

interface D20TestModifier {
  readonly target: string;
  readonly bonus: number;
  readonly sourceId: string;
  readonly sourceReferences: SourceReference[];
}

function recordD20Test(
  testId: string,
  ability: Ability | "none",
  proficiency: ProficiencyEntry,
  context: EvaluateCharacterInput["context"],
  additionalRollEffects: readonly D20RollEffect[],
  ruleModifiers: readonly D20TestModifier[],
  bonusDice: readonly D20TestBonusDice[],
  rerollValues: readonly number[],
  rerollSources: readonly string[],
  rerollSourceReferences: readonly SourceReference[],
  sourceReferencesForTest: SourceReference[],
  state: EngineState,
): void {
  const abilityModifier =
    ability === "none"
      ? 0
      : requireNumber(state.facts[`ability.${ability}.modifier`] ?? null, `${ability} modifier`);
  const applicableModifiers = ruleModifiers.filter(
    (modifier) =>
      modifier.target === testId ||
      modifier.target === "all-d20-tests" ||
      (modifier.target === "unproficient-skill-checks" &&
        testId.startsWith("skill.") &&
        proficiency.level === "none"),
  );
  const ruleModifierBonus = applicableModifiers.reduce((total, value) => total + value.bonus, 0);
  const modifier = abilityModifier + proficiency.bonus + ruleModifierBonus;
  const effects = [
    ...(context?.d20RollEffects?.filter((effect) => effect.testId === testId) ?? []),
    ...additionalRollEffects.filter((effect) => effect.testId === testId),
  ];
  const advantageSources = effects
    .filter((effect) => effect.kind === "advantage")
    .map((effect) => effect.source);
  const disadvantageSources = effects
    .filter((effect) => effect.kind === "disadvantage")
    .map((effect) => effect.source);
  const rollMode = resolveRollMode(advantageSources, disadvantageSources);
  const applicableBonusDice = bonusDice.filter((bonus) => bonus.testId === testId);
  const traceId = testId;
  state.traces[traceId] = {
    id: traceId,
    result: modifier,
    nodes: [
      {
        id: `${traceId}.ability`,
        operation: ability === "none" ? "no-ability-modifier" : "apply-ability-modifier",
        inputs: [ability, abilityModifier],
        output: abilityModifier,
      },
      {
        id: `${traceId}.proficiency`,
        operation: "apply-proficiency",
        inputs: [proficiency.level, proficiency.bonus],
        output: proficiency.bonus,
      },
      ...applicableModifiers.map((value, index) => ({
        id: `${traceId}.rule-modifier-${String(index + 1)}`,
        operation: "apply-rule-modifier",
        inputs: [value.sourceId, value.bonus],
        output: value.bonus,
      })),
      {
        id: `${traceId}.total`,
        operation: "add",
        inputs: [abilityModifier, proficiency.bonus, ruleModifierBonus],
        output: modifier,
      },
      {
        id: `${traceId}.roll-mode`,
        operation: "resolve-advantage-disadvantage",
        inputs: [advantageSources, disadvantageSources],
        output: rollMode,
      },
      ...(rerollValues.length === 0
        ? []
        : [
            {
              id: `${traceId}.reroll-values`,
              operation: "grant-d20-reroll-values",
              inputs: [...rerollSources],
              output: [...rerollValues],
            },
          ]),
      ...applicableBonusDice.map((bonus, index) => ({
        id: `${traceId}.bonus-dice-${String(index + 1)}`,
        operation: "grant-d20-bonus-dice",
        inputs: [bonus.source],
        output: `${String(bonus.diceCount)}d${String(bonus.diceSize)}`,
      })),
    ],
    sourceReferences: [
      ...sourceReferencesForTest,
      ...applicableModifiers.flatMap((value) => value.sourceReferences),
      ...rerollSourceReferences,
      ...applicableBonusDice.flatMap((bonus) => bonus.sourceReferences),
    ],
  };
  state.facts[testId] = modifier;
  state.values[testId] = { value: modifier, traceId };
  state.d20Tests[testId] = {
    id: testId,
    ability,
    modifier,
    proficiency,
    rollMode,
    advantageSources,
    disadvantageSources,
    rerollValues: [...rerollValues],
    rerollSources: [...rerollSources],
    bonusDice: applicableBonusDice.map(({ diceCount, diceSize, source }) => ({
      diceCount,
      diceSize,
      source,
    })),
    traceId,
  };
}

function evaluateD20Tests(
  character: CharacterDocument,
  origins: OriginContext,
  index: PackageIndex,
  state: EngineState,
  context: EvaluateCharacterInput["context"],
  additionalRollEffects: readonly D20RollEffect[],
  ruleModifiers: readonly D20TestModifier[],
  bonusDice: readonly D20TestBonusDice[],
): void {
  const proficiencyBonus = requireNumber(state.facts.proficiencyBonus ?? null, "Proficiency Bonus");
  const rerollValues = origins.speciesBody?.d20RerollValues ?? [];
  const rerollSources =
    rerollValues.length === 0
      ? []
      : [origins.speciesBody?.d20RerollSource ?? origins.species?.name.en ?? "Species"];
  const rerollSourceReferences =
    rerollValues.length === 0 || origins.species === undefined
      ? []
      : entitySourceReferences(origins.species);
  const firstClassId = character.build.levels[0]?.classId;
  const firstClassEntity =
    firstClassId === undefined ? undefined : index.entities.get(firstClassId);
  const firstClassBody =
    firstClassEntity?.kind === "class" ? classBodySchema.parse(firstClassEntity.body) : undefined;
  const allowedSkillChoiceSources = new Set<string>();
  if (firstClassId !== undefined && firstClassBody?.skillProficiencyChoice !== undefined) {
    allowedSkillChoiceSources.add(firstClassId);
  }
  if (origins.species !== undefined && origins.speciesBody?.skillProficiencyChoice !== undefined) {
    allowedSkillChoiceSources.add(origins.species.id);
  }
  for (const featId of new Set(character.build.featIds)) {
    const feat = index.entities.get(featId);
    if (
      feat?.kind === "feat" &&
      featBodySchema.parse(feat.body).proficiencyChoice?.categories.includes("skill") === true
    ) {
      allowedSkillChoiceSources.add(featId);
    }
  }

  const backgroundSkillGrants = (origins.backgroundBody?.skillProficiencies ?? []).map(
    (skillId) => ({
      skillId,
      sourceId: origins.background?.id ?? "",
    }),
  );
  const skillChoices = [...character.build.proficiencyChoices.skills, ...backgroundSkillGrants];
  const selectedSkillIds = new Set(skillChoices.map((choice) => choice.skillId));
  const expertiseSkillIds = new Set(
    character.build.proficiencyChoices.expertise.map((choice) => choice.skillId),
  );
  if (expertiseSkillIds.size !== character.build.proficiencyChoices.expertise.length) {
    addValidation(
      state,
      "DUPLICATE_EXPERTISE_SKILL",
      "A skill cannot be chosen for Expertise more than once, even from different sources.",
      ["build.proficiencyChoices.expertise"],
    );
  }
  const knownSkillIds = new Set(skillDefinitions.map((skill) => `${skillEntityPrefix}${skill.id}`));
  const testSourceReferences = (testId: string, proficiencySources: string[]) =>
    referencesForSources(
      [
        ...proficiencySources,
        ...additionalRollEffects
          .filter((effect) => effect.testId === testId)
          .map((effect) => effect.source),
      ],
      index,
    );

  for (const choice of [
    ...character.build.proficiencyChoices.skills,
    ...character.build.proficiencyChoices.expertise,
  ]) {
    if (!knownSkillIds.has(choice.skillId)) {
      addValidation(
        state,
        "UNKNOWN_SKILL_PROFICIENCY",
        `${choice.skillId} is not a recognized skill.`,
        ["build.proficiencyChoices"],
      );
    }
    if (!index.entities.has(choice.sourceId)) {
      addValidation(
        state,
        "PROFICIENCY_SOURCE_MISSING",
        `Proficiency source ${choice.sourceId} is not loaded.`,
        ["build.proficiencyChoices"],
      );
    }
    if (
      character.build.proficiencyChoices.skills.includes(choice) &&
      !allowedSkillChoiceSources.has(choice.sourceId)
    ) {
      addValidation(
        state,
        "SKILL_PROFICIENCY_SOURCE_NOT_GRANTED",
        `${choice.sourceId} does not grant a skill choice to this character.`,
        ["build.proficiencyChoices.skills"],
      );
    }
  }
  for (const choice of character.build.proficiencyChoices.expertise) {
    if (!selectedSkillIds.has(choice.skillId)) {
      addValidation(
        state,
        "EXPERTISE_REQUIRES_PROFICIENCY",
        `${choice.skillId} must be proficient before it can gain Expertise.`,
        ["build.proficiencyChoices.expertise"],
      );
    }
  }

  if (firstClassId !== undefined && firstClassBody?.skillProficiencyChoice !== undefined) {
    const classChoices = character.build.proficiencyChoices.skills.filter(
      (choice) => choice.sourceId === firstClassId,
    );
    const allowed = new Set(
      firstClassBody.skillProficiencyChoice.options.map(
        (option) => `${skillEntityPrefix}${normalizedSkillId(option)}`,
      ),
    );
    const firstClassLevel = character.build.levels.filter(
      (level) => level.classId === firstClassId,
    ).length;
    const requiredClassSkills =
      firstClassBody.skillProficiencyChoice.countByLevel?.[String(firstClassLevel)];
    const minimum = requiredClassSkills ?? firstClassBody.skillProficiencyChoice.minimum;
    const maximum = requiredClassSkills ?? firstClassBody.skillProficiencyChoice.maximum;
    if (classChoices.length < minimum || classChoices.length > maximum) {
      addValidation(
        state,
        "CLASS_SKILL_PROFICIENCY_COUNT",
        `${firstClassId} requires ${String(minimum)} skill proficiency choices.`,
        ["build.proficiencyChoices.skills"],
      );
    }
    for (const choice of classChoices) {
      if (!allowed.has(choice.skillId)) {
        addValidation(
          state,
          "CLASS_SKILL_PROFICIENCY_NOT_ALLOWED",
          `${choice.skillId} is not available from ${firstClassId}.`,
          ["build.proficiencyChoices.skills"],
        );
      }
    }
  }

  if (origins.species !== undefined && origins.speciesBody?.skillProficiencyChoice !== undefined) {
    const speciesChoices = character.build.proficiencyChoices.skills.filter(
      (choice) => choice.sourceId === origins.species?.id,
    );
    const requirement = origins.speciesBody.skillProficiencyChoice;
    if (
      speciesChoices.length < requirement.minimum ||
      speciesChoices.length > requirement.maximum
    ) {
      addValidation(
        state,
        "SPECIES_SKILL_PROFICIENCY_COUNT",
        `${origins.species.id} requires ${String(requirement.minimum)} skill proficiency choice.`,
        ["build.proficiencyChoices.skills"],
      );
    }
    const allowed =
      requirement.options === "any-skill" ? knownSkillIds : new Set(requirement.options);
    for (const choice of speciesChoices) {
      if (!allowed.has(choice.skillId)) {
        addValidation(
          state,
          "SPECIES_SKILL_PROFICIENCY_NOT_ALLOWED",
          `${choice.skillId} is not available from ${origins.species.id}.`,
          ["build.proficiencyChoices.skills"],
        );
      }
    }
  }
  for (const featId of new Set(character.build.featIds)) {
    const feat = index.entities.get(featId);
    if (feat?.kind !== "feat") {
      continue;
    }
    const proficiencyChoice = featBodySchema.parse(feat.body).proficiencyChoice;
    if (!proficiencyChoice?.categories.includes("skill")) {
      continue;
    }
    const featChoices = character.build.proficiencyChoices.skills.filter(
      (choice) => choice.sourceId === featId,
    );
    const acquisitions = character.build.featIds.filter((id) => id === featId).length;
    const toolCount = [
      ...(character.build.toolProficiencyChoices ?? [])
        .filter(({ sourceId }) => sourceId === featId)
        .flatMap(({ toolIds }) => toolIds),
      ...character.build.levels
        .flatMap((level) => level.featSelections ?? [])
        .filter(({ featId: id }) => id === featId)
        .flatMap(({ toolIds }) => toolIds ?? []),
    ].length;
    if (
      featChoices.length + toolCount < proficiencyChoice.minimum * acquisitions ||
      featChoices.length + toolCount > proficiencyChoice.maximum * acquisitions
    ) {
      addValidation(
        state,
        "FEAT_SKILL_PROFICIENCY_COUNT",
        `${featId} requires ${String(proficiencyChoice.minimum * acquisitions)} skill or tool proficiency choices.`,
        ["build.proficiencyChoices.skills"],
      );
    }
  }
  const duplicateSkillIds = [...selectedSkillIds].filter(
    (skillId) => skillChoices.filter((choice) => choice.skillId === skillId).length > 1,
  );
  for (const skillId of duplicateSkillIds) {
    addValidation(
      state,
      "DUPLICATE_SKILL_PROFICIENCY",
      `${skillId} is granted by more than one selected origin or class choice.`,
      ["build.proficiencyChoices.skills"],
      "warning",
    );
  }

  recordD20Test(
    "savingThrow.death",
    "none",
    proficiencyEntry("none", 0, []),
    context,
    additionalRollEffects,
    ruleModifiers,
    bonusDice,
    rerollValues,
    rerollSources,
    rerollSourceReferences,
    [
      { entityId: "srd521.rule.death-saving-throws", sourceId: "wotc-srd-5.2.1-en", page: 17 },
      ...testSourceReferences("savingThrow.death", []),
    ],
    state,
  );

  for (const ability of abilities) {
    const proficient = firstClassBody?.savingThrowProficiencies.includes(ability) ?? false;
    const sources = proficient && firstClassId !== undefined ? [firstClassId] : [];
    const entry = proficiencyEntry(
      resolveProficiencyLevel(proficient ? ["proficient"] : []),
      proficiencyBonus,
      sources,
    );
    state.proficiencies.savingThrows[ability] = entry;
    recordD20Test(
      `savingThrow.${ability}`,
      ability,
      entry,
      context,
      additionalRollEffects,
      ruleModifiers,
      bonusDice,
      rerollValues,
      rerollSources,
      rerollSourceReferences,
      testSourceReferences(`savingThrow.${ability}`, sources),
      state,
    );
  }

  const noAbilityCheckProficiency = proficiencyEntry("none", proficiencyBonus, []);
  for (const ability of abilities) {
    recordD20Test(
      `abilityCheck.${ability}`,
      ability,
      noAbilityCheckProficiency,
      context,
      additionalRollEffects,
      ruleModifiers,
      bonusDice,
      rerollValues,
      rerollSources,
      rerollSourceReferences,
      testSourceReferences(`abilityCheck.${ability}`, []),
      state,
    );
  }

  for (const skill of skillDefinitions) {
    const entityId = `${skillEntityPrefix}${skill.id}`;
    const proficiencySources = skillChoices
      .filter((choice) => choice.skillId === entityId)
      .map((choice) => choice.sourceId);
    const expertiseSources = character.build.proficiencyChoices.expertise
      .filter((choice) => choice.skillId === entityId)
      .map((choice) => choice.sourceId);
    const contributions: ProficiencyLevel[] = [
      ...(selectedSkillIds.has(entityId) ? (["proficient"] as const) : []),
      ...(expertiseSkillIds.has(entityId) ? (["expertise"] as const) : []),
    ];
    const sources = [...proficiencySources, ...expertiseSources];
    const entry = proficiencyEntry(
      resolveProficiencyLevel(contributions),
      proficiencyBonus,
      sources,
    );
    state.proficiencies.skills[skill.id] = entry;
    recordD20Test(
      `skill.${skill.id}`,
      skill.ability,
      entry,
      context,
      additionalRollEffects,
      ruleModifiers,
      bonusDice,
      rerollValues,
      rerollSources,
      rerollSourceReferences,
      testSourceReferences(`skill.${skill.id}`, sources),
      state,
    );
  }

  const { grants: toolGrants, issues: toolIssues } = resolveToolGrants(character, index.entities);
  for (const { code, message } of toolIssues)
    addValidation(state, code, message, ["build.toolProficiencyChoices", "build.levels"]);
  const toolCheckId = ({ name, checkId }: (typeof toolGrants)[number]) =>
    checkId ??
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, "-")
      .replace(/^-|-$/gu, "");
  const toolIds = [...new Set(toolGrants.map(toolCheckId))];
  for (const toolId of toolIds) {
    const grants = toolGrants.filter((grant) => toolCheckId(grant) === toolId);
    const sources = [...new Set(grants.map(({ sourceId }) => sourceId))];
    const toolReferences = grants.flatMap(({ toolId }) => {
      if (!toolId) return [];
      const definition = toolBodySchema.safeParse(index.entities.get(toolId)?.body);
      return definition.success ? [toolId, definition.data.proficiencyRuleId] : [toolId];
    });
    const entry = proficiencyEntry("proficient", proficiencyBonus, sources);
    for (const ability of abilities) {
      const id = `tool.${toolId}.${ability}`;
      const baseId = `abilityCheck.${ability}`;
      recordD20Test(
        id,
        ability,
        entry,
        context,
        [
          ...additionalRollEffects,
          ...additionalRollEffects
            .filter((effect) => effect.testId === baseId)
            .map((effect) => ({ ...effect, testId: id })),
        ],
        [
          ...ruleModifiers,
          ...ruleModifiers
            .filter((modifier) => modifier.target === baseId)
            .map((modifier) => ({ ...modifier, target: id })),
        ],
        [
          ...bonusDice,
          ...bonusDice
            .filter((bonus) => bonus.testId === baseId)
            .map((bonus) => ({ ...bonus, testId: id })),
        ],
        rerollValues,
        rerollSources,
        rerollSourceReferences,
        testSourceReferences(baseId, [...sources, ...toolReferences]),
        state,
      );
      const test = state.d20Tests[id];
      if (test !== undefined) test.name = `${grants[0]?.name ?? toolId} · ${ability}`;
    }
  }

  const noProficiency = proficiencyEntry("none", proficiencyBonus, []);
  recordD20Test(
    "initiative",
    "dexterity",
    noProficiency,
    context,
    additionalRollEffects,
    ruleModifiers,
    bonusDice,
    rerollValues,
    rerollSources,
    rerollSourceReferences,
    testSourceReferences("initiative", []),
    state,
  );

  const perception = state.d20Tests["skill.perception"];
  if (perception !== undefined) {
    const traceId = "passive.perception";
    const baseValue = 10 + perception.modifier;
    const rollModeModifier = { advantage: 5, disadvantage: -5, normal: 0 }[perception.rollMode];
    const value = baseValue + rollModeModifier;
    state.traces[traceId] = {
      id: traceId,
      result: value,
      nodes: [
        {
          id: `${traceId}.base`,
          operation: "passive-check-base",
          inputs: [],
          output: 10,
        },
        {
          id: `${traceId}.add-modifier`,
          operation: "add",
          inputs: [10, perception.modifier],
          output: baseValue,
        },
        ...(rollModeModifier === 0
          ? []
          : [
              {
                id: `${traceId}.roll-mode`,
                operation: "apply-passive-check-roll-mode",
                inputs: [baseValue, perception.rollMode, rollModeModifier],
                output: value,
              },
            ]),
      ],
      sourceReferences: state.traces[perception.traceId]?.sourceReferences ?? [],
    };
    state.facts[traceId] = value;
    state.values[traceId] = { value, traceId };
  }
}

function speciesRollEffects(
  origins: OriginContext,
  context: EvaluateCharacterInput["context"],
): D20RollEffect[] {
  const situationalTags = new Set(context?.situationalTags ?? []);
  return [
    ...(origins.speciesBody?.savingThrowAdvantages ?? []).map((ability) => ({
      testId: `savingThrow.${ability}`,
      kind: "advantage" as const,
      source: origins.species?.id ?? "Species",
    })),
    ...(origins.speciesBody?.conditionalRollEffects ?? []).flatMap((effect) => {
      if (!situationalTags.has(effect.situationalTag)) return [];
      const testIds =
        effect.testIds === "saving-throws"
          ? [...abilities.map((ability) => `savingThrow.${ability}`), "savingThrow.death"]
          : effect.testIds;
      return testIds.map((testId) => ({
        testId,
        kind: effect.kind,
        source: origins.species?.id ?? effect.source,
      }));
    }),
  ];
}

function hitPointBase(
  level: CharacterLevel,
  hitPointDie: number,
  state: EngineState,
  levelIndex: number,
): number {
  if (levelIndex === 0) {
    return hitPointDie;
  }
  if (level.hitPointChoice === "fixed") {
    return Math.floor(hitPointDie / 2) + 1;
  }
  if (level.hitPointRoll === undefined) {
    addValidation(
      state,
      "HIT_POINT_VALUE_MISSING",
      `Character level ${String(level.characterLevel)} requires a hit-point value.`,
      [`build.levels.${String(levelIndex)}.hitPointRoll`],
    );
    return 0;
  }
  return level.hitPointRoll;
}

function statusHitPointBonus(character: CharacterDocument, status: ActiveStatus): number {
  const definition = status.body.hitPointBonus;
  if (definition === undefined) return 0;
  const selected = Number(character.state.activeEffectSelections[status.entity.id]);
  const selectedLevel = Number.isInteger(selected)
    ? Math.max(definition.minimumSelection, Math.min(definition.maximumSelection, selected))
    : definition.minimumSelection;
  return (
    definition.base + (selectedLevel - definition.minimumSelection) * definition.perSelectedLevel
  );
}

function evaluateHitPoints(
  character: CharacterDocument,
  rules: { ir: AuthoringIr; rule: DraftRule }[],
  granted: ReadonlySet<string>,
  index: PackageIndex,
  state: EngineState,
  statuses: readonly ActiveStatus[],
): void {
  const constitutionModifier = requireNumber(
    state.facts["ability.constitution.modifier"] ?? null,
    "Constitution modifier",
  );
  const nodes: TraceNode[] = [];
  const sources: SourceReference[] = [];
  let maximum = 0;
  character.build.levels.forEach((level, levelIndex) => {
    const classEntity = index.entities.get(level.classId);
    if (classEntity?.kind !== "class") {
      addValidation(state, "CLASS_ENTITY_MISSING", `Class entity ${level.classId} is not loaded.`, [
        `build.levels.${String(levelIndex)}.classId`,
      ]);
      return;
    }
    const classBody = classBodySchema.parse(classEntity.body);
    const base = hitPointBase(level, classBody.hitPointDie, state, levelIndex);
    const contribution = Math.max(1, base + constitutionModifier);
    maximum += contribution;
    nodes.push({
      id: `hitPoints.maximum.level-${String(level.characterLevel)}`,
      operation: "hit-point-level-contribution",
      inputs: [base, constitutionModifier],
      output: contribution,
      label: `Character level ${String(level.characterLevel)}`,
    });
    sources.push(...entitySourceReferences(classEntity));
  });
  for (const { ir, rule } of rules) {
    if (
      rule.type !== "add-modifier" ||
      rule.target !== "hitPoints.maximum" ||
      rule.expression === undefined
    ) {
      continue;
    }
    if (
      rule.when !== undefined &&
      evaluatePredicate(rule.when, `${rule.id}.hit-points-applicable`, state, index, granted)
        .result !== true
    ) {
      continue;
    }
    const modifierTrace = evaluateExpression(
      rule.expression,
      `hitPoints.maximum.${rule.id}`,
      state,
      index,
      granted,
    );
    const modifier = requireNumber(modifierTrace.result as JsonScalar, rule.id);
    maximum += modifier;
    nodes.push({
      id: `hitPoints.maximum.${rule.id}.apply`,
      operation: "apply-hit-point-modifier",
      inputs: [modifier],
      output: modifier,
      label: ir.text.title,
    });
    sources.push(...sourceReferences(ir));
  }
  const speciesEntity =
    character.build.speciesId === undefined
      ? undefined
      : index.entities.get(character.build.speciesId);
  const speciesBody =
    speciesEntity?.kind === "species" ? speciesBodySchema.parse(speciesEntity.body) : undefined;
  const speciesBonus =
    (speciesBody?.hitPointMaximumPerCharacterLevel ?? 0) * character.build.levels.length;
  if (speciesBonus > 0 && speciesEntity !== undefined) {
    maximum += speciesBonus;
    nodes.push({
      id: "hitPoints.maximum.species",
      operation: "apply-species-hit-point-modifier",
      inputs: [speciesBody?.hitPointMaximumPerCharacterLevel ?? 0, character.build.levels.length],
      output: speciesBonus,
      label: speciesEntity.name.en ?? speciesEntity.id,
    });
    sources.push(...entitySourceReferences(speciesEntity));
  }
  for (const status of statuses) {
    const bonus = statusHitPointBonus(character, status);
    if (bonus === 0) continue;
    maximum += bonus;
    state.facts[
      `status.${status.entity.id.slice(status.entity.id.lastIndexOf(".") + 1)}.hitPointBonus`
    ] = bonus;
    nodes.push({
      id: `hitPoints.maximum.${status.entity.id}`,
      operation: "apply-status-hit-point-bonus",
      inputs: [bonus],
      output: bonus,
      label: status.entity.name.en ?? status.entity.id,
    });
    sources.push(...entitySourceReferences(status.entity));
  }
  const traceId = "hitPoints.maximum";
  nodes.push({
    id: `${traceId}.total`,
    operation: "add",
    inputs: nodes.map((node) => node.output),
    output: maximum,
  });
  state.traces[traceId] = {
    id: traceId,
    result: maximum,
    nodes,
    sourceReferences: sources,
  };
  state.facts[traceId] = maximum;
  state.values[traceId] = { value: maximum, traceId };
  if (character.state.currentHitPoints > maximum) {
    addValidation(
      state,
      "CURRENT_HP_ABOVE_MAXIMUM",
      "Current Hit Points exceed the calculated maximum.",
      ["state.currentHitPoints"],
    );
  }
  if (character.state.currentHitPoints < 0) {
    addValidation(state, "CURRENT_HP_BELOW_ZERO", "Current Hit Points cannot be below zero.", [
      "state.currentHitPoints",
    ]);
  }
}

function resolveFeatureSpellSelections(
  character: CharacterDocument,
  classId: string,
  classLevel: number,
  index: PackageIndex,
  state: EngineState,
): { alwaysPrepared: Set<string>; spellbookBonusCount: number } {
  const grantedSpells = new Set<string>();
  const bookSpells = new Set<string>();
  let spellbookBonusCount = 0;
  const classLevels = new Map([[classId, classLevel]]);
  const grantedFeatures = classFeatures(classLevels, index);
  const selectedChoices: Record<string, string[]> = {};
  for (const choice of character.build.levels.flatMap((level) => level.selectedFeatureChoices)) {
    selectedChoices[choice.choiceId] = [
      ...(selectedChoices[choice.choiceId] ?? []),
      ...choice.optionIds,
    ];
  }
  for (const owner of index.entities.values()) {
    if (owner.kind !== "class" && owner.kind !== "subclass") continue;
    const ownerBody = z.record(z.unknown()).safeParse(owner.body);
    if (!ownerBody.success) continue;
    for (const value of Object.values(ownerBody.data)) {
      const parsed = classFeatureChoiceSchema.safeParse(value);
      if (!parsed.success || parsed.data.spellSelection?.castingClassId !== classId) continue;
      const choice = parsed.data;
      const definition = choice.spellSelection;
      if (definition === undefined) continue;
      const ownerValid =
        owner.id === classId ||
        (owner.id === character.build.subclassId && ownerBody.data.parentClassId === classId);
      let entryClassLevel = 0;
      const selections = character.build.levels.flatMap((entry) => {
        if (entry.classId === classId) entryClassLevel++;
        return entry.selectedFeatureChoices
          .filter((selection) => selection.choiceId === choice.id)
          .flatMap((selection) =>
            selection.optionIds.map((id) => ({
              id,
              level: entryClassLevel,
              classId: entry.classId,
            })),
          );
      });
      const required =
        ownerValid &&
        classLevel >= choice.level &&
        grantedFeatures.has(definition.sourceFeatureId) &&
        featureChoiceEnabled(choice, selectedChoices);
      if (required && definition.spellbookAddition === true) spellbookBonusCount += choice.minimum;
      if (
        (!required && selections.length > 0) ||
        (required && (selections.length < choice.minimum || selections.length > choice.maximum)) ||
        new Set(selections.map(({ id }) => id)).size !== selections.length
      ) {
        addValidation(
          state,
          "FEATURE_SPELL_CHOICE_COUNT",
          `${choice.id} requires ${required ? `${String(choice.minimum)}–${String(choice.maximum)}` : "zero"} distinct spell choices.`,
          ["build.levels"],
        );
      }
      const pool = new Set(
        definition.sourceClassIds.flatMap((id) => {
          const source = index.entities.get(id);
          const body = spellcastingClassBodySchema.safeParse(source?.body);
          return source?.kind === "class" && body.success ? body.data.spellList : [];
        }),
      );
      const castingBody = spellcastingClassBodySchema.parse(index.entities.get(classId)?.body);
      const valid: string[] = [];
      for (const selection of selections) {
        const spell = index.entities.get(selection.id);
        const body = spell?.kind === "spell" ? spellBodySchema.safeParse(spell.body) : undefined;
        const row = castingBody.progression.find(({ level }) => level === selection.level);
        const maximum = Math.max(0, ...Object.keys(row?.spellSlots ?? {}).map(Number));
        if (
          !required ||
          selection.classId !== classId ||
          selection.level < choice.level ||
          !choice.options.includes(selection.id) ||
          !pool.has(selection.id) ||
          !body?.success ||
          body.data.level > maximum ||
          body.data.level > (definition.maximumSpellLevel ?? 9) ||
          (definition.school !== undefined && body.data.school !== definition.school) ||
          (body.data.level === 0 && !definition.allowCantrips)
        ) {
          addValidation(
            state,
            "FEATURE_SPELL_CHOICE_INVALID",
            `${selection.id} is not an eligible spell for ${choice.id} at its selection level.`,
            ["build.levels"],
          );
          continue;
        }
        valid.push(selection.id);
        if (definition.alwaysPrepared) grantedSpells.add(selection.id);
        if (definition.spellbookAddition === true) {
          if (
            bookSpells.has(selection.id) ||
            !character.build.learnedSpellIds.includes(selection.id)
          )
            addValidation(
              state,
              "FEATURE_SPELLBOOK_SELECTION_INVALID",
              "Feature spellbook additions must be distinct and present in the spellbook.",
              ["build.learnedSpellIds", "build.levels"],
            );
          bookSpells.add(selection.id);
        }
      }
      if (required) {
        state.traces[choice.id] = {
          id: choice.id,
          result: valid,
          nodes: [
            {
              id: `${choice.id}.grant`,
              operation: definition.alwaysPrepared
                ? "grant-always-prepared-feature-spells"
                : "grant-feature-spellbook-spells",
              inputs: [classLevel, ...valid],
              output: valid,
            },
          ],
          sourceReferences: entitySourceReferences(
            index.entities.get(definition.sourceFeatureId) ?? owner,
          ),
        };
      }
    }
  }
  return { alwaysPrepared: grantedSpells, spellbookBonusCount };
}

function evaluateSpellcasting(
  character: CharacterDocument,
  classLevels: ReadonlyMap<string, number>,
  granted: ReadonlySet<string>,
  index: PackageIndex,
  state: EngineState,
): void {
  const spellcastingClass = [...classLevels.entries()]
    .map(([classId, classLevel]) => {
      const entity = index.entities.get(classId);
      const body =
        entity?.kind === "class" ? spellcastingClassBodySchema.safeParse(entity.body) : undefined;
      return entity?.kind === "class" && body?.success === true
        ? { classId, classLevel, entity, body: body.data }
        : undefined;
    })
    .find((entry) => entry !== undefined);
  if (spellcastingClass === undefined) {
    return;
  }
  const { classId, classLevel, entity: classEntity, body: classBody } = spellcastingClass;
  const className = classEntity.name.en ?? classId;
  const classCode = className.toUpperCase().replaceAll(/[^A-Z0-9]+/g, "_");
  const classSlug = classId.split(".").at(-1) ?? classId;
  const progression = classBody.progression.find((row) => row.level === classLevel);
  if (progression === undefined) {
    addValidation(
      state,
      `${classCode}_PROGRESSION_MISSING`,
      `The ${className} progression has no level ${String(classLevel)} row.`,
      ["build.levels"],
    );
    return;
  }
  const abilityModifier = requireNumber(
    state.facts[`ability.${classBody.spellcastingAbility}.modifier`] ?? null,
    `${className} spellcasting ability modifier`,
  );
  const proficiencyBonus = requireNumber(state.facts.proficiencyBonus ?? null, "Proficiency Bonus");
  const attackBonus = abilityModifier + proficiencyBonus;
  const saveDifficultyClass = 8 + abilityModifier + proficiencyBonus;
  const classSources = entitySourceReferences(classEntity);
  const attackTraceId = `spellcasting.${classSlug}.attackBonus`;
  state.facts[attackTraceId] = attackBonus;
  state.values[attackTraceId] = { value: attackBonus, traceId: attackTraceId };
  state.traces[attackTraceId] = {
    id: attackTraceId,
    result: attackBonus,
    nodes: [
      {
        id: `${attackTraceId}.sum`,
        operation: "add-ability-and-proficiency",
        inputs: [abilityModifier, proficiencyBonus],
        output: attackBonus,
      },
    ],
    sourceReferences: classSources,
  };
  const saveTraceId = `spellcasting.${classSlug}.saveDifficultyClass`;
  state.facts[saveTraceId] = saveDifficultyClass;
  state.values[saveTraceId] = { value: saveDifficultyClass, traceId: saveTraceId };
  state.traces[saveTraceId] = {
    id: saveTraceId,
    result: saveDifficultyClass,
    nodes: [
      {
        id: `${saveTraceId}.sum`,
        operation: "add-spell-save-base-ability-and-proficiency",
        inputs: [8, abilityModifier, proficiencyBonus],
        output: saveDifficultyClass,
      },
    ],
    sourceReferences: classSources,
  };

  const slots = Object.entries(progression.spellSlots)
    .map(([level, maximum]) => {
      const expended = character.state.expendedSpellSlots[level] ?? 0;
      const current = Math.max(0, maximum - expended);
      const traceId = `spellcasting.${classSlug}.slots.${level}`;
      const maximumTraceId = `${traceId}.maximum`;
      state.facts[`${traceId}.maximum`] = maximum;
      state.facts[`${traceId}.current`] = current;
      state.values[`${traceId}.maximum`] = { value: maximum, traceId: maximumTraceId };
      state.values[`${traceId}.current`] = { value: current, traceId };
      state.traces[maximumTraceId] = {
        id: maximumTraceId,
        result: maximum,
        nodes: [
          {
            id: `${maximumTraceId}.progression`,
            operation: "lookup-class-progression",
            inputs: [classLevel, Number(level)],
            output: maximum,
          },
        ],
        sourceReferences: classSources,
      };
      state.traces[traceId] = {
        id: traceId,
        result: current,
        nodes: [
          {
            id: `${traceId}.subtract-expended`,
            operation: "subtract-expended-spell-slots",
            inputs: [maximum, expended],
            output: current,
          },
        ],
        sourceReferences: classSources,
      };
      if (expended > maximum) {
        addValidation(
          state,
          "SPELL_SLOTS_EXPENDED_ABOVE_MAXIMUM",
          `Expended level ${level} spell slots exceed the maximum of ${String(maximum)}.`,
          [`state.expendedSpellSlots.${level}`],
        );
      }
      return { level: Number(level), maximum, expended, current, traceId };
    })
    .sort((left, right) => left.level - right.level);
  for (const level of Object.keys(character.state.expendedSpellSlots)) {
    if (!(level in progression.spellSlots)) {
      addValidation(
        state,
        "SPELL_SLOT_LEVEL_UNAVAILABLE",
        `${className} level ${String(classLevel)} has no level ${level} spell slots.`,
        [`state.expendedSpellSlots.${level}`],
      );
    }
  }

  const spellList = new Set(classBody.spellList);
  const preparedLists = preparedSpellLists(classEntity, classLevel, [...index.entities.values()]);
  const preparedSpellList = new Set(preparedLists.preparedSpellIds);
  const selectedPrepared = new Set(character.loadout.preparedSpellIds);
  const expandedCount = [...selectedPrepared].filter(
    (id) => !spellList.has(id) && preparedSpellList.has(id),
  ).length;
  if (expandedCount > preparedLists.maximumExpandedSelections) {
    addValidation(
      state,
      "EXPANDED_PREPARED_SPELL_LIMIT",
      `Choose no more than ${String(preparedLists.maximumExpandedSelections)} off-list preparations acquired through new selections and level-up replacements.`,
      ["loadout.preparedSpellIds"],
    );
  }
  if (preparedLists.expansion !== undefined) {
    const feature = index.entities.get(preparedLists.expansion.sourceFeatureId);
    const traceId = `spellcasting.${classSlug}.expandedPreparations`;
    state.values[traceId] = { value: preparedLists.maximumExpandedSelections, traceId };
    state.traces[traceId] = {
      id: traceId,
      result: preparedLists.maximumExpandedSelections,
      nodes: [
        {
          id: `${traceId}.limit`,
          operation: "prepared-list-growth-plus-level-up-replacements",
          inputs: [
            preparedLists.expansion.preparedNow,
            preparedLists.expansion.preparedBeforeExpansion,
            preparedLists.expansion.levelsWithExpansion,
            preparedLists.expansion.replacementsPerLevel,
          ],
          output: preparedLists.maximumExpandedSelections,
          label: `Preparation growth plus level-up replacements; ${String(expandedCount)} off-list preparations currently selected.`,
        },
      ],
      sourceReferences: [...classSources, ...(feature ? entitySourceReferences(feature) : [])],
    };
  }
  const learned = new Set(character.build.learnedSpellIds);
  const subclass =
    character.build.subclassId === undefined
      ? undefined
      : index.entities.get(character.build.subclassId);
  const subclassBody =
    subclass?.kind === "subclass" ? spellcastingSubclassBodySchema.parse(subclass.body) : undefined;
  const selectedOptionIds = new Set(
    character.build.levels
      .flatMap((level) => level.selectedFeatureChoices)
      .flatMap((choice) => choice.optionIds),
  );
  const featureSpells = resolveFeatureSpellSelections(character, classId, classLevel, index, state);
  const alwaysPrepared = new Set([
    ...featureSpells.alwaysPrepared,
    ...[...granted].flatMap((id) => {
      const entity = index.entities.get(id);
      if (
        typeof entity?.body !== "object" ||
        entity.body === null ||
        !("freeSpellCasting" in entity.body)
      )
        return [];
      const automation = featureAutomationBodySchema.safeParse(entity.body);
      if (
        !automation.success ||
        automation.data.freeSpellCasting?.classId !== classId ||
        state.validations.some(({ severity }) => severity === "error")
      )
        return [];
      const spells = z
        .object({ alwaysPreparedSpells: z.record(z.array(z.string())).default({}) })
        .passthrough()
        .parse(entity.body);
      return Object.entries(spells.alwaysPreparedSpells).flatMap(([level, ids]) =>
        Number(level) <= classLevel ? ids : [],
      );
    }),
    ...Object.entries(classBody.alwaysPreparedSpells).flatMap(([level, spellIds]) =>
      Number(level) <= classLevel ? spellIds : [],
    ),
    ...Object.entries(subclassBody?.alwaysPreparedSpells ?? {}).flatMap(([level, spellIds]) =>
      Number(level) <= classLevel ? spellIds : [],
    ),
    ...Object.entries(subclassBody?.alwaysPreparedSpellChoices ?? {}).flatMap(
      ([optionId, spellsByLevel]) =>
        selectedOptionIds.has(optionId)
          ? Object.entries(spellsByLevel).flatMap(([level, spellIds]) =>
              Number(level) <= classLevel ? spellIds : [],
            )
          : [],
    ),
  ]);
  const prepared = new Set([...selectedPrepared, ...alwaysPrepared]);
  const displayedSpellIds =
    classBody.spellPreparation === "spellbook"
      ? [...learned]
      : [...new Set([...learned, ...prepared])];
  const maximumSpellLevel = Math.max(...Object.keys(progression.spellSlots).map(Number));
  if (learned.size !== character.build.learnedSpellIds.length) {
    addValidation(
      state,
      "DUPLICATE_LEARNED_SPELL",
      "The spellbook cannot contain duplicate spell selections.",
      ["build.learnedSpellIds"],
    );
  }
  if (selectedPrepared.size !== character.loadout.preparedSpellIds.length) {
    addValidation(state, "DUPLICATE_PREPARED_SPELL", "Prepared spell selections must be unique.", [
      "loadout.preparedSpellIds",
    ]);
  }
  let learnedCantrips = 0;
  let learnedLeveledSpells = 0;
  for (const [position, spellId] of character.build.learnedSpellIds.entries()) {
    const entity = index.entities.get(spellId);
    if (entity?.kind !== "spell") {
      addValidation(
        state,
        "LEARNED_SPELL_ENTITY_MISSING",
        `Learned spell ${spellId} is not loaded.`,
        [`build.learnedSpellIds.${String(position)}`],
      );
      continue;
    }
    const body = spellBodySchema.parse(entity.body);
    if (!spellList.has(spellId)) {
      addValidation(
        state,
        `SPELL_NOT_ON_${classCode}_LIST`,
        `${spellId} is not on the ${className} spell list.`,
        [`build.learnedSpellIds.${String(position)}`],
      );
    }
    if (body.level > maximumSpellLevel) {
      addValidation(
        state,
        `${classCode}_SPELL_LEVEL_UNAVAILABLE`,
        `${spellId} requires level ${String(body.level)} spell slots.`,
        [`build.learnedSpellIds.${String(position)}`],
      );
    }
    if (body.level === 0) {
      learnedCantrips += 1;
    } else {
      learnedLeveledSpells += 1;
      if (classBody.spellPreparation === "full-list") {
        addValidation(
          state,
          `${classCode}_LEVELED_SPELL_RECORDED_AS_LEARNED`,
          `${className} records level 1+ spells as prepared rather than learned.`,
          [`build.learnedSpellIds.${String(position)}`],
        );
      }
    }
  }
  for (const [position, spellId] of character.loadout.preparedSpellIds.entries()) {
    const entity = index.entities.get(spellId);
    if (classBody.spellPreparation === "spellbook" && !learned.has(spellId)) {
      addValidation(
        state,
        "PREPARED_SPELL_NOT_IN_SPELLBOOK",
        `${spellId} is prepared but not recorded in the spellbook.`,
        [`loadout.preparedSpellIds.${String(position)}`],
      );
    }
    if (entity?.kind !== "spell") {
      addValidation(
        state,
        "PREPARED_SPELL_ENTITY_MISSING",
        `Prepared spell ${spellId} is not loaded.`,
        [`loadout.preparedSpellIds.${String(position)}`],
      );
      continue;
    }
    const body = spellBodySchema.parse(entity.body);
    if (!preparedSpellList.has(spellId)) {
      addValidation(
        state,
        `SPELL_NOT_ON_${classCode}_LIST`,
        `${spellId} is not on the ${className} spell list.`,
        [`loadout.preparedSpellIds.${String(position)}`],
      );
    }
    if (body.level > maximumSpellLevel) {
      addValidation(
        state,
        `${classCode}_SPELL_LEVEL_UNAVAILABLE`,
        `${spellId} requires level ${String(body.level)} spell slots.`,
        [`loadout.preparedSpellIds.${String(position)}`],
      );
    }
    if (body.level === 0) {
      addValidation(
        state,
        "CANTRIP_CANNOT_BE_PREPARED",
        `${spellId} is a cantrip and does not use a prepared-spell selection.`,
        [`loadout.preparedSpellIds.${String(position)}`],
      );
    }
    if (alwaysPrepared.has(spellId)) {
      addValidation(
        state,
        "ALWAYS_PREPARED_SPELL_SELECTED",
        `${spellId} is always prepared and does not use a prepared-spell selection.`,
        [`loadout.preparedSpellIds.${String(position)}`],
      );
    }
  }
  if (selectedPrepared.size !== progression.preparedSpells) {
    addValidation(
      state,
      `${classCode}_PREPARED_SPELL_COUNT`,
      `${className} level ${String(classLevel)} requires ${String(progression.preparedSpells)} prepared spells.`,
      ["loadout.preparedSpellIds"],
    );
  }
  const additionalOrderCantrips = [
    "srd521.option.cleric.divine-order.thaumaturge",
    "srd521.option.druid.primal-order.magician",
  ].filter((optionId) => selectedOptionIds.has(optionId)).length;
  const expectedCantrips = progression.cantrips + additionalOrderCantrips;
  if (learnedCantrips !== expectedCantrips) {
    addValidation(
      state,
      `${classCode}_CANTRIP_COUNT`,
      `${className} level ${String(classLevel)} knows ${String(expectedCantrips)} cantrips.`,
      ["build.learnedSpellIds"],
    );
  }
  const spellbookMinimum =
    classBody.spellPreparation === "spellbook" &&
    classBody.spellbookStartingSpells !== undefined &&
    classBody.spellbookSpellsPerLevel !== undefined
      ? classBody.spellbookStartingSpells +
        classBody.spellbookSpellsPerLevel * Math.max(0, classLevel - 1) +
        featureSpells.spellbookBonusCount
      : undefined;
  if (spellbookMinimum !== undefined && learnedLeveledSpells < spellbookMinimum) {
    addValidation(
      state,
      `${classCode}_SPELLBOOK_BELOW_MINIMUM`,
      `${className} level ${String(classLevel)} has at least ${String(spellbookMinimum)} level 1+ spells in the spellbook.`,
      ["build.learnedSpellIds"],
    );
  }
  for (const spellId of displayedSpellIds) {
    const entity = index.entities.get(spellId);
    if (entity?.kind !== "spell") {
      if (alwaysPrepared.has(spellId)) {
        addValidation(
          state,
          "ALWAYS_PREPARED_SPELL_ENTITY_MISSING",
          `Always-prepared spell ${spellId} is not loaded.`,
          ["build.subclassId"],
        );
      }
      continue;
    }
    const body = spellBodySchema.parse(entity.body);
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
      prepared: prepared.has(spellId),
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
      castingOptions: [
        {
          sourceId: classId,
          ability: classBody.spellcastingAbility,
          attackBonus,
          saveDifficultyClass,
          attackTraceId,
          saveTraceId,
        },
      ],
    });
  }
  state.spells.sort(
    (left, right) => left.level - right.level || left.name.localeCompare(right.name),
  );
  if (classBody.spellcastingModel === "pact-magic") {
    const pactSlots =
      progression.pactSlots ?? slots.reduce((total, slot) => total + slot.maximum, 0);
    const pactSlotLevel = progression.pactSlotLevel ?? slots[0]?.level;
    state.facts[`spellcasting.${classSlug}.pactSlots.maximum`] = pactSlots;
    if (pactSlotLevel !== undefined) {
      state.facts[`spellcasting.${classSlug}.pactSlotLevel`] = pactSlotLevel;
    }
  }
  state.spellcasting = {
    classId,
    model: classBody.spellcastingModel,
    slotRecharge: classBody.slotRecharge,
    ability: classBody.spellcastingAbility,
    abilityModifier,
    attackBonus,
    saveDifficultyClass,
    cantripsKnown:
      expectedCantrips +
      [...featureSpells.alwaysPrepared].filter(
        (id) => !learned.has(id) && spellBodySchema.parse(index.entities.get(id)?.body).level === 0,
      ).length,
    preparedSpellLimit: progression.preparedSpells,
    alwaysPreparedSpells: alwaysPrepared.size,
    ...(spellbookMinimum === undefined ? {} : { spellbookMinimum }),
    slots,
    attackTraceId,
    saveTraceId,
  };
}

function evaluateElementalAffinity(
  character: CharacterDocument,
  classLevels: ReadonlyMap<string, number>,
  index: PackageIndex,
  state: EngineState,
): void {
  if (
    (classLevels.get("srd521.class.sorcerer") ?? 0) < 6 ||
    character.build.subclassId !== "srd521.subclass.sorcerer.draconic-sorcery"
  ) {
    return;
  }
  const optionId = character.build.levels
    .flatMap((level) => level.selectedFeatureChoices)
    .find((choice) => choice.choiceId === "srd521.choice.sorcerer.draconic.elemental-affinity")
    ?.optionIds[0];
  const option = optionId === undefined ? undefined : index.entities.get(optionId);
  const parsed =
    option?.kind === "class-option"
      ? elementalAffinityOptionBodySchema.safeParse(option.body)
      : undefined;
  if (option === undefined || parsed?.success !== true) return;

  const { damageType } = parsed.data;
  const bonus = requireNumber(
    state.facts["ability.charisma.modifier"] ?? null,
    "Elemental Affinity Charisma modifier",
  );
  const traceId = "sorcerer.elementalAffinity.spellDamageBonus";
  state.resistances.push(damageType);
  state.facts[traceId] = bonus;
  state.values[traceId] = { value: bonus, traceId };
  state.traces[traceId] = {
    id: traceId,
    result: bonus,
    nodes: [
      {
        id: `${traceId}.choice`,
        operation: "apply-elemental-affinity",
        inputs: [option.id, damageType, state.facts["ability.charisma.modifier"] ?? null],
        output: bonus,
      },
    ],
    sourceReferences: entitySourceReferences(option),
  };
  for (const spell of state.spells) {
    spell.damage = spell.damage.map((damage) =>
      damage.type === damageType
        ? {
            ...damage,
            bonus,
            bonusAppliesToOneRoll: true,
            bonusTraceId: traceId,
          }
        : damage,
    );
  }
}

function magicInitiateChoice(
  character: CharacterDocument,
  state: EngineState,
  choiceId: string,
): string[] {
  const choices = character.build.choices.filter((choice) => choice.choiceId === choiceId);
  if (choices.length > 1) {
    addValidation(
      state,
      "DUPLICATE_MAGIC_INITIATE_CHOICE",
      `${choiceId} must be recorded only once.`,
      ["build.choices"],
    );
  }
  return choices[0]?.optionIds ?? [];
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

function evaluateMagicInitiate(
  character: CharacterDocument,
  index: PackageIndex,
  state: EngineState,
): void {
  for (const featId of character.build.featIds) {
    const feat = index.entities.get(featId);
    if (feat?.kind !== "feat") continue;
    const parsed = magicInitiateFeatBodySchema.safeParse(feat.body);
    if (!parsed.success) continue;
    const body = parsed.data;
    const listClass = index.entities.get(body.spellListClassId);
    const classBody =
      listClass?.kind === "class"
        ? spellcastingClassBodySchema.safeParse(listClass.body)
        : undefined;
    if (classBody?.success !== true) {
      addValidation(
        state,
        "MAGIC_INITIATE_SPELL_LIST_MISSING",
        `${featId} references an unavailable spell list.`,
        ["build.featIds"],
      );
      continue;
    }
    const abilityOptions = magicInitiateChoice(
      character,
      state,
      `${featId}.choice.spellcasting-ability`,
    );
    const abilityId = abilityOptions[0];
    const ability = abilities.find((candidate) => abilityId === `srd521.ability.${candidate}`);
    if (
      abilityOptions.length !== 1 ||
      ability === undefined ||
      !body.spellcastingAbilityChoice.includes(ability)
    ) {
      addValidation(
        state,
        "MAGIC_INITIATE_ABILITY_CHOICE_INVALID",
        `${feat.name.en ?? featId} requires one allowed spellcasting ability.`,
        ["build.choices"],
      );
      continue;
    }
    const cantripIds = magicInitiateChoice(character, state, `${featId}.choice.cantrips`);
    const levelOneSpellIds = magicInitiateChoice(
      character,
      state,
      `${featId}.choice.level-one-spell`,
    );
    const spellList = new Set(classBody.data.spellList);
    const validateSpells = (
      spellIds: string[],
      expectedLevel: number,
      minimum: number,
      maximum: number,
      label: string,
    ): string[] => {
      if (
        spellIds.length < minimum ||
        spellIds.length > maximum ||
        new Set(spellIds).size !== spellIds.length
      ) {
        addValidation(
          state,
          "MAGIC_INITIATE_SPELL_COUNT_INVALID",
          `${feat.name.en ?? featId} requires ${String(minimum)}–${String(maximum)} ${label}.`,
          ["build.choices"],
        );
      }
      return spellIds.filter((spellId) => {
        const spell = index.entities.get(spellId);
        if (
          spell?.kind === "spell" &&
          spellList.has(spellId) &&
          spellBodySchema.parse(spell.body).level === expectedLevel
        ) {
          return true;
        }
        addValidation(
          state,
          "MAGIC_INITIATE_SPELL_INVALID",
          `${spellId} is not a level ${String(expectedLevel)} spell on the ${listClass?.name.en ?? body.spellListClassId} spell list.`,
          ["build.choices"],
        );
        return false;
      });
    };
    const validCantrips = validateSpells(
      cantripIds,
      0,
      body.cantripChoice.minimum,
      body.cantripChoice.maximum,
      "cantrips",
    );
    const validLevelOneSpells = validateSpells(
      levelOneSpellIds,
      1,
      body.levelOneSpellChoice.minimum,
      body.levelOneSpellChoice.maximum,
      "level 1 spells",
    );
    const abilityModifier = requireNumber(
      state.facts[`ability.${ability}.modifier`] ?? null,
      `${feat.name.en ?? featId} spellcasting ability modifier`,
    );
    const proficiencyBonus = requireNumber(
      state.facts.proficiencyBonus ?? null,
      "Proficiency Bonus",
    );
    const attackBonus = abilityModifier + proficiencyBonus;
    const saveDifficultyClass = 8 + abilityModifier + proficiencyBonus;
    const featSlug = featId.split(".").slice(-2).join(".");
    const attackTraceId = `spellcasting.${featSlug}.attackBonus`;
    const saveTraceId = `spellcasting.${featSlug}.saveDifficultyClass`;
    const sources = entitySourceReferences(feat);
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
        nodes: [
          {
            id: `${traceId}.sum`,
            operation,
            inputs: [...inputs],
            output: result,
          },
        ],
        sourceReferences: sources,
      };
    }
    const resourceId = `${featId}.free-cast`;
    const maximum = 1;
    const expended = character.state.expendedResources[resourceId] ?? 0;
    const current = Math.max(0, maximum - expended);
    const resourceTraceId = `${resourceId}.current`;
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
      recharge: [{ event: body.freeCastRecharge, amount: "all" }],
      traceId: resourceTraceId,
    });
    state.facts[`${resourceId}.maximum`] = maximum;
    state.facts[resourceTraceId] = current;
    state.values[`${resourceId}.maximum`] = {
      value: maximum,
      traceId: `${resourceId}.maximum`,
    };
    state.values[resourceTraceId] = { value: current, traceId: resourceTraceId };
    state.traces[`${resourceId}.maximum`] = {
      id: `${resourceId}.maximum`,
      result: maximum,
      nodes: [
        {
          id: `${resourceId}.maximum.grant`,
          operation: "grant-free-spell-cast",
          inputs: [featId],
          output: maximum,
        },
      ],
      sourceReferences: sources,
    };
    state.traces[resourceTraceId] = {
      id: resourceTraceId,
      result: current,
      nodes: [
        {
          id: `${resourceTraceId}.subtract`,
          operation: "subtract-expended",
          inputs: [maximum, expended],
          output: current,
        },
      ],
      sourceReferences: sources,
    };
    const baseCastingOption = {
      sourceId: featId,
      ability,
      attackBonus,
      saveDifficultyClass,
      attackTraceId,
      saveTraceId,
    };
    validCantrips.forEach((spellId) => {
      addMagicInitiateSpell(character, spellId, false, baseCastingOption, index, state);
    });
    validLevelOneSpells.forEach((spellId) => {
      addMagicInitiateSpell(
        character,
        spellId,
        true,
        {
          ...baseCastingOption,
          freeCastResourceId: resourceId,
          freeCastAvailable: current > 0,
        },
        index,
        state,
      );
    });
  }
  state.spells.sort(
    (left, right) => left.level - right.level || left.name.localeCompare(right.name),
  );
}

function ritualCasterChoice(
  character: CharacterDocument,
  state: EngineState,
  choiceId: string,
): string[] {
  const choices = character.build.choices.filter((choice) => choice.choiceId === choiceId);
  if (choices.length > 1) {
    addValidation(
      state,
      "DUPLICATE_RITUAL_CASTER_CHOICE",
      `${choiceId} must be recorded only once.`,
      ["build.choices"],
    );
  }
  return choices[0]?.optionIds ?? [];
}

// Mirrors the engine's Proficiency Bonus expression (evaluateProficiency) for an earlier level,
// used to bound the feat's spell count: equal to the bonus when taken, plus optional additions.
function proficiencyBonusAtLevel(level: number): number {
  return 2 + Math.floor((level - 1) / 4);
}

function evaluateRitualCaster(
  character: CharacterDocument,
  index: PackageIndex,
  state: EngineState,
): void {
  for (const featId of character.build.featIds) {
    const feat = index.entities.get(featId);
    if (feat?.kind !== "feat") continue;
    const parsed2014 = ritualCaster2014FeatBodySchema.safeParse(feat.body);
    if (parsed2014.success) {
      evaluateRitualCaster2014(character, index, state, feat, parsed2014.data);
      continue;
    }
    const parsed = ritualCasterFeatBodySchema.safeParse(feat.body);
    if (!parsed.success) continue;
    const body = parsed.data;
    const featName = feat.name.en ?? featId;

    const increases: Partial<Record<Ability, number>> = {};
    const acquisitionLevels: number[] = [];
    character.build.levels.forEach((level) => {
      for (const selection of level.featSelections ?? []) {
        if (selection.featId !== featId) continue;
        acquisitionLevels.push(level.characterLevel);
        for (const ability of abilities) {
          const increase = selection.abilityScoreIncreases[ability];
          if (increase === undefined) continue;
          increases[ability] = (increases[ability] ?? 0) + increase;
        }
      }
    });
    const increasedAbilities = abilities.filter((ability) => (increases[ability] ?? 0) > 0);
    const castingAbility = increasedAbilities[0];
    const acquiredLevel = acquisitionLevels[0] ?? 0;
    const grantedIncreaseTotal = increasedAbilities.reduce(
      (total, ability) => total + (increases[ability] ?? 0),
      0,
    );
    if (
      acquisitionLevels.length !== 1 ||
      increasedAbilities.length !== 1 ||
      grantedIncreaseTotal !== 1 ||
      castingAbility === undefined ||
      !body.abilityScoreIncreaseAbilities.includes(castingAbility)
    ) {
      addValidation(
        state,
        "RITUAL_CASTER_CASTING_ABILITY_TIE_INVALID",
        `${featName} must be taken with exactly one +1 increase to ${body.abilityScoreIncreaseAbilities.join(", ")}; the increased ability sets its spellcasting ability.`,
        ["build.levels"],
      );
      continue;
    }
    // Level and ability prerequisites are validated by the shared feat-acquisition checks
    // (FEAT_ACQUISITION_PREREQUISITE, FEAT_ABILITY_PREREQUISITE). Reaching this point requires a
    // recorded feat selection, so the spell-count bounds can reference the level it was taken at.
    const proficiencyBonus = requireNumber(
      state.facts.proficiencyBonus ?? null,
      "Proficiency Bonus",
    );
    const minimumCount = proficiencyBonusAtLevel(acquiredLevel);
    const selectedSpellIds = ritualCasterChoice(character, state, `${featId}.choice.ritual-spells`);
    if (
      selectedSpellIds.length < minimumCount ||
      selectedSpellIds.length > proficiencyBonus ||
      new Set(selectedSpellIds).size !== selectedSpellIds.length
    ) {
      addValidation(
        state,
        "RITUAL_CASTER_SPELL_COUNT_INVALID",
        `${featName} grants ${String(minimumCount)}–${String(proficiencyBonus)} level 1 spells with the Ritual tag (Proficiency Bonus ${String(proficiencyBonus)}; feat acquired at level ${String(acquiredLevel)}).`,
        ["build.choices"],
      );
    }
    const spellLevel = body.ritualCaster.maximumSpellLevel;
    const validSpellIds = selectedSpellIds.filter((spellId) => {
      const spell = index.entities.get(spellId);
      if (spell?.kind === "spell") {
        const spellBody = spellBodySchema.parse(spell.body);
        if (spellBody.level === spellLevel && spellBody.ritual) return true;
      }
      addValidation(
        state,
        "RITUAL_CASTER_SPELL_INVALID",
        `${spellId} is not a level ${String(spellLevel)} spell with the ${body.ritualCaster.requiredSpellTag} tag.`,
        ["build.choices"],
      );
      return false;
    });

    const ability = castingAbility;
    const abilityModifier = requireNumber(
      state.facts[`ability.${ability}.modifier`] ?? null,
      `${featName} spellcasting ability modifier`,
    );
    const attackBonus = abilityModifier + proficiencyBonus;
    const saveDifficultyClass = 8 + abilityModifier + proficiencyBonus;
    // Edition-qualified ids: both edition-reference records share the slug "general.ritual-caster",
    // so the full entity id keeps their spellcasting calculations distinct on a sheet that
    // carries both variants at once.
    const attackTraceId = `spellcasting.${featId}.attackBonus`;
    const saveTraceId = `spellcasting.${featId}.saveDifficultyClass`;
    const sources = entitySourceReferences(feat);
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
        nodes: [
          {
            id: `${traceId}.sum`,
            operation,
            inputs: [...inputs],
            output: result,
          },
        ],
        sourceReferences: sources,
      };
    }
    const resourceId = `${featId}.free-cast`;
    const maximum = 1;
    const expended = character.state.expendedResources[resourceId] ?? 0;
    const current = Math.max(0, maximum - expended);
    const resourceTraceId = `${resourceId}.current`;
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
      recharge: [{ event: body.ritualCaster.quickRitualRecharge, amount: "all" }],
      traceId: resourceTraceId,
    });
    state.facts[`${resourceId}.maximum`] = maximum;
    state.facts[resourceTraceId] = current;
    state.values[`${resourceId}.maximum`] = { value: maximum, traceId: `${resourceId}.maximum` };
    state.values[resourceTraceId] = { value: current, traceId: resourceTraceId };
    state.traces[`${resourceId}.maximum`] = {
      id: `${resourceId}.maximum`,
      result: maximum,
      nodes: [
        {
          id: `${resourceId}.maximum.grant`,
          operation: "grant-free-spell-cast",
          inputs: [featId],
          output: maximum,
        },
      ],
      sourceReferences: sources,
    };
    state.traces[resourceTraceId] = {
      id: resourceTraceId,
      result: current,
      nodes: [
        {
          id: `${resourceTraceId}.subtract`,
          operation: "subtract-expended",
          inputs: [maximum, expended],
          output: current,
        },
      ],
      sourceReferences: sources,
    };
    const baseCastingOption: NonNullable<SpellSummary["castingOptions"]>[number] = {
      sourceId: featId,
      ability,
      attackBonus,
      saveDifficultyClass,
      attackTraceId,
      saveTraceId,
    };
    validSpellIds.forEach((spellId) => {
      addMagicInitiateSpell(
        character,
        spellId,
        true,
        {
          ...baseCastingOption,
          freeCastResourceId: resourceId,
          freeCastAvailable: current > 0,
        },
        index,
        state,
      );
    });
  }
  state.spells.sort(
    (left, right) => left.level - right.level || left.name.localeCompare(right.name),
  );
}

// 2014-variant evaluation: one chosen class spell list; a book of exactly initialSpellCount
// level-maximumInitialSpellLevel Ritual spells from that list; and an optional research record
// adding further Ritual spells from the same list at spell levels up to half the character's
// level, rounded up. The chosen class's spellcasting ability casts the book; grants are not
// prepared — they carry a free-at-will casting option that ritual casting requests use without
// expending a slot or a resource (docs/rules-engine/ritual-caster-2014.md).
function evaluateRitualCaster2014(
  character: CharacterDocument,
  index: PackageIndex,
  state: EngineState,
  feat: ContentEntity,
  body: z.infer<typeof ritualCaster2014FeatBodySchema>,
): void {
  const featId = feat.id;
  const featName = feat.name.en ?? featId;
  const chosenListIds = ritualCasterChoice(character, state, `${featId}.choice.spell-list-class`);
  const listClassId = chosenListIds[0];
  const listClass = listClassId === undefined ? undefined : index.entities.get(listClassId);
  const classBody =
    listClass?.kind === "class" ? spellcastingClassBodySchema.safeParse(listClass.body) : undefined;
  if (
    chosenListIds.length !== 1 ||
    listClassId === undefined ||
    !body.ritualCaster.classListOptions.includes(listClassId) ||
    listClass?.kind !== "class" ||
    classBody?.success !== true
  ) {
    addValidation(
      state,
      "RITUAL_CASTER_CLASS_CHOICE_INVALID",
      `${featName} must choose exactly one of its allowed class spell lists.`,
      ["build.choices"],
    );
    return;
  }
  const spellList = new Set(classBody.data.spellList);
  const ability = classBody.data.spellcastingAbility;
  const characterLevel = character.build.levels.length;
  const researchMaximumLevel = Math.ceil(characterLevel / 2);

  const initialSpellIds = ritualCasterChoice(character, state, `${featId}.choice.ritual-spells`);
  if (
    initialSpellIds.length !== body.ritualCaster.initialSpellCount ||
    new Set(initialSpellIds).size !== initialSpellIds.length
  ) {
    addValidation(
      state,
      "RITUAL_CASTER_INITIAL_COUNT_INVALID",
      `${featName}'s ritual book must start with exactly ${String(body.ritualCaster.initialSpellCount)} distinct spells of level ${String(body.ritualCaster.maximumInitialSpellLevel)} or lower.`,
      ["build.choices"],
    );
  }
  const researchSpellIds = ritualCasterChoice(
    character,
    state,
    `${featId}.choice.ritual-book-research`,
  );
  if (
    new Set(researchSpellIds).size !== researchSpellIds.length ||
    researchSpellIds.some((spellId) => initialSpellIds.includes(spellId))
  ) {
    addValidation(
      state,
      "RITUAL_CASTER_RESEARCH_DUPLICATE",
      `${featName}'s researched spells must be distinct and not already in its initial ritual book.`,
      ["build.choices"],
    );
  }
  const bookSpellIsValid = (spellId: string, maximumLevel: number): boolean => {
    const spell = index.entities.get(spellId);
    if (spell?.kind === "spell") {
      const spellBody = spellBodySchema.parse(spell.body);
      if (spellList.has(spellId) && spellBody.ritual && spellBody.level <= maximumLevel)
        return true;
    }
    addValidation(
      state,
      "RITUAL_CASTER_SPELL_INVALID",
      `${spellId} is not a level ${String(maximumLevel)} or lower spell with the ${body.ritualCaster.requiredSpellTag} tag on the ${listClass.name.en ?? listClassId} spell list.`,
      ["build.choices"],
    );
    return false;
  };
  const validBookSpellIds = initialSpellIds
    .filter((spellId) => bookSpellIsValid(spellId, body.ritualCaster.maximumInitialSpellLevel))
    .concat(researchSpellIds.filter((spellId) => bookSpellIsValid(spellId, researchMaximumLevel)));

  const abilityModifier = requireNumber(
    state.facts[`ability.${ability}.modifier`] ?? null,
    `${featName} spellcasting ability modifier`,
  );
  const proficiencyBonus = requireNumber(state.facts.proficiencyBonus ?? null, "Proficiency Bonus");
  const attackBonus = abilityModifier + proficiencyBonus;
  const saveDifficultyClass = 8 + abilityModifier + proficiencyBonus;
  const attackTraceId = `spellcasting.${featId}.attackBonus`;
  const saveTraceId = `spellcasting.${featId}.saveDifficultyClass`;
  const sources = entitySourceReferences(feat);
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
      nodes: [
        {
          id: `${traceId}.sum`,
          operation,
          inputs: [...inputs],
          output: result,
        },
      ],
      sourceReferences: sources,
    };
  }
  // The 2014 book is only used through ritual casting requests: the record grants no resource-based
  // or at-will non-ritual free casting, so no free-cast fields are set here. A `useFreeCast`
  // request against a book spell fails with SPELL_FREE_CAST_UNAVAILABLE, and the transition's
  // `asRitual` branch never reaches the preparation check.
  const castingOption: NonNullable<SpellSummary["castingOptions"]>[number] = {
    sourceId: featId,
    ability,
    attackBonus,
    saveDifficultyClass,
    attackTraceId,
    saveTraceId,
  };
  validBookSpellIds.forEach((spellId) => {
    addMagicInitiateSpell(character, spellId, false, castingOption, index, state);
  });
}

/** The features that classes and the subclass grant at these levels. */
function classFeatures(levels: ReadonlyMap<string, number>, index: PackageIndex): Set<string> {
  return new Set(index.read("featuresOf", [Object.fromEntries(levels)]) as string[]);
}

function applicableRules(
  index: PackageIndex,
  granted: ReadonlySet<string>,
): { ir: AuthoringIr; rule: DraftRule }[] {
  return index.authoringIr.flatMap((ir) =>
    granted.has(ir.id) ? ir.proposedRules.map((rule) => ({ ir, rule })) : [],
  );
}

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
  const statuses = (read("activeStatuses") as ContentEntity[]).map((entity) => ({
    entity,
    body: magicEquipmentBodySchema.parse(entity.body),
  }));
  const granted = new Set(read("grantedIds") as string[]);
  run("conditions");
  const rules = applicableRules(index, granted);
  run("abilities");
  run("equipment");
  run("statusResistances");
  run("walkingSpeed");
  run("ruleSpeeds");
  run("statusMovement");
  run("statusActions");
  run("savingThrowAuras");
  run("ruleRolls");
  evaluateD20Tests(
    character,
    origins,
    index,
    state,
    input.context,
    [
      ...(read("equipmentRollEffects") as D20RollEffect[]),
      ...speciesRollEffects(origins, input.context),
      ...(read("ruleRollEffects", [state]) as D20RollEffect[]),
      ...(read("activeRollEffects") as D20RollEffect[]),
    ],
    [
      ...(read("ruleTestModifiers", [state]) as D20TestModifier[]),
      ...(read("conditionModifiers") as D20TestModifier[]),
      ...(read("statusModifiers") as D20TestModifier[]),
      ...(read("auraModifiers", [state]) as D20TestModifier[]),
    ],
    read("testBonusDice") as D20TestBonusDice[],
  );
  evaluateHitPoints(character, rules, granted, index, state, statuses);
  evaluateSpellcasting(character, classLevels, granted, index, state);
  evaluateElementalAffinity(character, classLevels, index, state);
  evaluateMagicInitiate(character, index, state);
  evaluateRitualCaster(character, index, state);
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
