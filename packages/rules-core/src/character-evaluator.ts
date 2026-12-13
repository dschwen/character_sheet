import { z } from "zod";
import { resolveToolGrants } from "./tool-proficiencies.js";
import { preparedSpellLists } from "./prepared-spell-lists.js";
import { validateFeatureOptionChoices, validFeatureOptionIds } from "./feature-option-choices.js";
import { validateExpertiseChoices } from "./expertise-choices.js";
import { resolveAttunement } from "./attunement.js";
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
  type InventoryItem,
} from "@dnd/character-model";
import {
  classFeatureChoiceSchema,
  featureAutomationBodySchema,
  isEditionReferenceSpan,
  weaponPropertyBodySchema,
  savingThrowAuraRecipientSchema,
  savingThrowRerollSchema,
  failedSaveRerollSchema,
  actionTargetingSchema,
  onHitExtraDamageSchema,
  heroicInspirationGrantSchema,
  reactionAttackSchema,
  featAcquisitionMetadataSchema,
  featureChoiceEnabled,
  weaponDamageRollChoiceSchema,
  toolBodySchema,
  grappleBenefitsSchema,
  type AuthoringIr,
  type ContentEntity,
  type DraftRule,
  type Expr,
  type Predicate,
} from "@dnd/content-schema";
import type {
  ActionSummary,
  AttackSummary,
  AttackDamageRiderSummary,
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
  MovementCapabilitySummary,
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

const conditionBodySchema = z
  .object({
    description: z.string(),
    grantsConditions: z.array(z.string()).default([]),
    speedMaximum: z.number().nonnegative().optional(),
    speedModifierPerLevel: z.number().int().optional(),
    d20ModifierPerLevel: z.number().int().optional(),
    d20RollEffects: z.array(d20RollEffectBodySchema).default([]),
    disablesActions: z.boolean().default(false),
    breaksConcentration: z.boolean().default(false),
    automaticFailedSavingThrows: z.array(z.enum(abilities)).default([]),
    damageResistances: z.array(z.string()).default([]),
    conditionImmunities: z.array(z.string()).default([]),
  })
  .passthrough();

type ConditionBody = z.infer<typeof conditionBodySchema>;

interface ActiveCondition {
  readonly entity: ContentEntity;
  readonly body: ConditionBody;
  readonly explicit: boolean;
}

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

const damageBodySchema = z
  .object({
    diceCount: z.number().int().positive().nullable(),
    diceSize: z.number().int().positive().nullable(),
    flat: z.number().int().nonnegative().nullable(),
    type: z.string().min(1),
  })
  .strict();
const weaponBodySchema = z
  .object({
    category: z.enum(["simple", "martial"]),
    attackType: z.enum(["melee", "ranged"]),
    damage: damageBodySchema,
    versatileDamage: z
      .object({ diceCount: z.number().int().positive(), diceSize: z.number().int().positive() })
      .strict()
      .optional(),
    properties: z.array(z.string()),
    mastery: z.string().min(1),
    range: z
      .object({
        normal: z.number().int().positive(),
        long: z.number().int().positive(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();
const armorClassBodySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("fixed"), base: z.number().int() }).strict(),
  z
    .object({
      kind: z.literal("formula"),
      base: z.number().int(),
      dexterityCap: z.number().int().nullable(),
    })
    .strict(),
  z.object({ kind: z.literal("bonus"), bonus: z.number().int() }).strict(),
]);
const armorBodySchema = z
  .object({
    category: z.enum(["light", "medium", "heavy", "shield"]),
    armorClass: armorClassBodySchema,
    strengthRequirement: z.number().int().positive().nullable(),
    stealthDisadvantage: z.boolean(),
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
const warlockProgressionBodySchema = z
  .object({
    progression: z.array(
      z.object({
        level: z.number().int().min(1).max(20),
        eldritchInvocations: z.number().int().nonnegative(),
      }),
    ),
  })
  .passthrough();
const warlockInvocationBodySchema = z
  .object({
    choiceId: z.literal("srd521.choice.warlock.eldritch-invocation"),
    minimumWarlockLevel: z.number().int().min(1).max(20),
    prerequisiteInvocationIds: z.array(z.string().min(1)).default([]),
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
const rechargeRuleSchema = z
  .object({
    event: z.enum(["short-rest", "long-rest", "initiative", "dawn", "manual"]),
    amount: z.union([z.number().nonnegative(), z.literal("all")]),
  })
  .strict();
const authoredRechargeRuleSchema = rechargeRuleSchema.extend({
  classId: z.string().min(1).optional(),
  minimumClassLevel: z.number().int().min(1).max(20).optional(),
});
const resourceParametersSchema = z
  .object({ recharge: z.array(authoredRechargeRuleSchema).default([]) })
  .passthrough();
const actionParametersSchema = z
  .object({
    grantsHeroicInspiration: heroicInspirationGrantSchema.optional(),
    reactionAttack: reactionAttackSchema.optional(),
    actionEconomy: z.string().optional(),
    targeting: actionTargetingSchema.optional(),
    assistedInstructions: z.array(z.string().min(1)).optional(),
    savingThrowReroll: savingThrowRerollSchema.optional(),
    failedSaveReroll: failedSaveRerollSchema.optional(),
    spends: z.number().int().positive().optional(),
    resourceId: z.string().min(1).optional(),
    activatesEffectId: z.string().min(1).optional(),
    spellId: z.string().min(1).optional(),
    extraDamage: onHitExtraDamageSchema.optional(),
    requirements: z.array(z.string().min(1)).optional(),
    setsSpeed: z.number().nonnegative().optional(),
    sneakAttackDiceCost: z.number().int().positive().optional(),
    savingThrow: z
      .object({
        ability: z.enum(abilities),
        difficultyClassFact: z.string().min(1),
      })
      .strict()
      .optional(),
    damageReductionFraction: z.number().positive().max(1).optional(),
    restoresResource: z
      .object({
        resourceId: z.string().min(1),
        amountFact: z.string().min(1),
        fraction: z.number().positive().default(1),
        round: z.enum(["down", "up"]).default("down"),
      })
      .strict()
      .optional(),
    restoresSpellSlots: z
      .object({
        amountFact: z.string().min(1),
        fraction: z.number().positive().default(1),
        round: z.enum(["down", "up"]).default("down"),
        slotLevelFact: z.string().min(1),
      })
      .strict()
      .optional(),
    variableSpend: z.object({ minimum: z.number().int().positive() }).strict().optional(),
    healing: z
      .union([
        z
          .object({
            diceCount: z.number().int().positive(),
            diceSize: z.number().int().positive().optional(),
            bonusFact: z.string().min(1),
            minimum: z.number().int().nonnegative().optional(),
          })
          .strict(),
        z.object({ perResourcePoint: z.number().positive() }).strict(),
      ])
      .optional(),
    damageReroll: z
      .object({
        rolls: z.number().int().min(2),
        choose: z.string().min(1),
        appliesTo: z.string().min(1),
      })
      .strict()
      .optional(),
    grantsAction: z.string().min(1).optional(),
    excludes: z.array(z.string().min(1)).optional(),
    checkBonus: z
      .object({
        diceCount: z.number().int().positive(),
        diceSize: z.number().int().positive().optional(),
        diceSizeFromExpression: z.literal(true).optional(),
        mode: z.enum(["add", "subtract"]).default("add"),
        appliesTo: z.array(z.string().min(1)).default([]),
        afterRoll: z.literal(true).optional(),
      })
      .strict()
      .superRefine((bonus, context) => {
        if ((bonus.diceSize === undefined) === (bonus.diceSizeFromExpression === undefined)) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Check bonuses require one static or expression-derived die size",
          });
        }
      })
      .optional(),
    refundIfCheckStillFails: z.boolean().optional(),
    movement: z
      .object({
        speedFraction: z.number().positive(),
        provokesOpportunityAttacks: z.boolean(),
      })
      .strict()
      .optional(),
  })
  .passthrough();
const resistanceParametersSchema = z.object({ damageTypes: z.array(z.string()) }).passthrough();
const validationParametersSchema = z
  .object({
    forbids: z.array(z.string()).default([]),
    severity: z.enum(["error", "warning", "info"]).default("error"),
  })
  .passthrough();

interface EngineState {
  readonly facts: Record<string, JsonScalar>;
  readonly values: Record<string, DerivedValue>;
  readonly traces: Record<string, CalculationTrace>;
  readonly validations: ValidationMessage[];
  readonly resources: ResourceInstance[];
  readonly actions: ActionSummary[];
  readonly resistances: Set<string>;
  readonly proficiencies: {
    readonly savingThrows: Record<string, ProficiencyEntry>;
    readonly skills: Record<string, ProficiencyEntry>;
  };
  readonly d20Tests: Record<string, D20TestSummary>;
  readonly inventory: InventoryItemSummary[];
  readonly attacks: AttackSummary[];
  readonly spells: SpellSummary[];
  spellcasting?: SpellcastingSummary;
}

interface PackageIndex {
  readonly entities: Map<string, ContentEntity>;
  readonly authoringIr: AuthoringIr[];
  readonly tables: Record<string, Readonly<Record<string, JsonScalar>>>;
  readonly packages: LoadedRulesPackage[];
}

interface ResolvedInventoryItem {
  readonly item: InventoryItem;
  readonly entity?: ContentEntity;
  readonly equipped: boolean;
}

interface EquipmentContext {
  readonly items: ResolvedInventoryItem[];
  readonly armorTraining: ReadonlySet<string>;
  readonly weaponProficiencies: ReadonlySet<string>;
  readonly conditionalWeaponProficiencies: z.infer<
    typeof classBodySchema
  >["conditionalWeaponProficiencies"];
  readonly rollEffects: D20RollEffect[];
}

interface OriginContext {
  readonly background?: ContentEntity;
  readonly backgroundBody?: z.infer<typeof backgroundBodySchema>;
  readonly species?: ContentEntity;
  readonly speciesBody?: z.infer<typeof speciesBodySchema>;
}

function grantedAuraConditionImmunities(granted: ReadonlySet<string>, index: PackageIndex) {
  const features = [...granted].flatMap((id) => {
    const entity = index.entities.get(id);
    const body = featureAutomationBodySchema.safeParse(entity?.body);
    return entity !== undefined && body.success ? [{ entity, body: body.data }] : [];
  });
  return features.flatMap(({ entity, body }) =>
    body.auraConditionImmunities.flatMap((enhancement) => {
      const source = features.find(
        (feature) => feature.body.savingThrowAura?.auraId === enhancement.auraId,
      );
      const aura = source?.body.savingThrowAura;
      return source === undefined || aura === undefined
        ? []
        : [{ entity, enhancement, aura, auraSource: source.entity }];
    }),
  );
}

function resolveActiveConditions(
  character: CharacterDocument,
  index: PackageIndex,
  state: EngineState,
  statuses: readonly ActiveStatus[],
  granted: ReadonlySet<string>,
): ActiveCondition[] {
  const active = new Map<string, ActiveCondition>();
  const pending = [
    ...character.state.conditionIds,
    ...statuses.flatMap(({ body }) => body.grantsConditions),
  ];
  if (
    character.state.currentHitPoints === 0 &&
    character.state.dead !== true &&
    character.state.deathSaveFailures < 3 &&
    character.state.exhaustion < 6
  )
    pending.push("srd521.condition.unconscious");
  if (character.state.exhaustion > 0) pending.push("srd521.condition.exhaustion");
  while (pending.length > 0) {
    const conditionId = pending.shift();
    if (conditionId === undefined || active.has(conditionId)) continue;
    const entity = index.entities.get(conditionId);
    if (entity?.kind !== "condition") {
      addValidation(
        state,
        "ACTIVE_CONDITION_INVALID",
        `${conditionId} is not a loaded condition.`,
        ["state.conditionIds"],
      );
      continue;
    }
    const body = conditionBodySchema.parse(entity.body);
    active.set(conditionId, {
      entity,
      body,
      explicit:
        character.state.conditionIds.includes(conditionId) ||
        (conditionId === "srd521.condition.exhaustion" && character.state.exhaustion > 0),
    });
    pending.push(...body.grantsConditions);
  }
  const immunitySources = [
    ...[...active.values()].flatMap((condition) =>
      condition.body.conditionImmunities.map((conditionId) => ({
        conditionId,
        source: condition.entity,
      })),
    ),
    ...statuses.flatMap((status) =>
      status.body.conditionImmunities.map((conditionId) => ({
        conditionId,
        source: status.entity,
      })),
    ),
    ...[...granted].flatMap((entityId) => {
      const entity = index.entities.get(entityId);
      if (entity === undefined) return [];
      const body = featureAutomationBodySchema.safeParse(entity.body);
      if (!body.success) return [];
      return body.data.activeEffectConditionImmunities.flatMap((immunity) =>
        character.state.activeEffectIds.includes(immunity.activeEffectId)
          ? immunity.conditionIds.map((conditionId) => ({ conditionId, source: entity }))
          : [],
      );
    }),
  ];
  function suppressCondition(
    conditionId: string,
    source: ContentEntity,
    otherSources: ContentEntity[] = [],
  ): void {
    const blocked = active.get(conditionId);
    if (blocked !== undefined) {
      if (blocked.explicit) {
        addValidation(
          state,
          "CONDITION_BLOCKED_BY_IMMUNITY",
          `${source.name.en ?? source.id} prevents ${conditionId} from applying.`,
          ["state.conditionIds"],
          "warning",
        );
      }
      active.delete(conditionId);
      const traceId = `condition.${conditionId.slice(conditionId.lastIndexOf(".") + 1)}.suppressed`;
      state.traces[traceId] = {
        id: traceId,
        result: false,
        nodes: [
          {
            id: `${traceId}.immunity`,
            operation: "suppress-condition-without-removing-state",
            inputs: [conditionId, source.id],
            output: false,
          },
        ],
        sourceReferences: [source, ...otherSources, blocked.entity].flatMap(entitySourceReferences),
      };
    }
  }
  for (const { conditionId, source } of immunitySources) suppressCondition(conditionId, source);
  for (const { entity, enhancement, aura, auraSource } of grantedAuraConditionImmunities(
    granted,
    index,
  )) {
    if (aura.inactiveConditionIds.some((id) => active.has(id))) continue;
    for (const conditionId of enhancement.conditionIds)
      suppressCondition(conditionId, entity, [auraSource]);
  }
  for (const conditionId of active.keys()) {
    state.facts[`condition.${conditionId.slice(conditionId.lastIndexOf(".") + 1)}.active`] = true;
  }
  return [...active.values()];
}

function evaluateGrantedActionEnhancements(
  granted: ReadonlySet<string>,
  index: PackageIndex,
  state: EngineState,
): void {
  for (const entityId of granted) {
    const entity = index.entities.get(entityId);
    if (entity === undefined) continue;
    const body = featureAutomationBodySchema.safeParse(entity.body);
    if (!body.success) continue;
    for (const enhancement of body.data.actionEnhancements) {
      const action = state.actions.find((candidate) => candidate.id === enhancement.actionId);
      if (action === undefined) continue;
      action.parameters = {
        ...(action.parameters ?? {}),
        ...(enhancement.endsConditionIds.length === 0
          ? {}
          : {
              endsConditionIds: [
                ...new Set([
                  ...((action.parameters?.endsConditionIds as string[] | undefined) ?? []),
                  ...enhancement.endsConditionIds,
                ]),
              ],
            }),
        ...(enhancement.movement === undefined ? {} : { movement: enhancement.movement }),
      };
      state.traces[action.traceId]?.sourceReferences.push(...entitySourceReferences(entity));
    }
  }
}

function evaluateActionMovement(state: EngineState): void {
  const speed = state.values["speed.walking"];
  if (speed === undefined || typeof speed.value !== "number") return;
  for (const action of state.actions) {
    const movement = action.parameters?.movement;
    if (movement === null || typeof movement !== "object" || Array.isArray(movement)) continue;
    const fraction = movement.speedFraction;
    if (typeof fraction !== "number") continue;
    const maximumFeet = Math.floor(speed.value * fraction);
    const traceId = `${action.id}.maximumMovement`;
    action.parameters = {
      ...action.parameters,
      movement: { ...movement, maximumFeet, traceId },
    };
    state.facts[traceId] = maximumFeet;
    state.values[traceId] = { value: maximumFeet, traceId };
    state.traces[traceId] = {
      id: traceId,
      result: maximumFeet,
      nodes: [
        {
          id: `${traceId}.fraction`,
          operation: "multiply-speed-fraction",
          inputs: [speed.value, fraction],
          output: speed.value * fraction,
        },
        {
          id: `${traceId}.round-down`,
          operation: "floor",
          inputs: [speed.value * fraction],
          output: maximumFeet,
        },
      ],
      sourceReferences: [
        ...(state.traces[action.traceId]?.sourceReferences ?? []),
        ...(state.traces[speed.traceId]?.sourceReferences ?? []),
      ],
    };
    state.traces[action.traceId]?.nodes.push({
      id: `${action.traceId}.movement`,
      operation: "optional-action-movement",
      inputs: [speed.value, fraction],
      output: maximumFeet,
      label: `May move up to ${String(maximumFeet)} feet; movement remains manual.`,
    });
  }
}

function evaluateGrantedAttackEnhancements(
  granted: ReadonlySet<string>,
  index: PackageIndex,
  state: EngineState,
): void {
  const unarmed = state.attacks.find((attack) => attack.id === "attack.unarmed-strike");
  if (unarmed === undefined) return;
  const alternatives = [...granted].flatMap((id) => {
    const body = featureAutomationBodySchema.safeParse(index.entities.get(id)?.body);
    return body.success ? body.data.unarmedStrikeDamageTypes : [];
  });
  if (alternatives.length > 0) {
    unarmed.damage.alternativeTypes = [...new Set(alternatives)].filter(
      (type) => type !== unarmed.damage.type,
    );
  }
}

function statusActiveFact(id: string): string {
  const slug = id.slice(id.lastIndexOf(".") + 1);
  return `status.${slug.replace(/-([a-z])/g, (_match, letter: string) => letter.toUpperCase())}.active`;
}

function resolveActiveStatuses(
  character: CharacterDocument,
  index: PackageIndex,
  state: EngineState,
): ActiveStatus[] {
  for (const entity of index.entities.values()) {
    if (entity.kind === "status") {
      state.facts[`status.${entity.id.slice(entity.id.lastIndexOf(".") + 1)}.active`] = false;
      state.facts[statusActiveFact(entity.id)] = false;
    }
  }
  return [...new Set(character.state.activeEffectIds)].flatMap((effectId) => {
    const entity = index.entities.get(effectId);
    if (entity?.kind !== "status") return [];
    const body = statusBodySchema.parse(entity.body);
    state.facts[`status.${entity.id.slice(entity.id.lastIndexOf(".") + 1)}.active`] = true;
    state.facts[statusActiveFact(entity.id)] = true;
    Object.assign(state.facts, body.factGrants);
    return [{ entity, body }];
  });
}

const healingPotionEquipmentSchema = z.object({ healingPotion: healingPotionSchema });

function resolveMagicEquipment(
  character: CharacterDocument,
  index: PackageIndex,
  state: EngineState,
) {
  const items = character.loadout.inventory.flatMap((item) => {
    const entity = index.entities.get(item.entityId);
    if (
      entity === undefined ||
      (entity.kind !== "magic-item" && !healingPotionEquipmentSchema.safeParse(entity.body).success)
    )
      return [];
    return [{ item, entity, body: magicEquipmentBodySchema.parse(entity.body) }];
  });
  const attunableItems = Object.fromEntries(
    items
      .filter(({ body }) => body.requiresAttunement)
      .map(({ entity }) => [entity.id, entity.name.en ?? entity.id]),
  );
  const attunement = resolveAttunement(character.loadout, attunableItems);
  for (const { reason } of attunement.rejected)
    addValidation(state, "INVALID_ATTUNEMENT", reason, ["loadout.attunedItemIds"]);

  const equippedIds = new Set(character.loadout.equippedItemIds);
  const occupiedSlots = new Set<string>();
  const grantedEntities = new Set<string>();
  const statuses: ActiveStatus[] = [];
  const summaries = new Map<
    string,
    Pick<
      InventoryItemSummary,
      | "requiresAttunement"
      | "attuned"
      | "magicActive"
      | "power"
      | "timedPower"
      | "healingPotion"
      | "statusPotionId"
    >
  >();
  for (const { item, entity, body } of items) {
    if (body.statusPotionId !== undefined) {
      summaries.set(item.id, { statusPotionId: body.statusPotionId });
      continue;
    }
    if (body.healingPotion !== undefined) {
      summaries.set(item.id, { healingPotion: body.healingPotion });
      continue;
    }
    const equipped = equippedIds.has(item.id);
    const attuned = attunement.attuned.some(({ id }) => id === item.id);
    const slotOccupied =
      equipped && body.wearSlot !== undefined && occupiedSlots.has(body.wearSlot);
    if (slotOccupied) {
      addValidation(
        state,
        "MULTIPLE_MAGIC_ITEMS_IN_WEAR_SLOT",
        `Only one item can occupy the ${body.wearSlot ?? ""} slot.`,
        ["loadout.equippedItemIds"],
      );
    }
    if (equipped && body.wearSlot !== undefined) occupiedSlots.add(body.wearSlot);
    const eligible = equipped && !slotOccupied && (!body.requiresAttunement || attuned);
    let timedPower: InventoryItemSummary["timedPower"];
    if (body.timedPower !== undefined) {
      const maximum = body.timedPower.maximumRounds;
      const remainingRounds = Math.min(maximum, item.timedPowerState?.remainingRounds ?? maximum);
      const available = eligible && remainingRounds > 0;
      timedPower = {
        ...body.timedPower,
        remainingRounds,
        available,
        active: available && item.timedPowerState?.active === true,
      };
    }
    const magicActive =
      eligible &&
      !grantedEntities.has(entity.id) &&
      (timedPower === undefined || timedPower.active);
    let power: InventoryItemSummary["power"];
    if (body.power !== undefined) {
      const { charges } = body.power;
      const current = Math.min(item.charges ?? charges?.maximum ?? 0, charges?.maximum ?? 0);
      const chargeSummary =
        charges === undefined
          ? undefined
          : {
              maximum: charges.maximum,
              maximumSpend: charges.maximumSpend,
              dawnDieSize: charges.dawnDieSize,
              dawnBonus: charges.dawnBonus,
              ...(charges.lastChargeDieSize === undefined
                ? {}
                : { lastChargeDieSize: charges.lastChargeDieSize }),
              ...(charges.destroyedOn === undefined ? {} : { destroyedOn: charges.destroyedOn }),
              current,
            };
      const available = eligible && (charges === undefined || current > 0);
      if ("savingThrowAbility" in body.power) {
        power = {
          kind: "saving-throw-reaction",
          ability: body.power.savingThrowAbility,
          available,
          ...(chargeSummary === undefined ? {} : { charges: chargeSummary }),
        };
      } else {
        const { spellId, selfStatusId, baseDarts } = body.power;
        const spell = index.entities.get(spellId);
        power = {
          kind: "spell",
          spellId,
          spellName: spell?.name.en ?? spellId,
          available: available && spell?.kind === "spell",
          ...(selfStatusId === undefined ? {} : { selfStatusId }),
          ...(baseDarts === undefined ? {} : { baseDarts }),
          ...(chargeSummary === undefined ? {} : { charges: chargeSummary }),
        };
      }
    }
    summaries.set(item.id, {
      requiresAttunement: body.requiresAttunement,
      attuned,
      magicActive,
      ...(power === undefined ? {} : { power }),
      ...(timedPower === undefined ? {} : { timedPower }),
    });
    if (magicActive) {
      grantedEntities.add(entity.id);
      statuses.push({ entity, body });
      Object.assign(state.facts, body.factGrants);
    }
  }
  return { statuses, summaries };
}

function conditionRollEffects(conditions: readonly ActiveCondition[]): D20RollEffect[] {
  const testsByScope: Record<string, readonly string[]> = {
    "saving-throw": [...abilities.map((ability) => `savingThrow.${ability}`), "savingThrow.death"],
    "ability-checks": [
      ...abilities.map((ability) => `abilityCheck.${ability}`),
      ...skillDefinitions.map((skill) => `skill.${skill.id}`),
    ],
    initiative: ["initiative"],
  };
  return conditions.flatMap(({ entity, body }) =>
    body.d20RollEffects.flatMap((effect) => {
      if (effect.scope === "attack-rolls") return [];
      const testIds =
        effect.scope === "saving-throw" && effect.ability !== undefined
          ? [`savingThrow.${effect.ability}`]
          : (testsByScope[effect.scope] ?? []);
      return testIds.map((testId) => ({
        testId,
        kind: effect.kind,
        source: entity.id,
      }));
    }),
  );
}

function statusRollEffects(
  character: CharacterDocument,
  statuses: readonly ActiveStatus[],
): D20RollEffect[] {
  const testsByScope: Record<string, readonly string[]> = {
    "saving-throw": [...abilities.map((ability) => `savingThrow.${ability}`), "savingThrow.death"],
    "ability-checks": [
      ...abilities.map((ability) => `abilityCheck.${ability}`),
      ...skillDefinitions.map((skill) => `skill.${skill.id}`),
    ],
    initiative: ["initiative"],
  };
  return statuses.flatMap(({ entity, body }) => {
    const choice = body.abilityCheckAdvantageChoices.find(
      (ability) => ability === character.state.activeEffectSelections[entity.id],
    );
    const abilityChecks =
      choice === undefined
        ? []
        : [
            `abilityCheck.${choice}`,
            ...skillDefinitions
              .filter(({ ability }) => ability === choice)
              .map(({ id }) => `skill.${id}`),
            ...(choice === "dexterity" ? ["initiative"] : []),
          ].map((testId) => ({ testId, kind: "advantage" as const, source: entity.id }));
    const otherRollEffects = body.d20RollEffects.flatMap((effect) => {
      if (effect.scope === "attack-rolls") return [];
      const testIds =
        effect.scope === "saving-throw" && effect.ability !== undefined
          ? [`savingThrow.${effect.ability}`]
          : (testsByScope[effect.scope] ?? []);
      return testIds.map((testId) => ({
        testId,
        kind: effect.kind,
        source: entity.id,
      }));
    });
    return [...abilityChecks, ...otherRollEffects];
  });
}

interface D20TestBonusDice extends D20BonusDice {
  readonly testId: string;
  readonly sourceReferences: SourceReference[];
}

function statusBonusDice(
  character: CharacterDocument,
  statuses: readonly ActiveStatus[],
): { tests: D20TestBonusDice[]; attacks: D20BonusDice[] } {
  const tests: D20TestBonusDice[] = [];
  const attacks: D20BonusDice[] = [];
  const abilityCheckIds = [
    ...abilities.map((ability) => `abilityCheck.${ability}`),
    ...skillDefinitions.map((skill) => `skill.${skill.id}`),
  ];
  for (const { entity, body } of statuses) {
    for (const bonus of body.d20BonusDice) {
      const dice = {
        diceCount: bonus.diceCount,
        diceSize: bonus.diceSize,
        source: entity.name.en ?? entity.id,
      };
      if (bonus.scope === "attack-rolls") {
        attacks.push(dice);
        continue;
      }
      let testIds: readonly string[];
      if (bonus.selection === "skill") {
        const selected = character.state.activeEffectSelections[entity.id];
        testIds = selected?.startsWith("skill.") === true ? [selected] : [];
      } else if (bonus.scope === "ability-checks") {
        testIds = abilityCheckIds;
      } else if (bonus.scope === "saving-throw") {
        testIds =
          bonus.ability === undefined
            ? [...abilities.map((ability) => `savingThrow.${ability}`), "savingThrow.death"]
            : [`savingThrow.${bonus.ability}`];
      } else {
        testIds = ["initiative"];
      }
      tests.push(
        ...testIds.map((testId) => ({
          ...dice,
          testId,
          sourceReferences: entitySourceReferences(entity),
        })),
      );
    }
  }
  return { tests, attacks };
}

function evaluateStatusMovement(statuses: readonly ActiveStatus[], state: EngineState): void {
  const movementStatuses = statuses.filter(
    ({ body }) =>
      body.speedBonus !== undefined ||
      body.speedMultiplier !== undefined ||
      Object.keys(body.speedOverrides).length > 0,
  );
  if (movementStatuses.length === 0) return;
  const movementSpeedIds = new Set([
    ...Object.keys(state.values).filter((id) => id.startsWith("speed.")),
    ...movementStatuses.flatMap(({ body }) => Object.keys(body.speedOverrides)),
  ]);
  const bonus = movementStatuses.reduce((total, { body }) => total + (body.speedBonus ?? 0), 0);
  const multiplier = movementStatuses.reduce(
    (total, { body }) => total * (body.speedMultiplier ?? 1),
    1,
  );
  const sources = movementStatuses.flatMap(({ entity }) => entitySourceReferences(entity));
  for (const speedId of movementSpeedIds) {
    const before = state.values[speedId]?.value;
    const override = Math.max(
      ...movementStatuses.map(
        ({ body }) => body.speedOverrides[speedId] ?? Number.NEGATIVE_INFINITY,
      ),
    );
    const base = Number.isFinite(override) ? override : before;
    if (typeof base !== "number") continue;
    const value = Math.max(0, (base + bonus) * multiplier);
    state.facts[speedId] = value;
    state.values[speedId] = { value, traceId: speedId };
    state.traces[speedId] = {
      id: speedId,
      result: value,
      nodes: [
        ...(state.traces[speedId]?.nodes ?? []),
        {
          id: `${speedId}.statuses`,
          operation: "apply-status-speed-modifiers",
          inputs: [before ?? null, Number.isFinite(override) ? override : null, bonus, multiplier],
          output: value,
        },
      ],
      sourceReferences: [...(state.traces[speedId]?.sourceReferences ?? []), ...sources],
    };
  }
}

function evaluateStatusActions(
  character: CharacterDocument,
  statuses: readonly ActiveStatus[],
  state: EngineState,
): void {
  for (const { entity, body } of statuses) {
    const action = body.grantedAction;
    if (action === undefined) continue;
    const selections = character.state.activeEffectParameters[entity.id] ?? {};
    const selectedDamageType = selections.damageType;
    const defaultDamageType = action.damage.types[0] ?? "damage";
    const damageType = action.damage.types.includes(selectedDamageType ?? "")
      ? (selectedDamageType ?? defaultDamageType)
      : defaultDamageType;
    const selectedSlotLevel = Number(selections.spellSlotLevel);
    const slotLevel = Number.isInteger(selectedSlotLevel)
      ? Math.max(
          action.damage.minimumSlotLevel,
          Math.min(action.damage.maximumSlotLevel, selectedSlotLevel),
        )
      : action.damage.minimumSlotLevel;
    const diceCount =
      action.damage.diceCount +
      (slotLevel - action.damage.minimumSlotLevel) * action.damage.dicePerSlotLevel;
    const difficultyClass = Number(selections[action.difficultyClassParameter]);
    const hasDifficultyClass = Number.isInteger(difficultyClass) && difficultyClass > 0;
    const traceId = `action.${action.id}`;
    state.actions.push({
      id: action.id,
      available: hasDifficultyClass,
      reasons: hasDifficultyClass ? [] : ["Enter the caster's spell save DC on the active status."],
      actionEconomy: action.actionEconomy,
      parameters: {
        label: action.name,
        area: action.area,
        damage: {
          diceCount,
          diceSize: action.damage.diceSize,
          type: damageType,
        },
        savingThrow: {
          ability: action.savingThrowAbility,
          ...(hasDifficultyClass ? { difficultyClass } : {}),
        },
      },
      traceId,
    });
    state.traces[traceId] = {
      id: traceId,
      result: hasDifficultyClass,
      nodes: [
        {
          id: `${traceId}.grant`,
          operation: "grant-status-action",
          inputs: [entity.id, damageType, slotLevel, hasDifficultyClass ? difficultyClass : null],
          output: hasDifficultyClass,
          label: action.name,
        },
      ],
      sourceReferences: entitySourceReferences(entity),
    };
  }
}

function conditionD20Modifiers(
  character: CharacterDocument,
  conditions: readonly ActiveCondition[],
): D20TestModifier[] {
  return conditions.flatMap(({ entity, body }) => {
    if (body.d20ModifierPerLevel === undefined) return [];
    return [
      {
        target: "all-d20-tests",
        bonus: body.d20ModifierPerLevel * character.state.exhaustion,
        sourceId: entity.id,
        sourceReferences: entitySourceReferences(entity),
      },
    ];
  });
}

function statusD20Modifiers(statuses: readonly ActiveStatus[]): D20TestModifier[] {
  return statuses.flatMap(({ entity, body }) => {
    const savingThrowBonus = body.savingThrowBonus;
    const modifiers =
      savingThrowBonus === undefined
        ? body.d20Modifiers
        : [
            ...body.d20Modifiers,
            ...[...abilities, "death"].map((ability) => ({
              target: `savingThrow.${ability}`,
              bonus: savingThrowBonus,
            })),
          ];
    return modifiers.map((modifier) => ({
      target: modifier.target,
      bonus: modifier.bonus,
      sourceId: entity.id,
      sourceReferences: entitySourceReferences(entity),
    }));
  });
}

function evaluateConditionAttackModifiers(
  character: CharacterDocument,
  conditions: readonly ActiveCondition[],
  state: EngineState,
): void {
  const modifiers = conditionD20Modifiers(character, conditions);
  const penalty = modifiers.reduce((total, modifier) => total + modifier.bonus, 0);
  if (penalty === 0) return;
  // A class/feat/species casting trace is shared by many spells and free-cast options.
  // Adjust each trace once, then project that same result to every presentation.
  const adjusted = new Map<string, number>();
  const adjust = (traceId: string, before: number): number => {
    const cached = adjusted.get(traceId);
    if (cached !== undefined) return cached;
    const value = before + penalty;
    const trace = state.traces[traceId];
    if (trace === undefined) throw new TypeError(`Missing attack trace: ${traceId}`);
    trace.result = value;
    trace.nodes.push({
      id: `${traceId}.condition-d20-modifiers`,
      operation: "apply-condition-d20-modifiers-to-attack",
      inputs: [before, character.state.exhaustion, ...modifiers.map(({ bonus }) => bonus)],
      output: value,
    });
    trace.sourceReferences.push(...modifiers.flatMap(({ sourceReferences }) => sourceReferences));
    state.facts[traceId] = value;
    state.values[traceId] = { value, traceId };
    adjusted.set(traceId, value);
    return value;
  };
  for (const attack of state.attacks)
    attack.attackBonus = adjust(attack.traceId, attack.attackBonus);
  if (state.spellcasting !== undefined)
    state.spellcasting.attackBonus = adjust(
      state.spellcasting.attackTraceId,
      state.spellcasting.attackBonus,
    );
  for (const spell of state.spells) {
    if (spell.castingOptions === undefined) continue;
    spell.castingOptions = spell.castingOptions.map((option) => ({
      ...option,
      attackBonus: adjust(option.attackTraceId, option.attackBonus),
    }));
  }
}

function evaluateSavingThrowAuras(
  character: CharacterDocument,
  statuses: readonly ActiveStatus[],
  granted: ReadonlySet<string>,
  index: PackageIndex,
  state: EngineState,
): { auras: NonNullable<CharacterEvaluation["savingThrowAuras"]>; modifiers: D20TestModifier[] } {
  const chosen = new Map<string, { bonus: number; entity: ContentEntity }>();
  const auras: NonNullable<CharacterEvaluation["savingThrowAuras"]> = [];
  for (const id of granted) {
    const entity = index.entities.get(id);
    const body = featureAutomationBodySchema.safeParse(entity?.body);
    const aura = body.success ? body.data.savingThrowAura : undefined;
    if (entity === undefined || aura === undefined) continue;
    const modifier = requireNumber(
      state.facts[`ability.${aura.ability}.modifier`] ?? null,
      "Aura ability modifier",
    );
    const bonus = Math.max(aura.minimumBonus, modifier);
    const active = !aura.inactiveConditionIds.some(
      (conditionId) =>
        state.facts[`condition.${conditionId.slice(conditionId.lastIndexOf(".") + 1)}.active`] ===
        true,
    );
    const traceId = `${aura.auraId}.bonus`;
    const immunities = grantedAuraConditionImmunities(granted, index)
      .filter(({ enhancement }) => enhancement.auraId === aura.auraId)
      .map(({ entity: enhancementSource, enhancement }) => {
        const immunityTraceId = `${enhancementSource.id}.aura-immunities`;
        state.traces[immunityTraceId] = {
          id: immunityTraceId,
          result: active ? enhancement.conditionIds : [],
          nodes: [
            {
              id: `${immunityTraceId}.grant`,
              operation: "grant-condition-immunities-in-active-aura",
              inputs: [active, ...enhancement.conditionIds],
              output: active ? enhancement.conditionIds : [],
            },
          ],
          sourceReferences: [entity, enhancementSource].flatMap(entitySourceReferences),
        };
        return {
          sourceId: enhancementSource.id,
          name: enhancementSource.name.en ?? enhancementSource.id,
          conditionIds: enhancement.conditionIds,
          recipientStatusId: enhancement.recipientStatusId,
          traceId: immunityTraceId,
        };
      });
    state.traces[traceId] = {
      id: traceId,
      result: bonus,
      nodes: [
        {
          id: `${traceId}.minimum`,
          operation: "apply-aura-minimum-bonus",
          inputs: [modifier, aura.minimumBonus],
          output: bonus,
        },
      ],
      sourceReferences: entitySourceReferences(entity),
    };
    auras.push({
      sourceId: id,
      name: entity.name.en ?? id,
      bonus,
      active,
      radiusFeet: aura.radiusFeet,
      recipientStatusId: aura.recipientStatusId,
      ...(immunities.length > 0 ? { conditionImmunities: immunities } : {}),
      traceId,
    });
    if (active) chosen.set(aura.auraId, { bonus, entity });
  }
  // An explicitly selected other caster's aura replaces this character's own
  // contribution, even when it is lower: the creature chooses, rather than stacks.
  const recipientAuraIds = new Set<string>();
  for (const { entity, body } of statuses) {
    const recipient = body.savingThrowAuraRecipient;
    if (recipient === undefined) continue;
    if (recipientAuraIds.has(recipient.auraId)) {
      addValidation(state, "AURA_SELECTION_CONFLICT", "Choose only one aura of this type.", [
        "state.activeEffectIds",
      ]);
      continue;
    }
    recipientAuraIds.add(recipient.auraId);
    const selection = character.state.activeEffectSelections[entity.id];
    const bonus = Number(selection);
    if (
      selection === undefined ||
      selection.trim() === "" ||
      !Number.isInteger(bonus) ||
      bonus < recipient.minimum ||
      bonus > recipient.maximum
    ) {
      addValidation(
        state,
        "AURA_BONUS_SELECTION_REQUIRED",
        `Set ${entity.name.en ?? entity.id}'s chosen caster bonus (${String(recipient.minimum)}–${String(recipient.maximum)}).`,
        ["state.activeEffectSelections"],
      );
      continue;
    }
    chosen.set(recipient.auraId, { bonus, entity });
  }
  return {
    auras,
    modifiers: [...chosen.values()].flatMap(({ bonus, entity }) =>
      [...abilities.map((ability) => `savingThrow.${ability}`), "savingThrow.death"].map(
        (target) => ({
          target,
          bonus,
          sourceId: entity.id,
          sourceReferences: entitySourceReferences(entity),
        }),
      ),
    ),
  };
}

function evaluateSpellRecoveryFeatures(
  granted: ReadonlySet<string>,
  index: PackageIndex,
  state: EngineState,
): NonNullable<CharacterEvaluation["spellSlotRecoveries"]> {
  const recoveries: NonNullable<CharacterEvaluation["spellSlotRecoveries"]> = [];
  for (const id of granted) {
    const entity = index.entities.get(id);
    const body = featureAutomationBodySchema.safeParse(entity?.body);
    if (entity === undefined || !body.success) continue;
    const recovery = body.data.spellSlotRecovery;
    if (recovery !== undefined) {
      const level = requireNumber(
        state.facts[`classLevel.${recovery.classId.split(".").at(-1) ?? ""}`] ?? null,
        "Recovery class level",
      );
      const maximumCombinedLevel = Math.ceil(level / recovery.levelDivisor);
      const traceId = `${id}.spellSlotRecovery.maximumCombinedLevel`;
      state.traces[traceId] = {
        id: traceId,
        result: maximumCombinedLevel,
        nodes: [
          {
            id: `${traceId}.ceil`,
            operation: "ceil-class-level-division",
            inputs: [level, recovery.levelDivisor],
            output: maximumCombinedLevel,
          },
        ],
        sourceReferences: entitySourceReferences(entity),
      };
      recoveries.push({
        sourceId: id,
        name: entity.name.en ?? id,
        resourceId: recovery.resourceId,
        maximumCombinedLevel,
        maximumSlotLevel: recovery.maximumSlotLevel,
        available: (state.resources.find(({ id }) => id === recovery.resourceId)?.current ?? 0) > 0,
        traceId,
        sources: entitySourceReferences(entity),
      });
    }
    const free = body.data.freeSpellCasting;
    // Invalid selections cannot authorize a feature-specific free casting.
    if (free === undefined || state.validations.some(({ severity }) => severity === "error"))
      continue;
    const classLevel = requireNumber(
      state.facts[`classLevel.${free.classId.split(".").at(-1) ?? ""}`] ?? null,
      "Free casting class level",
    );
    const eligible = new Set(
      free.spellIds ??
        [...granted].flatMap((optionId) => {
          const option = index.entities.get(optionId);
          const parsed = z
            .object({
              choiceId: z.string(),
              alwaysPreparedSpells: z.record(z.array(z.string())).default({}),
            })
            .passthrough()
            .safeParse(option?.body);
          return parsed.success && parsed.data.choiceId === free.optionChoiceId
            ? Object.entries(parsed.data.alwaysPreparedSpells).flatMap(([level, ids]) =>
                Number(level) <= classLevel ? ids : [],
              )
            : [];
        }),
    );
    for (const spell of state.spells) {
      if (spell.level === 0 || !spell.prepared || !eligible.has(spell.id)) continue;
      const base = spell.castingOptions?.find(({ sourceId }) => sourceId === free.classId);
      if (base === undefined) continue;
      spell.castingOptions = [
        ...(spell.castingOptions ?? []),
        {
          ...base,
          sourceId: id,
          ...(free.resourceId === undefined ? {} : { freeCastResourceId: free.resourceId }),
          ...(free.atWill ? { freeCastAtWill: true } : {}),
          freeCastGuidance: free.guidance,
          freeCastAvailable:
            free.atWill ||
            (state.resources.find(({ id }) => id === free.resourceId)?.current ?? 0) > 0,
        },
      ];
    }
  }
  return recoveries;
}

function evaluateConditionMechanics(
  character: CharacterDocument,
  conditions: readonly ActiveCondition[],
  statuses: readonly ActiveStatus[],
  state: EngineState,
): void {
  const movementLimits = [...conditions, ...statuses].filter(
    ({ body }) => body.speedMaximum !== undefined,
  );
  const speedMaximum = Math.min(
    ...movementLimits.map(({ body }) => body.speedMaximum ?? Number.POSITIVE_INFINITY),
  );
  const speedModifier = conditions.reduce(
    (total, { body }) => total + (body.speedModifierPerLevel ?? 0) * character.state.exhaustion,
    0,
  );
  const movementSpeedIds = new Set(["speed.walking", "speed.climb", "speed.swim", "speed.fly"]);
  for (const speedId of Object.keys(state.values).filter((id) => movementSpeedIds.has(id))) {
    const before = state.values[speedId]?.value;
    if (typeof before !== "number") continue;
    const value = Math.max(0, Math.min(speedMaximum, before + speedModifier));
    const sources = [
      ...movementLimits,
      ...conditions.filter(
        ({ body }) => body.speedMaximum === undefined && body.speedModifierPerLevel !== undefined,
      ),
    ].flatMap(({ entity }) => entitySourceReferences(entity));
    state.facts[speedId] = value;
    state.values[speedId] = { value, traceId: speedId };
    state.traces[speedId] = {
      id: speedId,
      result: value,
      nodes: [
        ...(state.traces[speedId]?.nodes ?? []),
        {
          id: `${speedId}.conditions`,
          operation: "apply-condition-speed-modifiers",
          inputs: [before, speedModifier, Number.isFinite(speedMaximum) ? speedMaximum : null],
          output: value,
        },
      ],
      sourceReferences: [...(state.traces[speedId]?.sourceReferences ?? []), ...sources],
    };
  }

  const attackEffects = conditions.flatMap(({ entity, body }) =>
    body.d20RollEffects
      .filter((effect) => effect.scope === "attack-rolls")
      .map((effect) => ({ ...effect, source: entity.id })),
  );
  const advantageSources = attackEffects
    .filter((effect) => effect.kind === "advantage")
    .map((effect) => effect.source);
  const disadvantageSources = attackEffects
    .filter((effect) => effect.kind === "disadvantage")
    .map((effect) => effect.source);
  state.facts["attackRoll.mode"] = resolveRollMode(advantageSources, disadvantageSources);

  for (const { entity, body } of conditions) {
    body.damageResistances.forEach((damageType) => state.resistances.add(damageType));
    for (const ability of body.automaticFailedSavingThrows) {
      state.facts[`savingThrow.${ability}.automaticFailure`] = true;
    }
    if (body.disablesActions) {
      state.facts["actions.disabled"] = true;
      for (const action of state.actions) {
        if (action.actionEconomy === "no-action") continue;
        action.available = false;
        action.reasons = [...action.reasons, `${entity.name.en ?? entity.id} prevents actions.`];
      }
    }
  }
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

function withRuleSource(trace: CalculationTrace, ir: AuthoringIr): CalculationTrace {
  return { ...trace, sourceReferences: sourceReferences(ir) };
}

function prefixNodes(prefix: string, nodes: TraceNode[]): TraceNode[] {
  return nodes.map((node) => ({ ...node, id: `${prefix}.${node.id}` }));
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

function buildPackageIndex(packages: LoadedRulesPackage[]): PackageIndex {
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
  return { entities, authoringIr, tables, packages };
}

function validatePackagePins(
  character: CharacterDocument,
  index: PackageIndex,
  state: EngineState,
): void {
  for (const pinned of character.ruleset.packages) {
    const loaded = index.packages.find(
      (candidate) =>
        candidate.manifest.id === pinned.id && candidate.manifest.version === pinned.version,
    );
    if (loaded === undefined) {
      addValidation(
        state,
        "RULESET_PACKAGE_MISSING",
        `Pinned rules package ${pinned.id}@${pinned.version} is not loaded.`,
        ["ruleset.packages"],
      );
    } else if (loaded.manifest.source.sha256 !== pinned.sha256) {
      addValidation(
        state,
        "RULESET_PACKAGE_HASH_MISMATCH",
        `Pinned rules package ${pinned.id} does not match the loaded source hash.`,
        ["ruleset.packages"],
      );
    }
  }
}

function resolveOrigins(
  character: CharacterDocument,
  index: PackageIndex,
  state: EngineState,
): OriginContext {
  const background =
    character.build.backgroundId === undefined
      ? undefined
      : index.entities.get(character.build.backgroundId);
  const species =
    character.build.speciesId === undefined
      ? undefined
      : index.entities.get(character.build.speciesId);
  if (character.build.backgroundId !== undefined && background?.kind !== "background") {
    addValidation(
      state,
      "BACKGROUND_ENTITY_MISSING",
      `Background entity ${character.build.backgroundId} is not loaded.`,
      ["build.backgroundId"],
    );
  }
  if (character.build.speciesId !== undefined && species?.kind !== "species") {
    addValidation(
      state,
      "SPECIES_ENTITY_MISSING",
      `Species entity ${character.build.speciesId} is not loaded.`,
      ["build.speciesId"],
    );
  }
  const backgroundBody =
    background?.kind === "background" ? backgroundBodySchema.parse(background.body) : undefined;
  const speciesBody =
    species?.kind === "species" ? speciesBodySchema.parse(species.body) : undefined;
  const increases = Object.entries(character.build.backgroundAbilityScoreIncreases) as [
    Ability,
    number,
  ][];
  if (backgroundBody === undefined && increases.length > 0) {
    addValidation(
      state,
      "BACKGROUND_ABILITY_INCREASE_WITHOUT_BACKGROUND",
      "Background ability increases require a loaded background.",
      ["build.backgroundAbilityScoreIncreases"],
    );
  }
  if (background !== undefined && backgroundBody !== undefined) {
    const allowed = new Set(backgroundBody.abilityScoreOptions);
    for (const [ability] of increases) {
      if (!allowed.has(ability)) {
        addValidation(
          state,
          "BACKGROUND_ABILITY_INCREASE_NOT_ALLOWED",
          `${ability} cannot be increased by ${background.id}.`,
          [`build.backgroundAbilityScoreIncreases.${ability}`],
        );
      }
    }
    const selectedPattern = increases
      .map(([, amount]) => amount)
      .sort((left, right) => right - left);
    const patternIsAllowed = backgroundBody.abilityScoreIncreasePatterns.some(
      (pattern) =>
        JSON.stringify([...pattern].sort((left, right) => right - left)) ===
        JSON.stringify(selectedPattern),
    );
    if (!patternIsAllowed) {
      addValidation(
        state,
        "BACKGROUND_ABILITY_INCREASE_PATTERN",
        `${background.id} requires either +2/+1 or +1/+1/+1 ability increases.`,
        ["build.backgroundAbilityScoreIncreases"],
      );
    }
    if (!character.build.featIds.includes(backgroundBody.featId)) {
      addValidation(
        state,
        "BACKGROUND_FEAT_MISSING",
        `${background.id} grants ${backgroundBody.featId}.`,
        ["build.featIds"],
      );
    }
  }
  for (const [ability, increase] of increases) {
    if (character.build.abilityScores[ability] + increase > 20) {
      addValidation(
        state,
        "BACKGROUND_ABILITY_SCORE_ABOVE_MAXIMUM",
        `The ${ability} background increase would raise the score above 20.`,
        [`build.backgroundAbilityScoreIncreases.${ability}`],
      );
    }
  }
  if (species !== undefined && speciesBody !== undefined) {
    if (
      character.build.speciesSize === undefined ||
      !speciesBody.sizeOptions.includes(character.build.speciesSize)
    ) {
      addValidation(
        state,
        "SPECIES_SIZE_INVALID",
        `${species.id} requires one of: ${speciesBody.sizeOptions.join(", ")}.`,
        ["build.speciesSize"],
      );
    }
    const unrecordedFeats = [...character.build.featIds];
    for (const selection of character.build.levels.flatMap((level) => level.featSelections ?? [])) {
      const position = unrecordedFeats.indexOf(selection.featId);
      if (position >= 0) unrecordedFeats.splice(position, 1);
    }
    const selectedOriginFeats = unrecordedFeats.filter((featId) => {
      const entity = index.entities.get(featId);
      return entity?.kind === "feat" && featBodySchema.parse(entity.body).category === "origin";
    });
    const backgroundFeatId = backgroundBody?.featId;
    let backgroundGrantRemaining = backgroundFeatId === undefined ? 0 : 1;
    const versatileSelections = selectedOriginFeats.filter((featId) => {
      if (featId === backgroundFeatId && backgroundGrantRemaining > 0) {
        backgroundGrantRemaining -= 1;
        return false;
      }
      return true;
    });
    const choice = speciesBody.originFeatChoice;
    if (
      choice !== undefined &&
      (versatileSelections.length < choice.minimum || versatileSelections.length > choice.maximum)
    ) {
      addValidation(
        state,
        "SPECIES_ORIGIN_FEAT_COUNT",
        `${species.id} requires ${String(choice.minimum)} additional Origin feat.`,
        ["build.featIds"],
      );
    }
    state.facts["species.creatureType"] = speciesBody.creatureType;
    state.facts["species.size"] = character.build.speciesSize ?? null;
    state.facts["species.longRestGrantsHeroicInspiration"] =
      speciesBody.longRestGrantsHeroicInspiration;
    const resourcefulTraceId = "species.longRestGrantsHeroicInspiration";
    state.traces[resourcefulTraceId] = {
      id: resourcefulTraceId,
      result: speciesBody.longRestGrantsHeroicInspiration,
      nodes: [
        {
          id: `${resourcefulTraceId}.grant`,
          operation: "grant-species-trait",
          inputs: [species.id],
          output: speciesBody.longRestGrantsHeroicInspiration,
          label: "Resourceful",
        },
      ],
      sourceReferences: entitySourceReferences(species),
    };
    const selectedWalkingSpeed = speciesBody.choices
      .flatMap((speciesChoice) => {
        const selectedIds = character.build.choices.find(
          (selection) => selection.choiceId === speciesChoice.id,
        )?.optionIds;
        return speciesChoice.options.filter((option) => selectedIds?.includes(option.id) === true);
      })
      .find((option) => option.walkingSpeed !== undefined)?.walkingSpeed;
    const walkingSpeed = selectedWalkingSpeed ?? speciesBody.walkingSpeed;
    const speedTraceId = "speed.walking.base";
    state.facts[speedTraceId] = walkingSpeed;
    state.values[speedTraceId] = { value: walkingSpeed, traceId: speedTraceId };
    state.traces[speedTraceId] = {
      id: speedTraceId,
      result: walkingSpeed,
      nodes: [
        {
          id: `${speedTraceId}.species`,
          operation: "grant-species-walking-speed",
          inputs: [species.id, selectedWalkingSpeed ?? null],
          output: walkingSpeed,
        },
      ],
      sourceReferences: entitySourceReferences(species),
    };
  }
  for (const [indexInBuild, featId] of character.build.featIds.entries()) {
    const feat = index.entities.get(featId);
    if (feat?.kind !== "feat") {
      addValidation(state, "FEAT_ENTITY_MISSING", `Feat entity ${featId} is not loaded.`, [
        `build.featIds.${String(indexInBuild)}`,
      ]);
      continue;
    }
    if (
      character.build.featIds.indexOf(featId) !== indexInBuild &&
      !featBodySchema.parse(feat.body).repeatable
    ) {
      addValidation(state, "FEAT_NOT_REPEATABLE", `${featId} can be selected only once.`, [
        `build.featIds.${String(indexInBuild)}`,
      ]);
    }
  }
  return {
    ...(background?.kind === "background" && backgroundBody !== undefined
      ? { background, backgroundBody }
      : {}),
    ...(species?.kind === "species" && speciesBody !== undefined ? { species, speciesBody } : {}),
  };
}

function validateProgressionSelections(
  character: CharacterDocument,
  index: PackageIndex,
  state: EngineState,
): void {
  const classLevelCounts = new Map<string, number>();
  for (const level of character.build.levels) {
    classLevelCounts.set(level.classId, (classLevelCounts.get(level.classId) ?? 0) + 1);
  }
  const ownedFeatures = grantedFeatureIds(classLevelCounts, index);
  grantSubclassFeatures(character, classLevelCounts, index, ownedFeatures);
  const selectedGroups = new Map<string, Set<string>>();
  const managedFeats = new Set<string>();
  for (const featId of character.build.featIds) {
    const body = featureAutomationBodySchema.safeParse(index.entities.get(featId)?.body);
    if (
      body.success &&
      body.data.requiresAnyFeatureIds.length > 0 &&
      !body.data.requiresAnyFeatureIds.some((id) => ownedFeatures.has(id))
    ) {
      addValidation(
        state,
        "FEAT_FEATURE_PREREQUISITE",
        `${featId} requires one of its granting features.`,
        ["build.featIds"],
      );
    }
  }
  for (const owner of index.entities.values()) {
    if (owner.kind !== "class" && owner.kind !== "subclass") continue;
    const body = z.record(z.unknown()).safeParse(owner.body);
    if (!body.success) continue;
    const classId = owner.kind === "class" ? owner.id : body.data.parentClassId;
    const ownerValid =
      typeof classId === "string" &&
      classLevelCounts.has(classId) &&
      (owner.kind === "class" || owner.id === character.build.subclassId);
    for (const value of Object.values(body.data)) {
      const parsed = classFeatureChoiceSchema.safeParse(value);
      if (!parsed.success || parsed.data.featSelection === undefined) continue;
      const choice = parsed.data;
      const definition = parsed.data.featSelection;
      const required =
        ownerValid &&
        typeof classId === "string" &&
        (classLevelCounts.get(classId) ?? 0) >= choice.level &&
        ownedFeatures.has(definition.sourceFeatureId);
      let classLevel = 0;
      const selections = character.build.levels.flatMap((entry) => {
        if (entry.classId === classId) classLevel++;
        return entry.selectedFeatureChoices
          .filter((selection) => selection.choiceId === choice.id)
          .flatMap((selection) =>
            selection.optionIds.map((id) => ({ id, classId: entry.classId, level: classLevel })),
          );
      });
      if (
        (!required && selections.length > 0) ||
        (required && (selections.length < choice.minimum || selections.length > choice.maximum)) ||
        new Set(selections.map(({ id }) => id)).size !== selections.length
      ) {
        addValidation(
          state,
          "FEATURE_FEAT_CHOICE_COUNT",
          `${choice.id} requires ${required ? String(choice.minimum) : "zero"} distinct feat choices.`,
          ["build.levels"],
        );
      }
      const group = selectedGroups.get(definition.exclusiveGroup) ?? new Set<string>();
      for (const selection of selections) {
        const selectedEntity = index.entities.get(selection.id);
        const alternativeBody = z
          .object({ choiceId: z.literal(choice.id) })
          .safeParse(selectedEntity?.body);
        const eligibleOption =
          selectedEntity?.kind === "feat" ||
          (definition.allowAlternativeOptions === true &&
            selectedEntity?.kind === "class-option" &&
            alternativeBody.success);
        if (
          !required ||
          selection.classId !== classId ||
          selection.level < choice.level ||
          !choice.options.includes(selection.id) ||
          !eligibleOption ||
          (selectedEntity.kind === "feat" && !character.build.featIds.includes(selection.id)) ||
          group.has(selection.id)
        ) {
          addValidation(
            state,
            "FEATURE_FEAT_CHOICE_INVALID",
            "Feature feat choices must be eligible, distinct, and recorded in the character's feats.",
            ["build.levels", "build.featIds"],
          );
        }
        group.add(selection.id);
      }
      selectedGroups.set(definition.exclusiveGroup, group);
      if (ownerValid)
        choice.options
          .filter((id) => index.entities.get(id)?.kind === "feat")
          .forEach((id) => managedFeats.add(id));
      if (required)
        state.traces[choice.id] = {
          id: choice.id,
          result: selections.map(({ id }) => id),
          nodes: [
            {
              id: `${choice.id}.grant`,
              operation: "grant-selected-feature-feats",
              inputs: selections.map(({ id }) => id),
              output: selections.map(({ id }) => id),
            },
          ],
          sourceReferences: entitySourceReferences(
            index.entities.get(definition.sourceFeatureId) ?? owner,
          ),
        };
    }
  }
  const selectedFeats = new Set([...selectedGroups.values()].flatMap((group) => [...group]));
  for (const selection of character.build.levels.flatMap((level) => level.featSelections ?? []))
    selectedFeats.add(selection.featId);
  if (character.build.featIds.some((id) => managedFeats.has(id) && !selectedFeats.has(id))) {
    addValidation(
      state,
      "FEATURE_FEAT_NOT_SELECTED",
      "Remove feature-granted feats that are not selected in their granting choices.",
      ["build.featIds", "build.levels"],
    );
  }
  for (const entity of index.entities.values()) {
    if (entity.kind !== "class" && entity.kind !== "subclass") continue;
    const body = z.record(z.unknown()).safeParse(entity.body);
    if (!body.success) continue;
    for (const value of Object.values(body.data)) {
      const choice = classFeatureChoiceSchema.safeParse(value);
      if (!choice.success || choice.data.spellSelection === undefined) continue;
      if (
        !classLevelCounts.has(choice.data.spellSelection.castingClassId) &&
        character.build.levels.some((level) =>
          level.selectedFeatureChoices.some((selection) => selection.choiceId === choice.data.id),
        )
      ) {
        addValidation(
          state,
          "FEATURE_SPELL_CHOICE_INVALID",
          "This spell choice requires its granting class and feature.",
          ["build.levels"],
        );
      }
    }
  }
  const fighterLevel = classLevelCounts.get("srd521.class.fighter") ?? 0;
  const wizardLevel = classLevelCounts.get("srd521.class.wizard") ?? 0;
  const clericLevel = classLevelCounts.get("srd521.class.cleric") ?? 0;
  const druidLevel = classLevelCounts.get("srd521.class.druid") ?? 0;
  const monkLevel = classLevelCounts.get("srd521.class.monk") ?? 0;
  const paladinLevel = classLevelCounts.get("srd521.class.paladin") ?? 0;
  const rangerLevel = classLevelCounts.get("srd521.class.ranger") ?? 0;
  const rogueLevel = classLevelCounts.get("srd521.class.rogue") ?? 0;
  const sorcererLevel = classLevelCounts.get("srd521.class.sorcerer") ?? 0;
  const warlockLevel = classLevelCounts.get("srd521.class.warlock") ?? 0;
  const subclass =
    character.build.subclassId === undefined
      ? undefined
      : index.entities.get(character.build.subclassId);
  const subclassParentId =
    subclass?.kind === "subclass"
      ? subclassBodySchema.parse(subclass.body).parentClassId
      : undefined;
  if (fighterLevel >= 3 && character.build.subclassId === undefined) {
    addValidation(
      state,
      "FIGHTER_SUBCLASS_REQUIRED",
      "A Fighter of level 3 or higher must select a Fighter subclass.",
      ["build.subclassId"],
    );
  }
  if (fighterLevel < 3 && subclassParentId === "srd521.class.fighter") {
    addValidation(
      state,
      "FIGHTER_SUBCLASS_LEVEL_REQUIRED",
      "A Fighter subclass requires Fighter level 3.",
      ["build.subclassId"],
    );
  }
  if (wizardLevel >= 3 && character.build.subclassId === undefined) {
    addValidation(
      state,
      "WIZARD_SUBCLASS_REQUIRED",
      "A Wizard of level 3 or higher must select a Wizard subclass.",
      ["build.subclassId"],
    );
  }
  if (wizardLevel < 3 && subclassParentId === "srd521.class.wizard") {
    addValidation(
      state,
      "WIZARD_SUBCLASS_LEVEL_REQUIRED",
      "A Wizard subclass requires Wizard level 3.",
      ["build.subclassId"],
    );
  }
  if (clericLevel >= 3 && character.build.subclassId === undefined) {
    addValidation(
      state,
      "CLERIC_SUBCLASS_REQUIRED",
      "A Cleric of level 3 or higher must select a Cleric subclass.",
      ["build.subclassId"],
    );
  }
  if (clericLevel < 3 && subclassParentId === "srd521.class.cleric") {
    addValidation(
      state,
      "CLERIC_SUBCLASS_LEVEL_REQUIRED",
      "A Cleric subclass requires Cleric level 3.",
      ["build.subclassId"],
    );
  }
  if (druidLevel >= 3 && character.build.subclassId === undefined) {
    addValidation(
      state,
      "DRUID_SUBCLASS_REQUIRED",
      "A Druid of level 3 or higher must select a Druid subclass.",
      ["build.subclassId"],
    );
  }
  if (druidLevel < 3 && subclassParentId === "srd521.class.druid") {
    addValidation(
      state,
      "DRUID_SUBCLASS_LEVEL_REQUIRED",
      "A Druid subclass requires Druid level 3.",
      ["build.subclassId"],
    );
  }
  if (monkLevel >= 3 && character.build.subclassId === undefined) {
    addValidation(
      state,
      "MONK_SUBCLASS_REQUIRED",
      "A Monk of level 3 or higher must select a Monk subclass.",
      ["build.subclassId"],
    );
  }
  if (monkLevel < 3 && subclassParentId === "srd521.class.monk") {
    addValidation(state, "MONK_SUBCLASS_LEVEL_REQUIRED", "A Monk subclass requires Monk level 3.", [
      "build.subclassId",
    ]);
  }
  if (paladinLevel >= 3 && character.build.subclassId === undefined) {
    addValidation(
      state,
      "PALADIN_SUBCLASS_REQUIRED",
      "A Paladin of level 3 or higher must select a Paladin subclass.",
      ["build.subclassId"],
    );
  }
  if (paladinLevel < 3 && subclassParentId === "srd521.class.paladin") {
    addValidation(
      state,
      "PALADIN_SUBCLASS_LEVEL_REQUIRED",
      "A Paladin subclass requires Paladin level 3.",
      ["build.subclassId"],
    );
  }
  if (rangerLevel >= 3 && character.build.subclassId === undefined) {
    addValidation(
      state,
      "RANGER_SUBCLASS_REQUIRED",
      "A Ranger of level 3 or higher must select a Ranger subclass.",
      ["build.subclassId"],
    );
  }
  if (rangerLevel < 3 && subclassParentId === "srd521.class.ranger") {
    addValidation(
      state,
      "RANGER_SUBCLASS_LEVEL_REQUIRED",
      "A Ranger subclass requires Ranger level 3.",
      ["build.subclassId"],
    );
  }
  if (rogueLevel >= 3 && character.build.subclassId === undefined) {
    addValidation(
      state,
      "ROGUE_SUBCLASS_REQUIRED",
      "A Rogue of level 3 or higher must select a Rogue subclass.",
      ["build.subclassId"],
    );
  }
  if (rogueLevel < 3 && subclassParentId === "srd521.class.rogue") {
    addValidation(
      state,
      "ROGUE_SUBCLASS_LEVEL_REQUIRED",
      "A Rogue subclass requires Rogue level 3.",
      ["build.subclassId"],
    );
  }
  if (sorcererLevel >= 3 && character.build.subclassId === undefined) {
    addValidation(
      state,
      "SORCERER_SUBCLASS_REQUIRED",
      "A Sorcerer of level 3 or higher must select a Sorcerer subclass.",
      ["build.subclassId"],
    );
  }
  if (sorcererLevel < 3 && subclassParentId === "srd521.class.sorcerer") {
    addValidation(
      state,
      "SORCERER_SUBCLASS_LEVEL_REQUIRED",
      "A Sorcerer subclass requires Sorcerer level 3.",
      ["build.subclassId"],
    );
  }
  if (warlockLevel >= 3 && character.build.subclassId === undefined) {
    addValidation(
      state,
      "WARLOCK_SUBCLASS_REQUIRED",
      "A Warlock of level 3 or higher must select a Warlock subclass.",
      ["build.subclassId"],
    );
  }
  if (warlockLevel < 3 && subclassParentId === "srd521.class.warlock") {
    addValidation(
      state,
      "WARLOCK_SUBCLASS_LEVEL_REQUIRED",
      "A Warlock subclass requires Warlock level 3.",
      ["build.subclassId"],
    );
  }
  const classesWithLegacySubclassValidation = new Set([
    "srd521.class.fighter",
    "srd521.class.wizard",
    "srd521.class.cleric",
    "srd521.class.druid",
    "srd521.class.monk",
    "srd521.class.paladin",
    "srd521.class.ranger",
    "srd521.class.rogue",
    "srd521.class.sorcerer",
    "srd521.class.warlock",
  ]);
  const loadedSubclasses = [...index.entities.values()].flatMap((entity) =>
    entity.kind === "subclass" ? [{ entity, body: subclassBodySchema.parse(entity.body) }] : [],
  );
  for (const [classId, classLevel] of classLevelCounts) {
    if (classesWithLegacySubclassValidation.has(classId)) continue;
    const availableSubclasses = loadedSubclasses.filter(
      (candidate) => candidate.body.parentClassId === classId,
    );
    if (availableSubclasses.length === 0) continue;
    const subclassLevel = Math.min(
      ...availableSubclasses.flatMap((candidate) =>
        candidate.body.progression.map((row) => row.level),
      ),
    );
    const classEntity = index.entities.get(classId);
    const className = classEntity?.name.en ?? classId;
    const validationPrefix = classId.split(".").at(-1)?.toUpperCase() ?? "CLASS";
    if (classLevel >= subclassLevel && subclassParentId !== classId) {
      addValidation(
        state,
        `${validationPrefix}_SUBCLASS_REQUIRED`,
        `A ${className} of level ${String(subclassLevel)} or higher must select a ${className} subclass.`,
        ["build.subclassId"],
      );
    }
    if (classLevel < subclassLevel && subclassParentId === classId) {
      addValidation(
        state,
        `${validationPrefix}_SUBCLASS_LEVEL_REQUIRED`,
        `A ${className} subclass requires ${className} level ${String(subclassLevel)}.`,
        ["build.subclassId"],
      );
    }
  }
  const divineOrderSelections = character.build.levels
    .flatMap((level) => level.selectedFeatureChoices)
    .filter((choice) => choice.choiceId === "srd521.choice.cleric.divine-order")
    .flatMap((choice) => choice.optionIds);
  if (clericLevel > 0 && divineOrderSelections.length !== 1) {
    addValidation(
      state,
      "CLERIC_DIVINE_ORDER_CHOICE_COUNT",
      "A Cleric must select exactly one Divine Order.",
      ["build.levels"],
    );
  }
  const divineOrderOptions = new Set([
    "srd521.option.cleric.divine-order.protector",
    "srd521.option.cleric.divine-order.thaumaturge",
  ]);
  if (divineOrderSelections.some((optionId) => !divineOrderOptions.has(optionId))) {
    addValidation(
      state,
      "CLERIC_DIVINE_ORDER_OPTION_INVALID",
      "The selected Divine Order is not supported by the loaded Cleric content.",
      ["build.levels"],
    );
  }
  const primalOrderSelections = character.build.levels
    .flatMap((level) => level.selectedFeatureChoices)
    .filter((choice) => choice.choiceId === "srd521.choice.druid.primal-order")
    .flatMap((choice) => choice.optionIds);
  if (druidLevel > 0 && primalOrderSelections.length !== 1) {
    addValidation(
      state,
      "DRUID_PRIMAL_ORDER_CHOICE_COUNT",
      "A Druid must select exactly one Primal Order.",
      ["build.levels"],
    );
  }
  const primalOrderOptions = new Set([
    "srd521.option.druid.primal-order.magician",
    "srd521.option.druid.primal-order.warden",
  ]);
  if (primalOrderSelections.some((optionId) => !primalOrderOptions.has(optionId))) {
    addValidation(
      state,
      "DRUID_PRIMAL_ORDER_OPTION_INVALID",
      "The selected Primal Order is not supported by the loaded Druid content.",
      ["build.levels"],
    );
  }
  const landSelections = character.build.levels
    .flatMap((level) => level.selectedFeatureChoices)
    .filter((choice) => choice.choiceId === "srd521.choice.druid.circle-of-land")
    .flatMap((choice) => choice.optionIds);
  if (
    druidLevel >= 3 &&
    character.build.subclassId === "srd521.subclass.druid.circle-of-the-land" &&
    landSelections.length !== 1
  ) {
    addValidation(
      state,
      "DRUID_CIRCLE_LAND_CHOICE_COUNT",
      "A Circle of the Land Druid must select exactly one land type.",
      ["build.levels"],
    );
  }
  const landOptions = new Set([
    "srd521.option.druid.land.arid",
    "srd521.option.druid.land.polar",
    "srd521.option.druid.land.temperate",
    "srd521.option.druid.land.tropical",
  ]);
  if (landSelections.some((optionId) => !landOptions.has(optionId))) {
    addValidation(
      state,
      "DRUID_CIRCLE_LAND_OPTION_INVALID",
      "The selected Circle of the Land type is not supported by the loaded Druid content.",
      ["build.levels"],
    );
  }
  const huntersPreySelections = character.build.levels
    .flatMap((level) => level.selectedFeatureChoices)
    .filter((choice) => choice.choiceId === "srd521.choice.ranger.hunters-prey")
    .flatMap((choice) => choice.optionIds);
  if (
    rangerLevel >= 3 &&
    character.build.subclassId === "srd521.subclass.ranger.hunter" &&
    huntersPreySelections.length !== 1
  ) {
    addValidation(
      state,
      "RANGER_HUNTERS_PREY_CHOICE_COUNT",
      "A Hunter Ranger must select exactly one Hunter’s Prey option.",
      ["build.levels"],
    );
  }
  const huntersPreyOptions = new Set([
    "srd521.option.ranger.hunters-prey.colossus-slayer",
    "srd521.option.ranger.hunters-prey.horde-breaker",
  ]);
  if (huntersPreySelections.some((optionId) => !huntersPreyOptions.has(optionId))) {
    addValidation(
      state,
      "RANGER_HUNTERS_PREY_OPTION_INVALID",
      "The selected Hunter’s Prey option is not supported by the loaded Ranger content.",
      ["build.levels"],
    );
  }
  const metamagicSelections = character.build.levels
    .flatMap((level) => level.selectedFeatureChoices)
    .filter((choice) => choice.choiceId === "srd521.choice.sorcerer.metamagic")
    .flatMap((choice) => choice.optionIds);
  if (sorcererLevel < 2 && metamagicSelections.length > 0) {
    addValidation(
      state,
      "SORCERER_METAMAGIC_LEVEL_REQUIRED",
      "Metamagic selections require Sorcerer level 2.",
      ["build.levels"],
    );
  }
  if (
    sorcererLevel >= 2 &&
    (metamagicSelections.length !== 2 || new Set(metamagicSelections).size !== 2)
  ) {
    addValidation(
      state,
      "SORCERER_METAMAGIC_CHOICE_COUNT",
      "A Sorcerer of levels 2–9 selects exactly two Metamagic options.",
      ["build.levels"],
    );
  }
  const metamagicOptions = new Set([
    "srd521.option.sorcerer.metamagic.careful",
    "srd521.option.sorcerer.metamagic.distant",
    "srd521.option.sorcerer.metamagic.empowered",
    "srd521.option.sorcerer.metamagic.extended",
    "srd521.option.sorcerer.metamagic.heightened",
    "srd521.option.sorcerer.metamagic.quickened",
    "srd521.option.sorcerer.metamagic.seeking",
    "srd521.option.sorcerer.metamagic.subtle",
    "srd521.option.sorcerer.metamagic.transmuted",
    "srd521.option.sorcerer.metamagic.twinned",
  ]);
  if (metamagicSelections.some((optionId) => !metamagicOptions.has(optionId))) {
    addValidation(
      state,
      "SORCERER_METAMAGIC_OPTION_INVALID",
      "The selected Metamagic option is not supported by the loaded Sorcerer content.",
      ["build.levels"],
    );
  }
  const elementalAffinitySelections = character.build.levels
    .flatMap((level) => level.selectedFeatureChoices)
    .filter((choice) => choice.choiceId === "srd521.choice.sorcerer.draconic.elemental-affinity")
    .flatMap((choice) => choice.optionIds);
  if (sorcererLevel < 6 && elementalAffinitySelections.length > 0) {
    addValidation(
      state,
      "SORCERER_ELEMENTAL_AFFINITY_LEVEL_REQUIRED",
      "Elemental Affinity requires Sorcerer level 6.",
      ["build.levels"],
    );
  }
  if (
    sorcererLevel >= 6 &&
    character.build.subclassId === "srd521.subclass.sorcerer.draconic-sorcery" &&
    elementalAffinitySelections.length !== 1
  ) {
    addValidation(
      state,
      "SORCERER_ELEMENTAL_AFFINITY_CHOICE_COUNT",
      "A level 6 Draconic Sorcerer selects exactly one Elemental Affinity damage type.",
      ["build.levels"],
    );
  }
  if (
    elementalAffinitySelections.some((optionId) => {
      const option = index.entities.get(optionId);
      return (
        option?.kind !== "class-option" ||
        !elementalAffinityOptionBodySchema.safeParse(option.body).success
      );
    })
  ) {
    addValidation(
      state,
      "SORCERER_ELEMENTAL_AFFINITY_OPTION_INVALID",
      "The selected Elemental Affinity damage type is not supported by the loaded content.",
      ["build.levels"],
    );
  }
  const invocationSelections = character.build.levels.flatMap((level, levelIndex) =>
    level.selectedFeatureChoices
      .filter((choice) => choice.choiceId === "srd521.choice.warlock.eldritch-invocation")
      .flatMap((choice) => choice.optionIds.map((optionId) => ({ levelIndex, optionId }))),
  );
  const warlockEntity = index.entities.get("srd521.class.warlock");
  const expectedInvocations =
    warlockEntity?.kind === "class"
      ? (warlockProgressionBodySchema
          .parse(warlockEntity.body)
          .progression.find((row) => row.level === warlockLevel)?.eldritchInvocations ?? 0)
      : 0;
  const invocationIds = invocationSelections.map((selection) => selection.optionId);
  const selectedInvocationIds = new Set(invocationIds);
  if (
    invocationIds.length !== expectedInvocations ||
    selectedInvocationIds.size !== invocationIds.length
  ) {
    addValidation(
      state,
      "WARLOCK_ELDRITCH_INVOCATION_CHOICE_COUNT",
      `A Warlock of level ${String(warlockLevel)} requires ${String(expectedInvocations)} distinct Eldritch Invocation selections.`,
      ["build.levels"],
    );
  }
  for (const selection of invocationSelections) {
    const option = index.entities.get(selection.optionId);
    const parsed =
      option?.kind === "class-option"
        ? warlockInvocationBodySchema.safeParse(option.body)
        : undefined;
    if (parsed?.success !== true) {
      addValidation(
        state,
        "WARLOCK_ELDRITCH_INVOCATION_OPTION_INVALID",
        `${selection.optionId} is not a loaded Eldritch Invocation option.`,
        ["build.levels"],
      );
      continue;
    }
    const levelAtSelection = character.build.levels
      .slice(0, selection.levelIndex + 1)
      .filter((level) => level.classId === "srd521.class.warlock").length;
    if (levelAtSelection < parsed.data.minimumWarlockLevel) {
      addValidation(
        state,
        "WARLOCK_ELDRITCH_INVOCATION_LEVEL_REQUIRED",
        `${selection.optionId} requires Warlock level ${String(parsed.data.minimumWarlockLevel)}.`,
        ["build.levels"],
      );
    }
    const invocationsAvailableAtSelection = new Set(
      invocationSelections
        .filter((candidate) => candidate.levelIndex <= selection.levelIndex)
        .map((candidate) => candidate.optionId),
    );
    const missingPrerequisites = parsed.data.prerequisiteInvocationIds.filter(
      (optionId) => !invocationsAvailableAtSelection.has(optionId),
    );
    if (missingPrerequisites.length > 0) {
      addValidation(
        state,
        "WARLOCK_ELDRITCH_INVOCATION_PREREQUISITE_MISSING",
        `${selection.optionId} requires ${missingPrerequisites.join(", ")}.`,
        ["build.levels"],
      );
    }
  }
  if (character.build.subclassId !== undefined && subclass?.kind !== "subclass") {
    addValidation(
      state,
      "SUBCLASS_ENTITY_MISSING",
      `Subclass entity ${character.build.subclassId} is not loaded.`,
      ["build.subclassId"],
    );
  } else if (
    subclass?.kind === "subclass" &&
    (classLevelCounts.get(subclassParentId ?? "") ?? 0) === 0
  ) {
    addValidation(
      state,
      "SUBCLASS_CLASS_MISMATCH",
      `${subclass.id} does not match any of the character's classes.`,
      ["build.subclassId"],
    );
  }

  const characterLevel = character.build.levels.length;
  const selectedGeneralFeats = [
    ...character.build.featIds.filter((featId) => {
      const feat = index.entities.get(featId);
      return feat?.kind === "feat" && featBodySchema.parse(feat.body).category === "general";
    }),
    ...character.build.levels
      .flatMap((level) => level.featSelections ?? [])
      .filter((selection) => {
        const feat = index.entities.get(selection.featId);
        return (
          feat?.kind === "feat" &&
          ["origin", "fighting-style"].includes(featBodySchema.parse(feat.body).category)
        );
      })
      .map((selection) => selection.featId),
  ];
  const grantedGeneralFeatChoices = [...classLevelCounts.entries()].reduce(
    (count, [classId, classLevel]) => {
      const classEntity = index.entities.get(classId);
      if (classEntity?.kind !== "class") {
        return count;
      }
      return (
        count +
        classBodySchema
          .parse(classEntity.body)
          .progression.filter((row) => row.level <= classLevel)
          .flatMap((row) => row.features)
          .filter((feature) => feature.name === "Ability Score Improvement").length
      );
    },
    0,
  );
  if (selectedGeneralFeats.length !== grantedGeneralFeatChoices) {
    addValidation(
      state,
      classLevelCounts.size === 1 && fighterLevel > 0
        ? "FIGHTER_GENERAL_FEAT_CHOICE_COUNT"
        : "GENERAL_FEAT_CHOICE_COUNT",
      `This class progression grants ${String(grantedGeneralFeatChoices)} advancement feat choice(s).`,
      ["build.featIds"],
    );
  }
  for (const featId of character.build.featIds) {
    const feat = index.entities.get(featId);
    if (feat?.kind !== "feat") {
      continue;
    }
    const body = featBodySchema.parse(feat.body);
    const minimumLevel = body.prerequisite?.minimumCharacterLevel ?? 0;
    if (characterLevel < minimumLevel) {
      addValidation(
        state,
        "FEAT_LEVEL_PREREQUISITE",
        `${featId} requires character level ${String(minimumLevel)}.`,
        ["build.featIds"],
      );
    }
  }

  const recordedFeatSelections = character.build.levels.flatMap(
    (level) => level.featSelections ?? [],
  );
  const recordedCounts = new Map<string, number>();
  const levelsSeen = new Map<string, number>();
  const acquiredIncreases: Partial<Record<Ability, number>> = {};
  // Unrecorded legacy ASIs have no recoverable acquisition order. Their totals must
  // not qualify a recorded feat retroactively; require explicit history for that.
  for (const level of character.build.levels) {
    const classLevel = (levelsSeen.get(level.classId) ?? 0) + 1;
    levelsSeen.set(level.classId, classLevel);
    if (level.featSelections === undefined) continue; // Legacy aggregate-only documents.
    const classEntity = index.entities.get(level.classId);
    const row =
      classEntity?.kind === "class"
        ? classBodySchema
            .parse(classEntity.body)
            .progression.find((row) => row.level === classLevel)
        : undefined;
    const expected =
      row?.features.filter((feature) => feature.name === "Ability Score Improvement").length ?? 0;
    if (level.featSelections.length !== expected)
      addValidation(
        state,
        "FEAT_ACQUISITION_LEVEL",
        "Recorded feat choices must match the granting class level.",
        ["build.levels"],
      );
    for (const selection of level.featSelections) {
      recordedCounts.set(selection.featId, (recordedCounts.get(selection.featId) ?? 0) + 1);
      const entity = index.entities.get(selection.featId);
      const body = entity?.kind === "feat" ? featBodySchema.parse(entity.body) : undefined;
      const acquisition = featAcquisitionMetadataSchema.safeParse(entity?.body);
      if (
        body?.prerequisite?.anyAbilityScoreMinimums !== undefined &&
        !body.prerequisite.anyAbilityScoreMinimums.some(
          ({ ability, minimum }) =>
            character.build.abilityScores[ability] +
              (character.build.backgroundAbilityScoreIncreases[ability] ?? 0) +
              (acquiredIncreases[ability] ?? 0) >=
            minimum,
        )
      )
        addValidation(
          state,
          "FEAT_ABILITY_PREREQUISITE",
          "Feat ability prerequisites must be met before its own increase, using recorded earlier acquisitions.",
          ["build.levels"],
        );
      if (
        !acquisition.success ||
        (body?.prerequisite?.minimumCharacterLevel ?? 0) > level.characterLevel
      )
        addValidation(
          state,
          "FEAT_ACQUISITION_PREREQUISITE",
          "Recorded feat is unavailable at its acquisition level.",
          ["build.levels"],
        );
      if (acquisition.success && acquisition.data.requiresAnyFeatureIds.length > 0) {
        const availableFeatures = grantedFeatureIds(levelsSeen, index);
        grantSubclassFeatures(character, levelsSeen, index, availableFeatures);
        if (!acquisition.data.requiresAnyFeatureIds.some((id) => availableFeatures.has(id)))
          addValidation(
            state,
            "FEAT_ACQUISITION_FEATURE_PREREQUISITE",
            "Feat feature prerequisites must already be granted at acquisition.",
            ["build.levels"],
          );
      }
      const skillIds = selection.skillIds ?? [];
      const toolIds = selection.toolIds ?? [];
      const proficiencyChoice = body?.proficiencyChoice;
      const skillMinimum = proficiencyChoice?.minimum ?? 0;
      const skillMaximum = proficiencyChoice?.maximum ?? 0;
      if (
        skillIds.length + toolIds.length < skillMinimum ||
        skillIds.length + toolIds.length > skillMaximum ||
        (skillIds.length > 0 && !proficiencyChoice?.categories.includes("skill")) ||
        (toolIds.length > 0 && !proficiencyChoice?.categories.includes("tool")) ||
        new Set(skillIds).size !== skillIds.length ||
        skillIds.some(
          (skillId) =>
            !character.build.proficiencyChoices.skills.some(
              (choice) => choice.skillId === skillId && choice.sourceId === selection.featId,
            ),
        )
      )
        addValidation(
          state,
          "FEAT_ACQUISITION_SKILL_CHOICES",
          "Record the distinct proficiencies granted by each feat acquisition.",
          ["build.levels", "build.proficiencyChoices.skills"],
        );
      if (
        body?.abilityScoreIncreasePatterns === undefined &&
        Object.keys(selection.abilityScoreIncreases).length > 0
      )
        addValidation(
          state,
          "FEAT_ACQUISITION_ABILITY_PATTERN",
          "Recorded feat does not grant ability score increases.",
          ["build.levels"],
        );
      for (const ability of abilities)
        acquiredIncreases[ability] =
          (acquiredIncreases[ability] ?? 0) + (selection.abilityScoreIncreases[ability] ?? 0);
    }
  }
  for (const featId of selectedGeneralFeats) {
    const feat = index.entities.get(featId);
    const prerequisite =
      feat === undefined ? undefined : featBodySchema.parse(feat.body).prerequisite;
    if (prerequisite?.anyAbilityScoreMinimums !== undefined && !recordedCounts.has(featId))
      addValidation(
        state,
        "FEAT_ACQUISITION_HISTORY_REQUIRED",
        "Ability-prerequisite feats require a recorded acquisition so qualification can be checked before their own increase.",
        ["build.levels"],
      );
  }
  for (const [featId, count] of recordedCounts) {
    const background = index.entities.get(character.build.backgroundId ?? "");
    const backgroundGrants =
      background?.kind === "background" &&
      backgroundBodySchema.parse(background.body).featId === featId
        ? 1
        : 0;
    const featureGrants = character.build.levels
      .flatMap((level) => level.selectedFeatureChoices)
      .flatMap((choice) => choice.optionIds)
      .filter((id) => id === featId).length;
    if (
      count >
      character.build.featIds.filter((id) => id === featId).length -
        backgroundGrants -
        featureGrants
    )
      addValidation(
        state,
        "FEAT_ACQUISITION_COUNT",
        "Recorded feat choices must be present in the selected feat list.",
        ["build.levels", "build.featIds"],
      );
  }

  const increases = Object.entries(character.build.featAbilityScoreIncreases) as [
    Ability,
    number,
  ][];
  const abilityIncreaseFeats = character.build.featIds
    .map((featId) => index.entities.get(featId))
    .filter(
      (feat): feat is ContentEntity =>
        feat?.kind === "feat" &&
        featBodySchema.parse(feat.body).abilityScoreIncreasePatterns !== undefined,
    );
  const abilityIncreaseFeat = abilityIncreaseFeats[0];
  if (abilityIncreaseFeat === undefined && increases.length > 0) {
    addValidation(
      state,
      "FEAT_ABILITY_INCREASE_WITHOUT_FEAT",
      "Feat ability increases require a selected feat that grants them.",
      ["build.featAbilityScoreIncreases"],
    );
  }
  if (abilityIncreaseFeat !== undefined) {
    const body = featBodySchema.parse(abilityIncreaseFeat.body);
    const allocationsForPattern = (pattern: readonly number[]): number[][] => {
      const allocations: number[][] = [];
      const visit = (indexInPattern: number, used: Set<number>, allocation: number[]): void => {
        if (indexInPattern === pattern.length) {
          allocations.push(allocation);
          return;
        }
        for (let abilityIndex = 0; abilityIndex < abilities.length; abilityIndex += 1) {
          if (used.has(abilityIndex)) continue;
          const next = [...allocation];
          next[abilityIndex] = (next[abilityIndex] ?? 0) + (pattern[indexInPattern] ?? 0);
          visit(indexInPattern + 1, new Set([...used, abilityIndex]), next);
        }
      };
      visit(
        0,
        new Set(),
        Array.from({ length: abilities.length }, () => 0),
      );
      return allocations.filter(
        (allocation, allocationIndex, all) =>
          all.findIndex((candidate) => candidate.join(",") === allocation.join(",")) ===
          allocationIndex,
      );
    };
    const pendingRecords = [...recordedFeatSelections];
    const allocationsByFeat = abilityIncreaseFeats.map((feat) => {
      const featBody = featBodySchema.parse(feat.body);
      // A feat whose record declares no increase patterns (e.g. the 2014-style Ritual Caster
      // record) occupies its feat slot with exactly one legal allocation: no increases at all.
      const patterns = featBody.abilityScoreIncreasePatterns ?? [];
      const possible =
        patterns.length === 0
          ? [Array.from({ length: abilities.length }, () => 0)]
          : patterns
              .flatMap(allocationsForPattern)
              .filter((allocation) =>
                abilities.every(
                  (ability, index) =>
                    allocation[index] === 0 ||
                    featBody.abilityScoreIncreaseAbilities === undefined ||
                    featBody.abilityScoreIncreaseAbilities.includes(ability),
                ),
              );
      const recordIndex = pendingRecords.findIndex((record) => record.featId === feat.id);
      if (recordIndex < 0) return possible;
      const [record] = pendingRecords.splice(recordIndex, 1);
      return possible.filter((allocation) =>
        abilities.every(
          (ability, index) => allocation[index] === (record?.abilityScoreIncreases[ability] ?? 0),
        ),
      );
    });
    const selected = abilities.map(
      (ability) => character.build.featAbilityScoreIncreases[ability] ?? 0,
    );
    const allocationMemo = new Map<string, boolean>();
    const matchesAllocations = (featIndex: number, remaining: number[]): boolean => {
      const memoKey = `${String(featIndex)}:${remaining.join(",")}`;
      const memoized = allocationMemo.get(memoKey);
      if (memoized !== undefined) return memoized;
      if (featIndex === allocationsByFeat.length) {
        const matches = remaining.every((amount) => amount === 0);
        allocationMemo.set(memoKey, matches);
        return matches;
      }
      const matches = (allocationsByFeat[featIndex] ?? []).some((allocation) => {
        const next = remaining.map(
          (amount, abilityIndex) => amount - (allocation[abilityIndex] ?? 0),
        );
        return next.every((amount) => amount >= 0) && matchesAllocations(featIndex + 1, next);
      });
      allocationMemo.set(memoKey, matches);
      return matches;
    };
    const patternIsAllowed = matchesAllocations(0, selected);
    if (!patternIsAllowed) {
      addValidation(
        state,
        "FEAT_ABILITY_INCREASE_PATTERN",
        "Feat ability increases must match every selected feat's allowed pattern.",
        ["build.featAbilityScoreIncreases"],
      );
    }
    for (const [ability, increase] of increases) {
      const finalScore =
        character.build.abilityScores[ability] +
        (character.build.backgroundAbilityScoreIncreases[ability] ?? 0) +
        increase;
      if (body.maximumAbilityScore !== undefined && finalScore > body.maximumAbilityScore) {
        addValidation(
          state,
          "FEAT_ABILITY_SCORE_ABOVE_MAXIMUM",
          `${ability} cannot exceed ${String(body.maximumAbilityScore)} from ${abilityIncreaseFeat.id}.`,
          [`build.featAbilityScoreIncreases.${ability}`],
        );
      }
    }
  }
}

function materializeFacts(character: CharacterDocument, state: EngineState): Map<string, number> {
  const classLevels = new Map<string, number>();
  for (const level of character.build.levels) {
    classLevels.set(level.classId, (classLevels.get(level.classId) ?? 0) + 1);
  }
  state.facts["character.level"] = character.build.levels.length;
  state.facts["state.heroicInspiration"] = character.state.heroicInspiration;
  state.facts["deathSave.stable"] =
    character.state.dead !== true &&
    character.state.deathSaveFailures < 3 &&
    character.state.exhaustion < 6 &&
    character.state.currentHitPoints === 0 &&
    (character.state.stableAtZeroHitPoints === true || character.state.deathSaveSuccesses === 3);
  state.facts["deathSave.dead"] =
    character.state.dead === true ||
    character.state.deathSaveFailures === 3 ||
    character.state.exhaustion >= 6;
  for (const [classId, count] of classLevels) {
    const className = classId.split(".").at(-1);
    if (className !== undefined) {
      state.facts[`classLevel.${className}`] = count;
    }
  }
  for (const ability of abilities) {
    state.facts[`ability.${ability}.score`] =
      character.build.abilityScores[ability] +
      (character.build.backgroundAbilityScoreIncreases[ability] ?? 0) +
      (character.build.featAbilityScoreIncreases[ability] ?? 0);
  }
  const equippedIds = new Set(character.loadout.equippedItemIds);
  const equippedEntityIds = character.loadout.inventory
    .filter((item) => equippedIds.has(item.id))
    .map((item) => item.entityId);
  state.facts["equipment.wearingArmor"] = equippedEntityIds.some((entityId) =>
    entityId.includes(".armor."),
  );
  state.facts["equipment.wearingHeavyArmor"] = equippedEntityIds.some((entityId) =>
    entityId.includes(".armor.heavy."),
  );
  state.facts["equipment.wieldingShield"] = equippedEntityIds.includes("srd521.equipment.shield");
  state.facts["state.rage.active"] = character.state.activeEffectIds.includes(
    "srd521.effect.barbarian.rage",
  );
  state.facts["state.concentrating"] = character.state.concentrationSpellId !== undefined;
  state.facts["hitPoints.current"] = character.state.currentHitPoints;
  return classLevels;
}

function startingClassEntity(
  character: CharacterDocument,
  index: PackageIndex,
): ContentEntity | undefined {
  const classId = character.build.levels[0]?.classId;
  const entity = classId === undefined ? undefined : index.entities.get(classId);
  return entity?.kind === "class" ? entity : undefined;
}

function equipmentRollTestIds(ability: Ability): string[] {
  return [
    `savingThrow.${ability}`,
    ...skillDefinitions
      .filter((skill) => skill.ability === ability)
      .map((skill) => `skill.${skill.id}`),
    ...(ability === "dexterity" ? ["initiative"] : []),
  ];
}

function resolveEquipment(
  character: CharacterDocument,
  index: PackageIndex,
  state: EngineState,
  magicEquipment: ReturnType<typeof resolveMagicEquipment>["summaries"],
): EquipmentContext {
  const equippedIds = new Set(character.loadout.equippedItemIds);
  const classEntity = startingClassEntity(character, index);
  const classBody = classEntity === undefined ? undefined : classBodySchema.parse(classEntity.body);
  const armorTraining = new Set(classBody?.armorTraining ?? []);
  const weaponProficiencies = new Set(classBody?.weaponProficiencies ?? []);
  const selectedClassOptions = new Set(
    character.build.levels
      .flatMap((level) => level.selectedFeatureChoices)
      .flatMap((choice) => choice.optionIds),
  );
  if (selectedClassOptions.has("srd521.option.cleric.divine-order.protector")) {
    armorTraining.add("heavy");
    weaponProficiencies.add("martial");
  }
  if (selectedClassOptions.has("srd521.option.druid.primal-order.warden")) {
    armorTraining.add("medium");
    weaponProficiencies.add("martial");
  }
  const items = character.loadout.inventory.map((item): ResolvedInventoryItem => {
    const entity = index.entities.get(item.entityId);
    if (entity === undefined) {
      addValidation(
        state,
        "INVENTORY_ENTITY_MISSING",
        `Inventory entity ${item.entityId} is not loaded.`,
        ["loadout.inventory"],
      );
    }
    state.inventory.push({
      id: item.id,
      entityId: item.entityId,
      name: entity?.name.en ?? item.entityId,
      quantity: item.quantity,
      equipped: equippedIds.has(item.id),
      kind: entity?.kind ?? "unknown",
      ...magicEquipment.get(item.id),
    });
    return {
      item,
      ...(entity === undefined ? {} : { entity }),
      equipped: equippedIds.has(item.id),
    };
  });
  const equippedArmor = items.filter(
    (item) => item.equipped && item.entity?.kind === "equipment-armor",
  );
  const equippedShields = items.filter(
    (item) => item.equipped && item.entity?.kind === "equipment-shield",
  );
  if (equippedArmor.length > 1) {
    addValidation(
      state,
      "MULTIPLE_ARMOR_SUITES_EQUIPPED",
      "A character can wear only one suit of armor at a time.",
      ["loadout.equippedItemIds"],
    );
  }
  if (equippedShields.length > 1) {
    addValidation(
      state,
      "MULTIPLE_SHIELDS_EQUIPPED",
      "A character can wield only one Shield at a time.",
      ["loadout.equippedItemIds"],
    );
  }

  const rollEffects: D20RollEffect[] = [];
  let armorSpeedPenalty = 0;
  for (const resolved of [...equippedArmor, ...equippedShields]) {
    const entity = resolved.entity;
    if (entity === undefined) {
      continue;
    }
    const armor = armorBodySchema.parse(entity.body);
    if (armor.category !== "shield" && !armorTraining.has(armor.category)) {
      addValidation(
        state,
        "ARMOR_TRAINING_MISSING",
        `${entity.name.en ?? entity.id} is equipped without ${armor.category} armor training.`,
        ["loadout.equippedItemIds"],
        "warning",
      );
      for (const ability of ["strength", "dexterity"] as const) {
        for (const testId of equipmentRollTestIds(ability)) {
          rollEffects.push({
            testId,
            kind: "disadvantage",
            source: `${entity.id}:untrained`,
          });
        }
      }
    }
    if (armor.category === "shield" && !armorTraining.has("shield")) {
      addValidation(
        state,
        "SHIELD_TRAINING_MISSING",
        `${entity.name.en ?? entity.id} grants no Armor Class benefit without Shield training.`,
        ["loadout.equippedItemIds"],
        "warning",
      );
    }
    if (armor.stealthDisadvantage) {
      rollEffects.push({
        testId: "skill.stealth",
        kind: "disadvantage",
        source: `${entity.id}:stealth`,
      });
    }
    const strengthScore = requireNumber(
      state.facts["ability.strength.score"] ?? null,
      "Strength score",
    );
    if (
      armor.category !== "shield" &&
      armor.strengthRequirement !== null &&
      strengthScore < armor.strengthRequirement
    ) {
      armorSpeedPenalty = -10;
    }
  }
  const speedTraceId = "speed.armorPenalty";
  state.facts[speedTraceId] = armorSpeedPenalty;
  state.values[speedTraceId] = { value: armorSpeedPenalty, traceId: speedTraceId };
  state.traces[speedTraceId] = {
    id: speedTraceId,
    result: armorSpeedPenalty,
    nodes: [
      {
        id: `${speedTraceId}.requirements`,
        operation: "apply-armor-strength-requirement",
        inputs: [
          state.facts["ability.strength.score"] ?? null,
          ...equippedArmor.map((item) => {
            const body = armorBodySchema.parse(item.entity?.body);
            return body.strengthRequirement;
          }),
        ],
        output: armorSpeedPenalty,
      },
    ],
    sourceReferences: equippedArmor.flatMap((item) =>
      item.entity === undefined ? [] : entitySourceReferences(item.entity),
    ),
  };
  return {
    items,
    armorTraining,
    weaponProficiencies,
    conditionalWeaponProficiencies: classBody?.conditionalWeaponProficiencies ?? [],
    rollEffects,
  };
}

function evaluateWalkingSpeed(
  character: CharacterDocument,
  index: PackageIndex,
  state: EngineState,
): void {
  const base = state.facts["speed.walking.base"];
  const armorPenalty = state.facts["speed.armorPenalty"];
  if (typeof base !== "number" || typeof armorPenalty !== "number") {
    return;
  }
  const classEntity = startingClassEntity(character, index);
  const classBody = classEntity === undefined ? undefined : classBodySchema.parse(classEntity.body);
  const classLevel =
    classEntity === undefined
      ? 0
      : character.build.levels.filter((level) => level.classId === classEntity.id).length;
  const unarmoredMovement =
    state.facts["equipment.wearingArmor"] === false &&
    state.facts["equipment.wieldingShield"] === false
      ? (classBody?.progression.find((row) => row.level === classLevel)?.unarmoredMovement ?? 0)
      : 0;
  const walkingSpeedBonus =
    state.facts["equipment.wearingHeavyArmor"] === false
      ? (classBody?.progression.find((row) => row.level === classLevel)?.walkingSpeedBonus ?? 0)
      : 0;
  const movementTraceId = "speed.unarmoredMovement";
  state.facts[movementTraceId] = unarmoredMovement;
  state.values[movementTraceId] = { value: unarmoredMovement, traceId: movementTraceId };
  state.traces[movementTraceId] = {
    id: movementTraceId,
    result: unarmoredMovement,
    nodes: [
      {
        id: `${movementTraceId}.class-progression`,
        operation: "apply-unarmored-movement",
        inputs: [
          classLevel,
          state.facts["equipment.wearingArmor"] ?? false,
          state.facts["equipment.wieldingShield"] ?? false,
        ],
        output: unarmoredMovement,
      },
    ],
    sourceReferences: classEntity === undefined ? [] : entitySourceReferences(classEntity),
  };
  const classBonusTraceId = "speed.classBonus";
  state.facts[classBonusTraceId] = walkingSpeedBonus;
  state.values[classBonusTraceId] = { value: walkingSpeedBonus, traceId: classBonusTraceId };
  state.traces[classBonusTraceId] = {
    id: classBonusTraceId,
    result: walkingSpeedBonus,
    nodes: [
      {
        id: `${classBonusTraceId}.class-progression`,
        operation: "apply-class-walking-speed-bonus",
        inputs: [classLevel, state.facts["equipment.wearingHeavyArmor"] ?? false],
        output: walkingSpeedBonus,
      },
    ],
    sourceReferences:
      classEntity === undefined || walkingSpeedBonus === 0
        ? []
        : entitySourceReferences(classEntity),
  };
  const traceId = "speed.walking";
  const value = Math.max(0, base + armorPenalty + unarmoredMovement + walkingSpeedBonus);
  state.facts[traceId] = value;
  state.values[traceId] = { value, traceId };
  state.traces[traceId] = {
    id: traceId,
    result: value,
    nodes: [
      {
        id: `${traceId}.combine`,
        operation: "apply-walking-speed-modifiers",
        inputs: [base, armorPenalty, unarmoredMovement, walkingSpeedBonus],
        output: value,
      },
    ],
    sourceReferences: [
      ...(state.traces["speed.walking.base"]?.sourceReferences ?? []),
      ...(state.traces["speed.armorPenalty"]?.sourceReferences ?? []),
      ...state.traces[movementTraceId].sourceReferences,
      ...state.traces[classBonusTraceId].sourceReferences,
    ],
  };
}

function evaluateMovementCapabilities(
  granted: ReadonlySet<string>,
  index: PackageIndex,
  state: EngineState,
): MovementCapabilitySummary[] {
  const speed = state.values["speed.walking"];
  const walkingSpeed = typeof speed?.value === "number" ? speed.value : 0;
  const wearingArmor = state.facts["equipment.wearingArmor"] === true;
  const wieldingShield = state.facts["equipment.wieldingShield"] === true;
  return [...granted].flatMap((sourceId) => {
    const entity = index.entities.get(sourceId);
    const parsed = featureAutomationBodySchema.safeParse(entity?.body);
    if (entity === undefined || !parsed.success) return [];
    return parsed.data.movementCapabilities.map((capability) => {
      const reasons = [
        ...(capability.requiresNoArmor && wearingArmor
          ? ["Wearing armor prevents this movement capability."]
          : []),
        ...(capability.requiresNoShield && wieldingShield
          ? ["Wielding a Shield prevents this movement capability."]
          : []),
        ...(walkingSpeed <= 0 ? ["Current walking Speed permits no movement."] : []),
      ];
      const available = reasons.length === 0;
      const traceId = `${sourceId}.${capability.id}.available`;
      state.facts[traceId] = available;
      state.traces[traceId] = {
        id: traceId,
        result: available,
        nodes: [
          {
            id: `${traceId}.eligibility`,
            operation: "evaluate-movement-capability-eligibility",
            inputs: [
              capability.requiresNoArmor,
              wearingArmor,
              capability.requiresNoShield,
              wieldingShield,
              walkingSpeed,
            ],
            output: available,
            label:
              "Equipment and final Speed eligibility; turn timing and remaining movement are manually declared.",
          },
          {
            id: `${traceId}.scope`,
            operation: "describe-movement-capability-scope",
            inputs: [
              capability.surfaces,
              capability.ownTurnOnly,
              capability.preventsFallingDuringMovement,
            ],
            output: capability.surfaces,
            label: "Does not grant an independent movement budget or a Climb, Swim, or Fly Speed.",
          },
        ],
        sourceReferences: [
          ...entitySourceReferences(entity),
          ...(state.traces[speed?.traceId ?? ""]?.sourceReferences ?? []),
        ],
      };
      return {
        id: capability.id,
        sourceId,
        sourceName: entity.name.en ?? sourceId,
        surfaces: capability.surfaces,
        ownTurnOnly: capability.ownTurnOnly,
        preventsFallingDuringMovement: capability.preventsFallingDuringMovement,
        instructions: capability.instructions,
        available,
        reasons,
        walkingSpeed,
        speedTraceId: speed?.traceId ?? "speed.walking",
        traceId,
      };
    });
  });
}

function evaluateFeatureSaveDifficultyClass(
  character: CharacterDocument,
  index: PackageIndex,
  state: EngineState,
): void {
  const classEntity = startingClassEntity(character, index);
  if (classEntity === undefined) {
    return;
  }
  const classBody = classBodySchema.parse(classEntity.body);
  if (classBody.featureSaveAbility === undefined) {
    return;
  }
  const classSlug = classEntity.id.split(".").at(-1) ?? classEntity.id;
  const abilityModifier = requireNumber(
    state.facts[`ability.${classBody.featureSaveAbility}.modifier`] ?? null,
    `${classEntity.name.en ?? classEntity.id} feature save ability modifier`,
  );
  const proficiencyBonus = requireNumber(state.facts.proficiencyBonus ?? null, "Proficiency Bonus");
  const value = 8 + abilityModifier + proficiencyBonus;
  const traceId = `classFeature.${classSlug}.saveDifficultyClass`;
  state.facts[traceId] = value;
  state.values[traceId] = { value, traceId };
  state.traces[traceId] = {
    id: traceId,
    result: value,
    nodes: [
      {
        id: `${traceId}.sum`,
        operation: "add-feature-save-base-ability-and-proficiency",
        inputs: [8, abilityModifier, proficiencyBonus],
        output: value,
      },
    ],
    sourceReferences: entitySourceReferences(classEntity),
  };
}

function evaluateAbilities(state: EngineState): void {
  for (const ability of abilities) {
    const traceId = `ability.${ability}.modifier`;
    const expression: Expr = {
      kind: "floor",
      value: {
        kind: "multiply",
        args: [
          {
            kind: "add",
            args: [
              { kind: "ref", path: `ability.${ability}.score` },
              { kind: "literal", value: -10 },
            ],
          },
          { kind: "literal", value: 0.5 },
        ],
      },
    };
    const result = new ExpressionEvaluator({ facts: state.facts }).evaluate(expression, traceId);
    const modifier = requireNumber(result.value, traceId);
    state.facts[traceId] = modifier;
    state.values[traceId] = { value: modifier, traceId };
    state.traces[traceId] = result.trace;
  }
}

function evaluateProficiency(state: EngineState): void {
  const traceId = "proficiencyBonus";
  const expression: Expr = {
    kind: "add",
    args: [
      { kind: "literal", value: 2 },
      {
        kind: "floor",
        value: {
          kind: "multiply",
          args: [
            {
              kind: "add",
              args: [
                { kind: "ref", path: "character.level" },
                { kind: "literal", value: -1 },
              ],
            },
            { kind: "literal", value: 0.25 },
          ],
        },
      },
    ],
  };
  const result = new ExpressionEvaluator({ facts: state.facts }).evaluate(expression, traceId);
  const bonus = requireNumber(result.value, traceId);
  state.facts[traceId] = bonus;
  state.values[traceId] = { value: bonus, traceId };
  state.traces[traceId] = result.trace;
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

function ruleD20TestModifiers(
  rules: { ir: AuthoringIr; rule: DraftRule }[],
  state: EngineState,
  index: PackageIndex,
  granted: ReadonlySet<string>,
): D20TestModifier[] {
  return rules.flatMap(({ ir, rule }) => {
    if (
      rule.type !== "add-modifier" ||
      rule.target === undefined ||
      rule.expression === undefined ||
      (rule.target !== "unproficient-skill-checks" &&
        rule.target !== "initiative" &&
        !rule.target.startsWith("skill.") &&
        !rule.target.startsWith("savingThrow."))
    ) {
      return [];
    }
    if (
      rule.when !== undefined &&
      evaluatePredicate(rule.when, `${rule.id}.d20-modifier-applicable`, state, index, granted)
        .result !== true
    ) {
      return [];
    }
    const traceId = `${rule.id}.d20-modifier`;
    const trace = evaluateExpression(rule.expression, traceId, state, index, granted);
    state.traces[traceId] = withRuleSource(trace, ir);
    return [
      {
        target: rule.target,
        bonus: requireNumber(trace.result as JsonScalar, traceId),
        sourceId: ir.id,
        sourceReferences: sourceReferences(ir),
      },
    ];
  });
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

  const toolGrants = resolveToolGrants(character, index.entities, (code, message) => {
    addValidation(state, code, message, ["build.toolProficiencyChoices", "build.levels"]);
  });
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
  const grantedFeatures = grantedFeatureIds(classLevels, index);
  grantSubclassFeatures(character, classLevels, index, grantedFeatures);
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

function evaluateBattleBlessings(
  character: CharacterDocument,
  packages: LoadedRulesPackage[],
  index: PackageIndex,
  state: EngineState,
): AttackDamageRiderSummary[] {
  const riders: AttackDamageRiderSummary[] = [];
  for (const optionId of validFeatureOptionIds(character, packages)) {
    const entity = index.entities.get(optionId);
    const parsed = featureAutomationBodySchema.safeParse(entity?.body);
    if (entity === undefined || !parsed.success) continue;
    const sourceName = entity.name.en ?? entity.id;
    for (const bonus of parsed.data.cantripDamageBonuses) {
      const amount = requireNumber(
        state.facts[`ability.${bonus.ability}.modifier`] ?? null,
        sourceName,
      );
      const traceId = `${entity.id}.cantripDamageBonus`;
      state.traces[traceId] = {
        id: traceId,
        result: amount,
        nodes: [
          {
            id: `${traceId}.ability`,
            operation: "class-cantrip-damage-bonus",
            inputs: [bonus.castingClassId, bonus.ability, amount],
            output: amount,
          },
        ],
        sourceReferences: entitySourceReferences(entity),
      };
      for (const spell of state.spells) {
        if (spell.level !== 0 || spell.damage.length === 0 || spell.castingOptions === undefined)
          continue;
        spell.castingOptions = spell.castingOptions.map((option) =>
          option.sourceId === bonus.castingClassId
            ? {
                ...option,
                cantripDamageBonuses: [
                  ...(option.cantripDamageBonuses ?? []),
                  { sourceId: entity.id, sourceName, amount, traceId },
                ],
              }
            : option,
        );
      }
    }
    for (const [index, rider] of parsed.data.attackDamageRiders.entries()) {
      const traceId = `${entity.id}.attackDamageRider.${String(index)}`;
      state.traces[traceId] = {
        id: traceId,
        result: rider.diceCount,
        nodes: [
          {
            id: `${traceId}.grant`,
            operation: "grant-conditional-attack-damage-rider",
            inputs: [
              rider.diceCount,
              rider.diceSize,
              rider.damageTypes,
              rider.attackKinds,
              rider.frequency,
            ],
            output: rider.diceCount,
          },
        ],
        sourceReferences: entitySourceReferences(entity),
      };
      riders.push({ ...rider, sourceId: entity.id, sourceName, traceId });
    }
  }
  return riders;
}

function evaluateStatusSpellcastingEnhancements(
  statuses: readonly ActiveStatus[],
  conditions: readonly ActiveCondition[],
  granted: ReadonlySet<string>,
  index: PackageIndex,
  state: EngineState,
): void {
  const casting = state.spellcasting;
  if (casting === undefined) return;
  const active = statuses.filter(
    ({ body }) =>
      body.spellcastingEnhancement?.castingClassId === casting.classId &&
      body.sourceFeatureId !== undefined &&
      granted.has(body.sourceFeatureId),
  );
  if (active.length === 0) return;
  const sources = active.flatMap(({ entity, body }) => {
    const feature =
      body.sourceFeatureId === undefined ? undefined : index.entities.get(body.sourceFeatureId);
    return [
      ...entitySourceReferences(entity),
      ...(feature === undefined ? [] : entitySourceReferences(feature)),
    ];
  });
  const bonus = active.reduce(
    (total, { body }) => total + (body.spellcastingEnhancement?.saveDifficultyClassBonus ?? 0),
    0,
  );
  const before = casting.saveDifficultyClass;
  casting.saveDifficultyClass += bonus;
  state.facts[casting.saveTraceId] = casting.saveDifficultyClass;
  state.values[casting.saveTraceId] = {
    value: casting.saveDifficultyClass,
    traceId: casting.saveTraceId,
  };
  const saveTrace = state.traces[casting.saveTraceId];
  if (saveTrace) {
    saveTrace.result = casting.saveDifficultyClass;
    saveTrace.nodes.push({
      id: `${casting.saveTraceId}.statuses`,
      operation: "apply-class-spellcasting-statuses",
      inputs: [before, bonus, ...active.map(({ entity }) => entity.id)],
      output: casting.saveDifficultyClass,
    });
    saveTrace.sourceReferences.push(...sources);
  }
  const attacks = conditions.flatMap(({ entity, body }) =>
    body.d20RollEffects
      .filter(({ scope }) => scope === "attack-rolls")
      .map((effect) => ({ ...effect, source: entity.id })),
  );
  const advantages = [
    ...attacks.filter(({ kind }) => kind === "advantage").map(({ source }) => source),
    ...active
      .filter(({ body }) => body.spellcastingEnhancement?.attackRollAdvantage)
      .map(({ entity }) => entity.id),
  ];
  const disadvantages = attacks
    .filter(({ kind }) => kind === "disadvantage")
    .map(({ source }) => source);
  const attackRollMode = resolveRollMode(advantages, disadvantages);
  casting.attackRollMode = attackRollMode;
  const attackTrace = state.traces[casting.attackTraceId];
  if (attackTrace) {
    attackTrace.nodes.push({
      id: `${casting.attackTraceId}.mode`,
      operation: "resolve-class-spell-attack-mode",
      inputs: [advantages, disadvantages],
      output: casting.attackRollMode,
    });
    attackTrace.sourceReferences.push(
      ...sources,
      ...conditions.flatMap(({ entity }) => entitySourceReferences(entity)),
    );
  }
  for (const spell of state.spells) {
    if (spell.castingOptions === undefined) continue;
    spell.castingOptions = spell.castingOptions.map((option) =>
      option.sourceId === casting.classId
        ? {
            ...option,
            saveDifficultyClass: casting.saveDifficultyClass,
            attackRollMode,
          }
        : option,
    );
  }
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
  if (preparedLists.sourceFeatureId !== undefined) {
    const feature = index.entities.get(preparedLists.sourceFeatureId);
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
            preparedLists.calculation.preparedNow,
            preparedLists.calculation.preparedBeforeExpansion,
            preparedLists.calculation.levelsWithExpansion,
            preparedLists.calculation.replacementsPerLevel,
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
  state.resistances.add(damageType);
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

function validateConcentration(
  character: CharacterDocument,
  index: PackageIndex,
  state: EngineState,
): void {
  if (character.state.concentrationSpellId === undefined) return;
  if (state.facts["actions.disabled"] === true) {
    addValidation(
      state,
      "CONDITION_BREAKS_CONCENTRATION",
      "The active condition prevents maintaining Concentration.",
      ["state.concentrationSpellId", "state.conditionIds"],
    );
  }
  const spellId = character.state.concentrationSpellId;
  const concentration = index.entities.get(spellId);
  if (concentration?.kind !== "spell" || !spellBodySchema.parse(concentration.body).concentration) {
    addValidation(
      state,
      "CONCENTRATION_SPELL_INVALID",
      `${spellId} is not a loaded Concentration spell.`,
      ["state.concentrationSpellId"],
    );
  } else if (!state.spells.some((spell) => spell.id === spellId)) {
    addValidation(
      state,
      "CONCENTRATION_SPELL_NOT_KNOWN",
      `${spellId} is not available to this character.`,
      ["state.concentrationSpellId"],
    );
  }
}

function grantedFeatureIds(classLevels: Map<string, number>, index: PackageIndex): Set<string> {
  const granted = new Set<string>();
  for (const [classId, classLevel] of classLevels) {
    const entity = index.entities.get(classId);
    if (entity?.kind !== "class") {
      continue;
    }
    const body = classBodySchema.parse(entity.body);
    for (const row of body.progression) {
      if (row.level > classLevel) {
        continue;
      }
      for (const feature of row.features) {
        if (feature.entityId !== null) {
          granted.add(feature.entityId);
        }
      }
    }
  }
  return granted;
}

function grantSubclassFeatures(
  character: CharacterDocument,
  classLevels: ReadonlyMap<string, number>,
  index: PackageIndex,
  granted: Set<string>,
): void {
  if (character.build.subclassId === undefined) {
    return;
  }
  const subclass = index.entities.get(character.build.subclassId);
  if (subclass?.kind !== "subclass") {
    return;
  }
  const body = subclassBodySchema.parse(subclass.body);
  const classLevel = classLevels.get(body.parentClassId) ?? 0;
  granted.add(subclass.id);
  for (const row of body.progression) {
    if (row.level <= classLevel) {
      row.features.forEach((featureId) => granted.add(featureId));
    }
  }
}

function applicableRules(
  index: PackageIndex,
  granted: ReadonlySet<string>,
): { ir: AuthoringIr; rule: DraftRule }[] {
  return index.authoringIr.flatMap((ir) =>
    granted.has(ir.id) ? ir.proposedRules.map((rule) => ({ ir, rule })) : [],
  );
}

function ruleRollEffects(
  rules: { ir: AuthoringIr; rule: DraftRule }[],
  state: EngineState,
  index: PackageIndex,
  granted: ReadonlySet<string>,
): D20RollEffect[] {
  return rules.flatMap(({ ir, rule }) => {
    if (rule.type !== "grant-advantage" || rule.target === undefined) {
      return [];
    }
    if (
      rule.when !== undefined &&
      evaluatePredicate(rule.when, `${rule.id}.advantage-applicable`, state, index, granted)
        .result !== true
    ) {
      return [];
    }
    return [{ testId: rule.target, kind: "advantage" as const, source: ir.id }];
  });
}

interface AttackRuleSummary {
  readonly attacksPerAction: number;
  readonly criticalHitThreshold: number;
  readonly criticalHitTraceId: string;
}

function evaluateAttackRules(
  rules: { ir: AuthoringIr; rule: DraftRule }[],
  granted: ReadonlySet<string>,
  index: PackageIndex,
  state: EngineState,
): AttackRuleSummary {
  let attacksPerAction = 1;
  let criticalHitThreshold = 20;
  const attackCountSources: SourceReference[] = [];
  const criticalSources: SourceReference[] = [];
  for (const { ir, rule } of rules) {
    if (
      (rule.type !== "set-attack-count" && rule.type !== "set-critical-threshold") ||
      rule.expression === undefined
    ) {
      continue;
    }
    const traceId =
      rule.type === "set-attack-count"
        ? "attackAction.attacks"
        : "weaponAttacks.criticalHitThreshold";
    const trace = evaluateExpression(rule.expression, traceId, state, index, granted);
    const value = requireNumber(trace.result as JsonScalar, traceId);
    state.traces[traceId] = withRuleSource(trace, ir);
    if (rule.type === "set-attack-count") {
      attacksPerAction = value;
      attackCountSources.push(...sourceReferences(ir));
    } else {
      criticalHitThreshold = value;
      criticalSources.push(...sourceReferences(ir));
    }
  }
  const attackCountTraceId = "attackAction.attacks";
  state.traces[attackCountTraceId] ??= {
    id: attackCountTraceId,
    result: attacksPerAction,
    nodes: [
      {
        id: `${attackCountTraceId}.base`,
        operation: "base-attacks-per-action",
        inputs: [],
        output: attacksPerAction,
      },
    ],
    sourceReferences: attackCountSources,
  };
  state.facts[attackCountTraceId] = attacksPerAction;
  state.values[attackCountTraceId] = {
    value: attacksPerAction,
    traceId: attackCountTraceId,
  };
  const criticalHitTraceId = "weaponAttacks.criticalHitThreshold";
  state.traces[criticalHitTraceId] ??= {
    id: criticalHitTraceId,
    result: criticalHitThreshold,
    nodes: [
      {
        id: `${criticalHitTraceId}.base`,
        operation: "base-critical-hit-threshold",
        inputs: [],
        output: criticalHitThreshold,
      },
    ],
    sourceReferences: criticalSources,
  };
  state.facts[criticalHitTraceId] = criticalHitThreshold;
  state.values[criticalHitTraceId] = {
    value: criticalHitThreshold,
    traceId: criticalHitTraceId,
  };
  return { attacksPerAction, criticalHitThreshold, criticalHitTraceId };
}

function evaluateResources(
  character: CharacterDocument,
  rules: { ir: AuthoringIr; rule: DraftRule }[],
  granted: ReadonlySet<string>,
  index: PackageIndex,
  state: EngineState,
): Record<string, number> {
  const remaining: Record<string, number> = {};
  for (const { ir, rule } of rules) {
    if (rule.type !== "grant-resource" || rule.expression === undefined) {
      continue;
    }
    const resourceId = rule.target ?? rule.id;
    const maximumTraceId = `${resourceId}.maximum`;
    const maximumTrace = evaluateExpression(rule.expression, maximumTraceId, state, index, granted);
    state.traces[maximumTraceId] = withRuleSource(maximumTrace, ir);
    const maximum = requireNumber(maximumTrace.result as JsonScalar, maximumTraceId);
    const expended = character.state.expendedResources[resourceId] ?? 0;
    if (expended > maximum) {
      addValidation(
        state,
        "RESOURCE_EXPENDED_ABOVE_MAXIMUM",
        `Expended ${resourceId} uses exceed its maximum.`,
        [`state.expendedResources.${resourceId}`],
      );
    }
    const current = Math.max(0, maximum - expended);
    const traceId = `${resourceId}.current`;
    state.traces[traceId] = {
      id: traceId,
      result: current,
      nodes: [
        ...prefixNodes(maximumTraceId, maximumTrace.nodes),
        {
          id: `${traceId}.subtract`,
          operation: "subtract-expended",
          inputs: [maximum, expended],
          output: current,
        },
      ],
      sourceReferences: sourceReferences(ir),
    };
    const parameters = resourceParametersSchema.parse(rule.parameters);
    const recharge = parameters.recharge
      .filter((rechargeRule) => {
        if (rechargeRule.classId === undefined || rechargeRule.minimumClassLevel === undefined) {
          return true;
        }
        const className = rechargeRule.classId.split(".").at(-1);
        return (
          className !== undefined &&
          typeof state.facts[`classLevel.${className}`] === "number" &&
          Number(state.facts[`classLevel.${className}`]) >= rechargeRule.minimumClassLevel
        );
      })
      .map(({ event, amount }) => ({ event, amount }));
    state.resources.push({
      id: resourceId,
      maximum,
      expended,
      current,
      recharge,
      traceId,
    });
    state.values[maximumTraceId] = { value: maximum, traceId: maximumTraceId };
    state.values[traceId] = { value: current, traceId };
    state.facts[maximumTraceId] = maximum;
    state.facts[traceId] = current;
    remaining[resourceId] = current;
  }
  return remaining;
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
    state.resistances.add(damageType);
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
    if (damageType !== undefined) state.resistances.add(damageType);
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

function evaluateArmorClass(
  rules: { ir: AuthoringIr; rule: DraftRule }[],
  granted: ReadonlySet<string>,
  index: PackageIndex,
  state: EngineState,
  equipment: EquipmentContext,
  statuses: readonly ActiveStatus[],
): void {
  const candidates: {
    id: string;
    applicable: boolean;
    value?: number;
    rejectionReasons: string[];
    trace: CalculationTrace;
    sourceReferences: SourceReference[];
  }[] = [];
  let ruleModifierBonus = 0;
  const ruleModifierNodes: TraceNode[] = [];
  const ruleModifierSources: SourceReference[] = [];
  for (const { ir, rule } of rules) {
    if (
      rule.type !== "add-modifier" ||
      rule.target !== "armor-class" ||
      rule.expression === undefined
    ) {
      continue;
    }
    const applicable =
      rule.when === undefined ||
      evaluatePredicate(rule.when, `armorClass.${rule.id}.applicable`, state, index, granted)
        .result === true;
    if (!applicable) {
      continue;
    }
    const modifierTrace = evaluateExpression(
      rule.expression,
      `armorClass.${rule.id}.modifier`,
      state,
      index,
      granted,
    );
    const modifier = requireNumber(
      modifierTrace.result as JsonScalar,
      `armorClass.${rule.id}.modifier`,
    );
    ruleModifierBonus += modifier;
    ruleModifierNodes.push(...prefixNodes(`armorClass.${rule.id}`, modifierTrace.nodes), {
      id: `armorClass.${rule.id}.apply`,
      operation: "apply-armor-class-modifier",
      inputs: [modifier],
      output: modifier,
      label: ir.text.title,
    });
    ruleModifierSources.push(...sourceReferences(ir));
  }
  const equippedArmor = equipment.items.filter(
    (item) => item.equipped && item.entity?.kind === "equipment-armor",
  );
  const equippedShield = equipment.items.find(
    (item) => item.equipped && item.entity?.kind === "equipment-shield",
  );
  const shieldArmor =
    equippedShield === undefined ? undefined : armorBodySchema.parse(equippedShield.entity?.body);
  const shieldBonus =
    equipment.armorTraining.has("shield") && shieldArmor?.armorClass.kind === "bonus"
      ? shieldArmor.armorClass.bonus
      : 0;
  const shieldSources =
    shieldBonus > 0 && equippedShield?.entity !== undefined
      ? entitySourceReferences(equippedShield.entity)
      : [];
  const baseTrace = new ExpressionEvaluator({ facts: state.facts }).evaluate(
    {
      kind: "add",
      args: [
        { kind: "literal", value: 10 },
        { kind: "ref", path: "ability.dexterity.modifier" },
        { kind: "literal", value: shieldBonus },
        { kind: "literal", value: ruleModifierBonus },
      ],
    },
    "armorClass.base",
  );
  candidates.push({
    id: "base-unarmored",
    applicable: equippedArmor.length === 0,
    value: requireNumber(baseTrace.value, "Base Armor Class"),
    rejectionReasons:
      equippedArmor.length === 0 ? [] : ["An equipped armor suit replaces the unarmored formula."],
    trace: baseTrace.trace,
    sourceReferences: [...shieldSources, ...ruleModifierSources],
  });
  for (const resolved of equippedArmor) {
    const entity = resolved.entity;
    if (entity === undefined) {
      continue;
    }
    const armor = armorBodySchema.parse(entity.body);
    const dexterityModifier = requireNumber(
      state.facts["ability.dexterity.modifier"] ?? null,
      "Dexterity modifier",
    );
    let value: number;
    const inputs: JsonScalar[] = [];
    switch (armor.armorClass.kind) {
      case "fixed":
        value = armor.armorClass.base + shieldBonus + ruleModifierBonus;
        inputs.push(armor.armorClass.base, shieldBonus, ruleModifierBonus);
        break;
      case "formula": {
        const dexterityContribution =
          armor.armorClass.dexterityCap === null
            ? dexterityModifier
            : Math.min(dexterityModifier, armor.armorClass.dexterityCap);
        value = armor.armorClass.base + dexterityContribution + shieldBonus + ruleModifierBonus;
        inputs.push(armor.armorClass.base, dexterityContribution, shieldBonus, ruleModifierBonus);
        break;
      }
      case "bonus":
        continue;
    }
    const traceId = `armorClass.${resolved.item.id}`;
    candidates.push({
      id: `equipped-${resolved.item.id}`,
      applicable: true,
      value,
      rejectionReasons: [],
      trace: {
        id: traceId,
        result: value,
        nodes: [
          ...ruleModifierNodes,
          {
            id: `${traceId}.formula`,
            operation: "equipped-armor-formula",
            inputs,
            output: value,
            label: entity.name.en ?? entity.id,
          },
        ],
        sourceReferences: [
          ...entitySourceReferences(entity),
          ...shieldSources,
          ...ruleModifierSources,
        ],
      },
      sourceReferences: [
        ...entitySourceReferences(entity),
        ...shieldSources,
        ...ruleModifierSources,
      ],
    });
  }
  for (const { ir, rule } of rules) {
    if (
      rule.type !== "add-candidate-calculation" ||
      rule.target !== "armor-class" ||
      rule.expression === undefined
    ) {
      continue;
    }
    const predicateTrace =
      rule.when === undefined
        ? undefined
        : evaluatePredicate(rule.when, `armorClass.${rule.id}.applicable`, state, index, granted);
    if (predicateTrace?.result === false) {
      candidates.push({
        id: rule.id,
        applicable: false,
        rejectionReasons: ["Applicability predicate evaluated to false."],
        trace: predicateTrace,
        sourceReferences: sourceReferences(ir),
      });
      continue;
    }
    const traceId = `armorClass.${rule.id}.value`;
    const valueTrace = evaluateExpression(rule.expression, traceId, state, index, granted);
    const unshieldedValue = requireNumber(valueTrace.result as JsonScalar, traceId);
    const value = unshieldedValue + shieldBonus + ruleModifierBonus;
    const trace =
      shieldBonus === 0 && ruleModifierBonus === 0
        ? valueTrace
        : {
            ...valueTrace,
            result: value,
            nodes: [
              ...valueTrace.nodes,
              {
                id: `${traceId}.shield`,
                operation: "add-armor-class-bonuses",
                inputs: [unshieldedValue, shieldBonus, ruleModifierBonus],
                output: value,
              },
            ],
          };
    candidates.push({
      id: rule.id,
      applicable: true,
      value,
      rejectionReasons: [],
      trace,
      sourceReferences: [...sourceReferences(ir), ...shieldSources, ...ruleModifierSources],
    });
  }
  for (const { entity, body } of statuses) {
    const formula = body.armorClassCandidate;
    if (formula === undefined) continue;
    const applicable = !formula.requiresUnarmored || equippedArmor.length === 0;
    const abilityModifier = requireNumber(
      state.facts[`ability.${formula.ability}.modifier`] ?? null,
      `${formula.ability} modifier`,
    );
    const value = formula.base + abilityModifier + shieldBonus + ruleModifierBonus;
    const traceId = `armorClass.${entity.id}.value`;
    candidates.push({
      id: entity.id,
      applicable,
      ...(applicable ? { value } : {}),
      rejectionReasons: applicable ? [] : ["This formula requires the character to wear no armor."],
      trace: {
        id: traceId,
        result: applicable ? value : false,
        nodes: [
          ...ruleModifierNodes,
          {
            id: `${traceId}.formula`,
            operation: "status-armor-class-formula",
            inputs: [formula.base, abilityModifier, shieldBonus, ruleModifierBonus],
            output: applicable ? value : false,
            label: entity.name.en ?? entity.id,
          },
        ],
        sourceReferences: [
          ...entitySourceReferences(entity),
          ...shieldSources,
          ...ruleModifierSources,
        ],
      },
      sourceReferences: [
        ...entitySourceReferences(entity),
        ...shieldSources,
        ...ruleModifierSources,
      ],
    });
  }
  const statusArmorClassBonus = statuses.reduce(
    (total, { body }) => total + (body.armorClassBonus ?? 0),
    0,
  );
  const statusArmorClassSources = statuses
    .filter(({ body }) => body.armorClassBonus !== undefined)
    .flatMap(({ entity }) => entitySourceReferences(entity));
  if (statusArmorClassBonus !== 0) {
    for (const candidate of candidates) {
      if (!candidate.applicable || candidate.value === undefined) continue;
      const before = candidate.value;
      candidate.value += statusArmorClassBonus;
      candidate.trace = {
        ...candidate.trace,
        result: candidate.value,
        nodes: [
          ...candidate.trace.nodes,
          {
            id: `${candidate.trace.id}.statuses`,
            operation: "add-status-armor-class-bonuses",
            inputs: [before, statusArmorClassBonus],
            output: candidate.value,
          },
        ],
        sourceReferences: [...candidate.trace.sourceReferences, ...statusArmorClassSources],
      };
      candidate.sourceReferences.push(...statusArmorClassSources);
    }
  }
  for (const { entity, body } of statuses) {
    const minimum = body.armorClassMinimum;
    if (minimum === undefined) continue;
    const traceId = `armorClass.${entity.id}.minimum`;
    const sourceReferences = entitySourceReferences(entity);
    candidates.push({
      id: entity.id,
      applicable: true,
      value: minimum,
      rejectionReasons: [],
      trace: {
        id: traceId,
        result: minimum,
        nodes: [
          {
            id: traceId,
            operation: "status-armor-class-minimum",
            inputs: [minimum],
            output: minimum,
            label: entity.name.en ?? entity.id,
          },
        ],
        sourceReferences,
      },
      sourceReferences,
    });
  }
  const applicableCandidates = candidates.filter(
    (candidate): candidate is typeof candidate & { value: number } =>
      candidate.applicable && candidate.value !== undefined,
  );
  const selected = applicableCandidates.reduce((best, candidate) =>
    candidate.value > best.value ? candidate : best,
  );
  const traceId = "armorClass";
  state.traces[traceId] = {
    id: traceId,
    result: selected.value,
    nodes: [
      ...candidates.flatMap((candidate) =>
        prefixNodes(`armorClass.${candidate.id}`, candidate.trace.nodes),
      ),
      {
        id: "armorClass.select",
        operation: "select-highest-applicable-candidate",
        inputs: applicableCandidates.map((candidate) => candidate.value),
        output: selected.value,
        label: selected.id,
      },
    ],
    sourceReferences: candidates.flatMap((candidate) => candidate.sourceReferences),
  };
  state.values[traceId] = {
    value: selected.value,
    selectedCandidate: selected.id,
    candidates: candidates.map((candidate) => ({
      id: candidate.id,
      applicable: candidate.applicable,
      ...(candidate.value === undefined ? {} : { value: candidate.value }),
      rejectionReasons: candidate.rejectionReasons,
    })),
    traceId,
  };
  state.facts[traceId] = selected.value;
}

function weaponIsProficient(
  weapon: z.infer<typeof weaponBodySchema>,
  equipment: EquipmentContext,
): boolean {
  return (
    equipment.weaponProficiencies.has(weapon.category) ||
    equipment.conditionalWeaponProficiencies.some(
      (grant) =>
        grant.category === weapon.category &&
        grant.attackType === weapon.attackType &&
        grant.requiredProperties.every((property) => weapon.properties.includes(property)),
    )
  );
}

function weaponIsMonkWeapon(
  weapon: z.infer<typeof weaponBodySchema>,
  martialArts: NonNullable<z.infer<typeof classBodySchema>["martialArts"]>,
): boolean {
  return (
    weapon.attackType === martialArts.monkWeapon.attackType &&
    (martialArts.monkWeapon.categories.includes(weapon.category) ||
      martialArts.monkWeapon.conditionalCategories.some(
        (grant) =>
          grant.category === weapon.category &&
          grant.requiredProperties.every((property) => weapon.properties.includes(property)),
      ))
  );
}

function evaluateAttacks(
  character: CharacterDocument,
  equipment: EquipmentContext,
  attackRules: AttackRuleSummary,
  index: PackageIndex,
  state: EngineState,
): void {
  const proficiencyBonus = requireNumber(state.facts.proficiencyBonus ?? null, "Proficiency Bonus");
  const strengthModifier = requireNumber(
    state.facts["ability.strength.modifier"] ?? null,
    "Strength modifier",
  );
  const dexterityModifier = requireNumber(
    state.facts["ability.dexterity.modifier"] ?? null,
    "Dexterity modifier",
  );
  const selectedMasteries = new Set(character.loadout.selectedWeaponMasteryIds);
  const classLevels = new Map<string, number>();
  for (const level of character.build.levels)
    classLevels.set(level.classId, (classLevels.get(level.classId) ?? 0) + 1);
  const granted = grantedFeatureIds(classLevels, index);
  grantSubclassFeatures(character, classLevels, index, granted);
  state.validations.push(
    ...validateExpertiseChoices(character, [...index.entities.values()], granted),
  );
  const masteryReplacements = [...granted].flatMap((id) => {
    const entity = index.entities.get(id);
    const body = featureAutomationBodySchema.safeParse(entity?.body);
    return entity !== undefined && body.success && body.data.weaponMasteryReplacements.length > 0
      ? [{ entity, properties: body.data.weaponMasteryReplacements }]
      : [];
  });
  const classEntity = startingClassEntity(character, index);
  const classBody = classEntity === undefined ? undefined : classBodySchema.parse(classEntity.body);
  const classLevel =
    classEntity === undefined
      ? 0
      : character.build.levels.filter((level) => level.classId === classEntity.id).length;
  const masteryCapacity =
    classBody?.progression.find((row) => row.level === classLevel)?.weaponMastery ?? 0;
  const classProgression = classBody?.progression.find((row) => row.level === classLevel);
  const martialArts = classBody?.martialArts;
  const equippedWeapons = equipment.items.filter(
    (item) => item.equipped && item.entity?.kind === "equipment-weapon",
  );
  const martialArtsActive =
    martialArts !== undefined &&
    classProgression?.martialArtsDie !== undefined &&
    state.facts["equipment.wearingArmor"] === false &&
    state.facts["equipment.wieldingShield"] === false &&
    equippedWeapons.every((item) =>
      item.entity === undefined
        ? false
        : weaponIsMonkWeapon(weaponBodySchema.parse(item.entity.body), martialArts),
    );
  if (selectedMasteries.size > masteryCapacity) {
    addValidation(
      state,
      "WEAPON_MASTERY_SELECTION_LIMIT",
      `Selected Weapon Masteries exceed the maximum of ${String(masteryCapacity)}.`,
      ["loadout.selectedWeaponMasteryIds"],
    );
  } else if (selectedMasteries.size < masteryCapacity) {
    addValidation(
      state,
      "WEAPON_MASTERY_SELECTION_COUNT",
      `Select ${String(masteryCapacity)} Weapon Masteries for this class level.`,
      ["loadout.selectedWeaponMasteryIds"],
    );
  }

  const ownedWeaponIds = new Set(
    equipment.items
      .filter((resolved) => resolved.entity?.kind === "equipment-weapon")
      .map((resolved) => resolved.item.entityId),
  );
  for (const masteryId of selectedMasteries) {
    const entity = index.entities.get(masteryId);
    if (entity?.kind !== "equipment-weapon") {
      addValidation(
        state,
        "WEAPON_MASTERY_ENTITY_INVALID",
        `${masteryId} is not a loaded weapon.`,
        ["loadout.selectedWeaponMasteryIds"],
      );
    } else if (!ownedWeaponIds.has(masteryId)) {
      addValidation(
        state,
        "WEAPON_MASTERY_WEAPON_NOT_OWNED",
        `${masteryId} is selected for mastery but is not in inventory.`,
        ["loadout.selectedWeaponMasteryIds"],
        "warning",
      );
    } else {
      const weapon = weaponBodySchema.parse(entity.body);
      if (!weaponIsProficient(weapon, equipment)) {
        addValidation(
          state,
          "WEAPON_MASTERY_REQUIRES_PROFICIENCY",
          `${masteryId} cannot be selected without weapon proficiency.`,
          ["loadout.selectedWeaponMasteryIds"],
        );
      } else if (
        classBody?.weaponMasteryChoice !== undefined &&
        !(
          (classBody.weaponMasteryChoice.categories.includes(weapon.category) &&
            classBody.weaponMasteryChoice.attackTypes.includes(weapon.attackType)) ||
          classBody.weaponMasteryChoice.conditionalCategories.some(
            (condition) =>
              condition.category === weapon.category &&
              condition.attackType === weapon.attackType &&
              condition.requiredProperties.every((property) =>
                weapon.properties.includes(property),
              ),
          )
        )
      ) {
        addValidation(
          state,
          "WEAPON_MASTERY_CLASS_RESTRICTION",
          `${masteryId} is not eligible for this class's Weapon Mastery choice.`,
          ["loadout.selectedWeaponMasteryIds"],
        );
      }
    }
  }

  for (const resolved of equipment.items) {
    const entity = resolved.entity;
    if (entity?.kind !== "equipment-weapon") {
      continue;
    }
    const weapon = weaponBodySchema.parse(entity.body);
    const finesse = weapon.properties.includes("finesse");
    const monkWeapon = martialArtsActive && weaponIsMonkWeapon(weapon, martialArts);
    const ability: Ability =
      finesse || monkWeapon
        ? dexterityModifier > strengthModifier
          ? "dexterity"
          : "strength"
        : weapon.attackType === "ranged"
          ? "dexterity"
          : "strength";
    const abilityModifier = ability === "strength" ? strengthModifier : dexterityModifier;
    const proficient = weaponIsProficient(weapon, equipment);
    const proficiency = proficient ? proficiencyBonus : 0;
    const attackModifiers = [...new Set(character.build.featIds)].flatMap((id) => {
      const entity = index.entities.get(id);
      const body = featureAutomationBodySchema.safeParse(entity?.body);
      return entity?.kind === "feat" && body.success
        ? body.data.weaponAttackModifiers
            .filter((modifier) => modifier.attackType === weapon.attackType)
            .map((modifier) => ({ ...modifier, entity }))
        : [];
    });
    const styleBonus = attackModifiers.reduce((total, modifier) => total + modifier.bonus, 0);
    const attackBonus = abilityModifier + proficiency + styleBonus;
    const attackId = `attack.${resolved.item.id}`;
    const traceId = `${attackId}.bonus`;
    const proficiencySources =
      proficient && classEntity !== undefined ? entitySourceReferences(classEntity) : [];
    state.traces[traceId] = {
      id: traceId,
      result: attackBonus,
      nodes: [
        {
          id: `${traceId}.ability`,
          operation: finesse
            ? "select-finesse-ability"
            : monkWeapon
              ? "select-martial-arts-ability"
              : "select-weapon-ability",
          inputs:
            finesse || monkWeapon
              ? [strengthModifier, dexterityModifier]
              : [weapon.attackType, abilityModifier],
          output: abilityModifier,
          label: ability,
        },
        {
          id: `${traceId}.proficiency`,
          operation: "apply-weapon-proficiency",
          inputs: [weapon.category, proficiencyBonus, proficient],
          output: proficiency,
        },
        ...attackModifiers.map((modifier, index) => ({
          id: `${traceId}.${modifier.entity.id}.${String(index)}`,
          operation: "apply-weapon-attack-modifier",
          inputs: [modifier.attackType, modifier.bonus],
          output: modifier.bonus,
        })),
        {
          id: `${traceId}.total`,
          operation: "add",
          inputs: [abilityModifier, proficiency, styleBonus],
          output: attackBonus,
        },
      ],
      sourceReferences: [
        ...entitySourceReferences(entity),
        ...proficiencySources,
        ...attackModifiers.flatMap((modifier) => entitySourceReferences(modifier.entity)),
      ],
    };
    state.facts[traceId] = attackBonus;
    state.values[traceId] = { value: attackBonus, traceId };

    const rageBonusValue =
      state.facts["state.rage.active"] === true && ability === "strength"
        ? state.values["rage.damageBonus"]?.value
        : 0;
    const rageBonus = typeof rageBonusValue === "number" ? rageBonusValue : 0;
    const damageBonus = abilityModifier + rageBonus;
    const damageTraceId = `${attackId}.damageBonus`;
    state.traces[damageTraceId] = {
      id: damageTraceId,
      result: damageBonus,
      nodes: [
        {
          id: `${damageTraceId}.ability`,
          operation: "apply-damage-ability-modifier",
          inputs: [ability, abilityModifier],
          output: abilityModifier,
        },
        {
          id: `${damageTraceId}.rage`,
          operation: "apply-rage-damage",
          inputs: [state.facts["state.rage.active"] ?? false, rageBonus],
          output: rageBonus,
          suppressed: rageBonus === 0,
          ...(rageBonus === 0
            ? { reason: "Rage is inactive or the attack does not use Strength." }
            : {}),
        },
        {
          id: `${damageTraceId}.total`,
          operation: "add",
          inputs: [abilityModifier, rageBonus],
          output: damageBonus,
        },
      ],
      sourceReferences: [
        ...entitySourceReferences(entity),
        ...(rageBonus === 0 ? [] : (state.traces["rage.damageBonus"]?.sourceReferences ?? [])),
      ],
    };
    state.facts[damageTraceId] = damageBonus;
    state.values[damageTraceId] = { value: damageBonus, traceId: damageTraceId };

    const martialArtsDie = monkWeapon ? classProgression.martialArtsDie : undefined;
    const damage =
      martialArtsDie !== undefined && (weapon.damage.diceSize ?? 0) < martialArtsDie.diceSize
        ? {
            ...weapon.damage,
            diceCount: martialArtsDie.diceCount,
            diceSize: martialArtsDie.diceSize,
          }
        : weapon.damage;
    const baseDamage: AttackSummary["damage"] = {
      ...(damage.diceCount === null ? {} : { diceCount: damage.diceCount }),
      ...(damage.diceSize === null ? {} : { diceSize: damage.diceSize }),
      ...(damage.flat === null ? {} : { flat: damage.flat }),
      bonus: damageBonus,
      type: damage.type,
      traceId: damageTraceId,
    };
    const damageModes: NonNullable<AttackSummary["damageModes"]> = [
      {
        id: "normal",
        name: "Normal / manual exception",
        damage: baseDamage,
        available: true,
        reasons: [],
        instructions:
          "Ordinary damage. Select a conditional mode to declare two-handed use or an extra Light-weapon attack.",
        requiresTwoHands: false,
      },
    ];
    const damageEffects = [...new Set(character.build.featIds)].flatMap((id) => {
      const entity = index.entities.get(id);
      const body = featureAutomationBodySchema.safeParse(entity?.body);
      return entity?.kind === "feat" && body.success ? [{ entity, body: body.data }] : [];
    });
    for (const propertyEntity of index.entities.values()) {
      if (propertyEntity.kind !== "weapon-property") continue;
      const parsed = weaponPropertyBodySchema.safeParse(propertyEntity.body);
      if (!parsed.success || !weapon.properties.includes(parsed.data.property)) continue;
      const definition = parsed.data.damageMode;
      if (
        damageModes.some((mode) => mode.id === definition.id) ||
        (definition.useVersatileDamage && weapon.attackType !== "melee")
      )
        continue;
      const abilityEffects = definition.omitPositiveAbilityModifier
        ? damageEffects.filter((effect) =>
            effect.body.extraAttackAbilityModifiers.some(
              (modifier) => modifier.weaponProperty === parsed.data.property,
            ),
          )
        : [];
      const appliedAbility =
        definition.omitPositiveAbilityModifier && abilityEffects.length === 0
          ? Math.min(0, abilityModifier)
          : abilityModifier;
      const bonus = appliedAbility + rageBonus;
      const modeTraceId = `${attackId}.damage-mode.${definition.id}`;
      const modeDamage = { ...baseDamage, bonus, traceId: modeTraceId };
      if (
        definition.useVersatileDamage &&
        weapon.versatileDamage !== undefined &&
        weapon.versatileDamage.diceSize > (modeDamage.diceSize ?? 0)
      )
        Object.assign(modeDamage, weapon.versatileDamage);
      const minima = damageEffects.flatMap((effect) =>
        effect.body.weaponDamageDieMinimums
          .filter(
            (minimum) =>
              minimum.attackType === weapon.attackType &&
              minimum.anyProperties.some((property) => weapon.properties.includes(property)) &&
              (!minimum.requiresTwoHands || definition.requiresTwoHands),
          )
          .map((minimum) => ({ ...minimum, entity: effect.entity })),
      );
      const minimum = minima.sort((a, b) => b.minimum - a.minimum)[0];
      if (minimum !== undefined) {
        const minimumTraceId = `${modeTraceId}.dieMinimum`;
        modeDamage.dieMinimum = {
          value: minimum.minimum,
          sourceName: minimum.entity.name.en ?? minimum.entity.id,
          traceId: minimumTraceId,
        };
        state.traces[minimumTraceId] = {
          id: minimumTraceId,
          result: minimum.minimum,
          nodes: [
            {
              id: `${minimumTraceId}.apply`,
              operation: "minimum-weapon-damage-die-result",
              inputs: [
                weapon.attackType,
                ...weapon.properties,
                definition.requiresTwoHands,
                minimum.minimum,
              ],
              output: minimum.minimum,
            },
          ],
          sourceReferences: entitySourceReferences(minimum.entity),
        };
      }
      const differentWeaponAvailable = equipment.items.some(
        (other) =>
          other.entity?.kind === "equipment-weapon" &&
          weaponBodySchema.parse(other.entity.body).properties.includes(parsed.data.property) &&
          (other.item.id !== resolved.item.id || other.item.quantity > 1),
      );
      const reasons = [
        ...(definition.requiresTwoHands && state.facts["equipment.wieldingShield"] === true
          ? ["Unequip your shield before declaring two-handed use."]
          : []),
        ...(definition.requiresDifferentWeapon && !differentWeaponAvailable
          ? ["Requires a different owned Light weapon; confirm it was used for the earlier attack."]
          : []),
      ];
      state.traces[modeTraceId] = {
        id: modeTraceId,
        result: bonus,
        nodes: [
          {
            id: `${modeTraceId}.ability`,
            operation: definition.omitPositiveAbilityModifier
              ? "light-extra-attack-ability-modifier"
              : "weapon-damage-ability-modifier",
            inputs: [abilityModifier, abilityEffects.length > 0],
            output: appliedAbility,
          },
          {
            id: `${modeTraceId}.dice`,
            operation: "select-weapon-damage-dice",
            inputs: [
              definition.useVersatileDamage,
              modeDamage.diceCount ?? null,
              modeDamage.diceSize ?? null,
            ],
            output: [modeDamage.diceCount ?? null, modeDamage.diceSize ?? null],
          },
          {
            id: `${modeTraceId}.total`,
            operation: "add",
            inputs: [appliedAbility, rageBonus],
            output: bonus,
          },
        ],
        sourceReferences: [
          ...entitySourceReferences(entity),
          ...entitySourceReferences(propertyEntity),
          ...abilityEffects.flatMap((effect) => entitySourceReferences(effect.entity)),
          ...state.traces[damageTraceId].sourceReferences,
        ],
      };
      damageModes.push({
        id: definition.id,
        name: definition.name,
        damage: modeDamage,
        requiresTwoHands: definition.requiresTwoHands,
        available: reasons.length === 0,
        reasons,
        instructions: definition.instructions,
      });
    }
    const damageRollChoices = damageEffects.flatMap(({ entity: feat }) => {
      const parsed = weaponDamageRollChoiceSchema.safeParse(feat.body);
      if (!parsed.success || baseDamage.diceCount === undefined) return [];
      const choiceTraceId = `${attackId}.damage-roll-choice.${feat.id}`;
      state.traces[choiceTraceId] = {
        id: choiceTraceId,
        result: parsed.data.weaponDamageRolls,
        nodes: [
          {
            id: `${choiceTraceId}.grant`,
            operation: "grant-declared-weapon-damage-pool-choice",
            inputs: [feat.id, parsed.data.trigger, parsed.data.chooseDamageRoll],
            output: parsed.data.weaponDamageRolls,
            label:
              "Declare a weapon hit and an unused once-per-turn benefit; choose one complete pool.",
          },
        ],
        sourceReferences: [...entitySourceReferences(feat), ...entitySourceReferences(entity)],
      };
      return [
        {
          sourceId: feat.id,
          sourceName: feat.name.en ?? feat.id,
          traceId: choiceTraceId,
          rollCount: parsed.data.weaponDamageRolls,
          selection: parsed.data.chooseDamageRoll,
          requiresWeaponHit: true as const,
          oncePerTurn: true as const,
        },
      ];
    });
    state.attacks.push({
      id: attackId,
      itemId: resolved.item.id,
      weaponId: entity.id,
      name: entity.name.en ?? entity.id,
      ability,
      attackBonus,
      proficient,
      damage: baseDamage,
      damageModes,
      ...(damageRollChoices.length === 0 ? {} : { damageRollChoices }),
      attackType: weapon.attackType,
      properties: weapon.properties,
      ...(weapon.range === undefined
        ? {}
        : {
            range: {
              normal: weapon.range.normal,
              long: weapon.range.long,
            },
          }),
      mastery: {
        property: weapon.mastery,
        enabled: selectedMasteries.has(entity.id) && masteryCapacity > 0,
        ...(selectedMasteries.has(entity.id) &&
        masteryCapacity > 0 &&
        masteryReplacements.length > 0
          ? {
              replacements: [
                ...new Set(masteryReplacements.flatMap(({ properties }) => properties)),
              ],
              replacementTraceId: `${attackId}.mastery-replacements`,
            }
          : {}),
      },
      criticalHitThreshold: attackRules.criticalHitThreshold,
      criticalHitTraceId: attackRules.criticalHitTraceId,
      traceId,
    });
    if (selectedMasteries.has(entity.id) && masteryCapacity > 0 && masteryReplacements.length > 0)
      state.traces[`${attackId}.mastery-replacements`] = {
        id: `${attackId}.mastery-replacements`,
        result: masteryReplacements.flatMap(({ properties }) => properties),
        nodes: [
          {
            id: `${attackId}.mastery-replacements.grant`,
            operation: "grant-per-attack-mastery-replacements",
            inputs: [entity.id],
            output: masteryReplacements.flatMap(({ properties }) => properties),
          },
        ],
        sourceReferences: masteryReplacements.flatMap(({ entity: feature }) =>
          entitySourceReferences(feature),
        ),
      };
  }
  {
    const ability: Ability =
      martialArtsActive && dexterityModifier > strengthModifier ? martialArts.ability : "strength";
    const abilityModifier = ability === "dexterity" ? dexterityModifier : strengthModifier;
    const attackBonus = abilityModifier + proficiencyBonus;
    const attackId = "attack.unarmed-strike";
    const traceId = `${attackId}.bonus`;
    const sources: SourceReference[] = [
      { entityId: "srd521.rule.unarmed-strike", sourceId: "wotc-srd-5.2.1-en", page: 190 },
      ...(martialArtsActive && classEntity !== undefined
        ? entitySourceReferences(classEntity)
        : []),
    ];
    state.traces[traceId] = {
      id: traceId,
      result: attackBonus,
      nodes: [
        {
          id: `${traceId}.ability`,
          operation: martialArtsActive
            ? "select-martial-arts-ability"
            : "select-unarmed-strike-ability",
          inputs: [strengthModifier, dexterityModifier, martialArtsActive],
          output: abilityModifier,
          label: ability,
        },
        {
          id: `${traceId}.proficiency`,
          operation: "apply-unarmed-strike-proficiency",
          inputs: [proficiencyBonus],
          output: proficiencyBonus,
        },
        {
          id: `${traceId}.total`,
          operation: "add",
          inputs: [abilityModifier, proficiencyBonus],
          output: attackBonus,
        },
      ],
      sourceReferences: sources,
    };
    state.facts[traceId] = attackBonus;
    state.values[traceId] = { value: attackBonus, traceId };
    const damageBonusTraceId = `${attackId}.damageBonus`;
    const rageBonusValue =
      state.facts["state.rage.active"] === true && ability === "strength"
        ? state.values["rage.damageBonus"]?.value
        : 0;
    const rageBonus = typeof rageBonusValue === "number" ? rageBonusValue : 0;
    const damageBonus = abilityModifier + rageBonus;
    state.traces[damageBonusTraceId] = {
      id: damageBonusTraceId,
      result: damageBonus,
      nodes: [
        {
          id: `${damageBonusTraceId}.ability`,
          operation: "apply-damage-ability-modifier",
          inputs: [ability, abilityModifier],
          output: abilityModifier,
        },
        {
          id: `${damageBonusTraceId}.rage`,
          operation: "add-rage-damage",
          inputs: [abilityModifier, rageBonus],
          output: damageBonus,
        },
      ],
      sourceReferences: [
        ...sources,
        ...(rageBonus === 0 ? [] : (state.traces["rage.damageBonus"]?.sourceReferences ?? [])),
      ],
    };
    state.facts[damageBonusTraceId] = damageBonus;
    state.values[damageBonusTraceId] = { value: damageBonus, traceId: damageBonusTraceId };
    const alternateSave = martialArts?.grappleSave;
    const alternateModifier =
      alternateSave === undefined
        ? strengthModifier
        : requireNumber(
            state.facts[`ability.${alternateSave.ability}.modifier`] ?? null,
            "Alternate grapple save modifier",
          );
    const grappleAbility =
      martialArtsActive && alternateSave !== undefined && alternateModifier > strengthModifier
        ? alternateSave.ability
        : "strength";
    const grappleModifier = grappleAbility === "strength" ? strengthModifier : alternateModifier;
    const grappleTraceId = `${attackId}.grapple.saveDC`;
    const grappleDifficultyClass = 8 + grappleModifier + proficiencyBonus;
    const saveFeature =
      alternateSave === undefined ? undefined : index.entities.get(alternateSave.sourceFeatureId);
    state.traces[grappleTraceId] = {
      id: grappleTraceId,
      result: grappleDifficultyClass,
      nodes: [
        {
          id: `${grappleTraceId}.formula`,
          operation: "derive-unarmed-grapple-save-dc",
          inputs: [8, grappleAbility, grappleModifier, proficiencyBonus, martialArtsActive],
          output: grappleDifficultyClass,
          label:
            "8 + chosen permitted ability modifier + Proficiency Bonus; target chooses Strength or Dexterity save",
        },
      ],
      sourceReferences: [
        { entityId: "srd521.rule.unarmed-strike", sourceId: "wotc-srd-5.2.1-en", page: 190 },
        ...(saveFeature === undefined ? [] : entitySourceReferences(saveFeature)),
      ],
    };
    state.attacks.push({
      id: attackId,
      itemId: "unarmed-strike",
      grapple: {
        difficultyClass: grappleDifficultyClass,
        ability: grappleAbility,
        traceId: grappleTraceId,
        maximumTargetSizeSteps: 1,
        requiresFreeHand: true,
      },
      weaponId: "srd521.attack.unarmed-strike",
      name: "Unarmed Strike",
      ability,
      attackBonus,
      proficient: true,
      damage: {
        ...(martialArtsActive && classProgression.martialArtsDie !== undefined
          ? {
              diceCount: classProgression.martialArtsDie.diceCount,
              diceSize: classProgression.martialArtsDie.diceSize,
            }
          : { flat: 1 }),
        bonus: damageBonus,
        type: "bludgeoning",
        traceId: damageBonusTraceId,
      },
      attackType: "melee",
      properties: ["unarmed-strike", ...(martialArtsActive ? ["martial-arts"] : [])],
      criticalHitThreshold: attackRules.criticalHitThreshold,
      criticalHitTraceId: attackRules.criticalHitTraceId,
      traceId,
    });
  }
}

function evaluateConditionalRules(
  character: CharacterDocument,
  rules: { ir: AuthoringIr; rule: DraftRule }[],
  granted: ReadonlySet<string>,
  resourceAmounts: Readonly<Record<string, number>>,
  index: PackageIndex,
  state: EngineState,
): void {
  for (const { ir, rule } of rules) {
    if (rule.type === "grant-action" && rule.when !== undefined) {
      const traceId = `${rule.target ?? rule.id}.available`;
      const trace = evaluatePredicate(rule.when, traceId, state, index, granted, resourceAmounts);
      state.traces[traceId] = withRuleSource(trace, ir);
      const available = trace.result === true;
      const parameters = actionParametersSchema.parse(rule.parameters);
      const actionParameters: Record<string, JsonValue> = {};
      if (parameters.grantsHeroicInspiration !== undefined)
        actionParameters.grantsHeroicInspiration = parameters.grantsHeroicInspiration;
      if (parameters.reactionAttack !== undefined)
        actionParameters.reactionAttack = parameters.reactionAttack;
      if (parameters.assistedInstructions !== undefined)
        actionParameters.assistedInstructions = parameters.assistedInstructions;
      if (parameters.targeting !== undefined) {
        const targetingTraceId = `${rule.target ?? rule.id}.targeting.maximum`;
        const targetingTrace = evaluateExpression(
          {
            kind: "max",
            args: [
              { kind: "literal", value: parameters.targeting.minimumMaximum },
              { kind: "ref", path: parameters.targeting.maximumFact },
            ],
          },
          targetingTraceId,
          state,
          index,
          granted,
          resourceAmounts,
        );
        const maximum = requireNumber(targetingTrace.result as JsonScalar, targetingTraceId);
        state.traces[targetingTraceId] = withRuleSource(targetingTrace, ir);
        state.values[targetingTraceId] = { value: maximum, traceId: targetingTraceId };
        actionParameters.targeting = {
          maximum,
          rangeFeet: parameters.targeting.rangeFeet,
          requiresSight: parameters.targeting.requiresSight,
          traceId: targetingTraceId,
        };
      }
      if (parameters.savingThrowReroll !== undefined)
        actionParameters.savingThrowReroll = parameters.savingThrowReroll;
      if (parameters.failedSaveReroll !== undefined)
        actionParameters.failedSaveReroll = parameters.failedSaveReroll;
      if (parameters.spends !== undefined) {
        actionParameters.spends = parameters.spends;
      }
      if (parameters.resourceId !== undefined) {
        actionParameters.resourceId = parameters.resourceId;
      }
      if (parameters.activatesEffectId !== undefined) {
        actionParameters.activatesEffectId = parameters.activatesEffectId;
      }
      if (parameters.spellId !== undefined) {
        actionParameters.spellId = parameters.spellId;
      }
      if (parameters.extraDamage !== undefined && rule.expression !== undefined) {
        const damageTraceId = `${rule.target ?? rule.id}.extraDamage.diceCount`;
        const damageTrace = evaluateExpression(
          rule.expression,
          damageTraceId,
          state,
          index,
          granted,
          resourceAmounts,
        );
        const diceCount = requireNumber(damageTrace.result as JsonScalar, damageTraceId);
        state.traces[damageTraceId] = withRuleSource(damageTrace, ir);
        state.facts[damageTraceId] = diceCount;
        state.values[damageTraceId] = { value: diceCount, traceId: damageTraceId };
        const extra = parameters.extraDamage;
        actionParameters.extraDamage = {
          diceCount,
          diceSize: extra.diceSize,
          type: extra.type,
          frequency: extra.frequency,
          maximumOptions: extra.maximumOptions,
          ...(extra.optionActionEconomy === undefined
            ? {}
            : { optionActionEconomy: extra.optionActionEconomy }),
          ...(extra.weaponEligibility === undefined
            ? {}
            : { weaponEligibility: extra.weaponEligibility }),
        };
      }
      if (parameters.requirements !== undefined) {
        actionParameters.requirements = parameters.requirements;
      }
      if (parameters.setsSpeed !== undefined) {
        actionParameters.setsSpeed = parameters.setsSpeed;
      }
      if (parameters.sneakAttackDiceCost !== undefined) {
        actionParameters.sneakAttackDiceCost = parameters.sneakAttackDiceCost;
      }
      if (parameters.savingThrow !== undefined) {
        const difficultyClass = requireNumber(
          state.facts[parameters.savingThrow.difficultyClassFact] ?? null,
          parameters.savingThrow.difficultyClassFact,
        );
        actionParameters.savingThrow = {
          ability: parameters.savingThrow.ability,
          difficultyClass,
        };
      }
      if (parameters.damageReductionFraction !== undefined) {
        actionParameters.damageReductionFraction = parameters.damageReductionFraction;
      }
      if (parameters.restoresResource !== undefined) {
        const baseAmount = requireNumber(
          state.facts[parameters.restoresResource.amountFact] ?? null,
          parameters.restoresResource.amountFact,
        );
        const scaledAmount = baseAmount * parameters.restoresResource.fraction;
        actionParameters.restoresResource = {
          resourceId: parameters.restoresResource.resourceId,
          amount:
            parameters.restoresResource.round === "up"
              ? Math.ceil(scaledAmount)
              : Math.floor(scaledAmount),
        };
      }
      if (parameters.restoresSpellSlots !== undefined) {
        const baseAmount = requireNumber(
          state.facts[parameters.restoresSpellSlots.amountFact] ?? null,
          parameters.restoresSpellSlots.amountFact,
        );
        const slotLevel = requireNumber(
          state.facts[parameters.restoresSpellSlots.slotLevelFact] ?? null,
          parameters.restoresSpellSlots.slotLevelFact,
        );
        const scaledAmount = baseAmount * parameters.restoresSpellSlots.fraction;
        actionParameters.restoresSpellSlots = {
          amount:
            parameters.restoresSpellSlots.round === "up"
              ? Math.ceil(scaledAmount)
              : Math.floor(scaledAmount),
          slotLevel,
        };
      }
      if (parameters.variableSpend !== undefined) {
        actionParameters.variableSpend = parameters.variableSpend;
      }
      if (parameters.healing !== undefined) {
        const healing = parameters.healing;
        if ("diceCount" in healing && healing.diceSize === undefined) {
          if (rule.expression === undefined) {
            throw new TypeError(`${rule.target ?? rule.id} has no healing die size.`);
          }
          const traceId = `${rule.target ?? rule.id}.healing.diceSize`;
          const trace = evaluateExpression(
            rule.expression,
            traceId,
            state,
            index,
            granted,
            resourceAmounts,
          );
          state.traces[traceId] = withRuleSource(trace, ir);
          actionParameters.healing = {
            diceCount: healing.diceCount,
            bonusFact: healing.bonusFact,
            ...(healing.minimum === undefined ? {} : { minimum: healing.minimum }),
            diceSize: requireNumber(trace.result as JsonScalar, traceId),
          };
        } else {
          actionParameters.healing =
            "perResourcePoint" in healing
              ? { perResourcePoint: healing.perResourcePoint }
              : {
                  diceCount: healing.diceCount,
                  bonusFact: healing.bonusFact,
                  ...(healing.minimum === undefined ? {} : { minimum: healing.minimum }),
                  ...(healing.diceSize === undefined ? {} : { diceSize: healing.diceSize }),
                };
        }
      }
      if (parameters.damageReroll !== undefined) {
        actionParameters.damageReroll = parameters.damageReroll;
      }
      if (parameters.grantsAction !== undefined) {
        actionParameters.grantsAction = parameters.grantsAction;
      }
      if (parameters.excludes !== undefined) {
        actionParameters.excludes = parameters.excludes;
      }
      if (parameters.checkBonus !== undefined) {
        let diceSize = parameters.checkBonus.diceSize;
        if (diceSize === undefined && rule.expression !== undefined) {
          const checkBonusTraceId = `${rule.target ?? rule.id}.checkBonus.diceSize`;
          const checkBonusTrace = evaluateExpression(
            rule.expression,
            checkBonusTraceId,
            state,
            index,
            granted,
            resourceAmounts,
          );
          state.traces[checkBonusTraceId] = withRuleSource(checkBonusTrace, ir);
          diceSize = requireNumber(checkBonusTrace.result as JsonScalar, checkBonusTraceId);
        }
        if (diceSize === undefined) {
          throw new TypeError(`${rule.target ?? rule.id} has no check-bonus die size.`);
        }
        actionParameters.checkBonus = {
          diceCount: parameters.checkBonus.diceCount,
          diceSize,
          mode: parameters.checkBonus.mode,
          appliesTo: parameters.checkBonus.appliesTo,
          ...(parameters.checkBonus.afterRoll === undefined ? {} : { afterRoll: true }),
        };
      }
      if (parameters.refundIfCheckStillFails !== undefined) {
        actionParameters.refundIfCheckStillFails = parameters.refundIfCheckStillFails;
      }
      if (parameters.movement !== undefined) {
        actionParameters.movement = { ...parameters.movement };
      }
      state.actions.push({
        id: rule.target ?? rule.id,
        available,
        reasons: available ? [] : ["Action prerequisites are not satisfied."],
        ...(parameters.actionEconomy === undefined
          ? {}
          : { actionEconomy: parameters.actionEconomy }),
        ...(Object.keys(actionParameters).length === 0 ? {} : { parameters: actionParameters }),
        traceId,
      });
    }
    if (rule.type === "grant-resistance" && rule.when !== undefined) {
      const traceId = `${rule.id}.active`;
      const trace = evaluatePredicate(rule.when, traceId, state, index, granted, resourceAmounts);
      state.traces[traceId] = withRuleSource(trace, ir);
      if (trace.result === true) {
        const parameters = resistanceParametersSchema.parse(rule.parameters);
        parameters.damageTypes.forEach((damageType) => state.resistances.add(damageType));
      }
    }
    if (
      rule.type === "add-modifier" &&
      rule.target === "attack.damage.bonus" &&
      rule.expression !== undefined
    ) {
      const traceId = "rage.damageBonus";
      const trace = evaluateExpression(
        rule.expression,
        traceId,
        state,
        index,
        granted,
        resourceAmounts,
      );
      state.traces[traceId] = withRuleSource(trace, ir);
      state.values[traceId] = {
        value: requireNumber(trace.result as JsonScalar, traceId),
        traceId,
      };
    }
    if (rule.type === "add-validation" && rule.when !== undefined) {
      const traceId = `${rule.id}.validation-applicable`;
      const trace = evaluatePredicate(rule.when, traceId, state, index, granted, resourceAmounts);
      state.traces[traceId] = withRuleSource(trace, ir);
      if (trace.result !== true) {
        continue;
      }
      const parameters = validationParametersSchema.parse(rule.parameters);
      if (
        parameters.forbids.includes("concentration") &&
        character.state.concentrationSpellId !== undefined
      ) {
        addValidation(
          state,
          "RAGE_FORBIDS_CONCENTRATION",
          "A character cannot maintain Concentration while Rage is active.",
          ["state.concentrationSpellId", "state.activeEffectIds"],
          parameters.severity,
        );
      }
    }
  }
}

function evaluateMovementRules(
  rules: { ir: AuthoringIr; rule: DraftRule }[],
  granted: ReadonlySet<string>,
  index: PackageIndex,
  state: EngineState,
): void {
  for (const { ir, rule } of rules) {
    if (
      rule.type !== "add-candidate-calculation" ||
      rule.target?.startsWith("speed.") !== true ||
      rule.expression === undefined
    ) {
      continue;
    }
    if (
      rule.when !== undefined &&
      evaluatePredicate(rule.when, `${rule.target}.applicable`, state, index, granted).result !==
        true
    ) {
      continue;
    }
    const trace = evaluateExpression(rule.expression, rule.target, state, index, granted);
    const value = requireNumber(trace.result as JsonScalar, rule.target);
    state.traces[rule.target] = withRuleSource(trace, ir);
    state.facts[rule.target] = value;
    state.values[rule.target] = { value, traceId: rule.target };
  }
}

function validateActiveState(character: CharacterDocument, state: EngineState): void {
  if (
    state.facts["state.rage.active"] === true &&
    state.facts["equipment.wearingHeavyArmor"] === true
  ) {
    addValidation(state, "RAGE_WITH_HEAVY_ARMOR", "Rage ends early when Heavy armor is donned.", [
      "state.activeEffectIds",
      "loadout.equippedItemIds",
    ]);
  }
  if (character.build.levels.length === 0) {
    addValidation(state, "CHARACTER_HAS_NO_LEVELS", "The character has no class levels.", [
      "build.levels",
    ]);
  }
  const levels = new Map<string, number>();
  for (const level of character.build.levels) {
    levels.set(level.classId, (levels.get(level.classId) ?? 0) + 1);
  }
  for (const [classId, expended] of Object.entries(character.state.expendedHitDice)) {
    const maximum = levels.get(classId) ?? 0;
    if (expended > maximum) {
      addValidation(
        state,
        "HIT_DICE_EXPENDED_ABOVE_MAXIMUM",
        `Expended ${classId} Hit Dice exceed the character's ${String(maximum)} levels in that class.`,
        [`state.expendedHitDice.${classId}`],
      );
    }
  }
}

function evaluateD20Minimums(
  granted: ReadonlySet<string>,
  index: PackageIndex,
  state: EngineState,
): void {
  for (const sourceId of granted) {
    const entity = index.entities.get(sourceId);
    const body = featureAutomationBodySchema.safeParse(entity?.body);
    if (entity === undefined || !body.success) continue;
    for (const minimum of body.data.d20Minimums) {
      for (const test of Object.values(state.d20Tests)) {
        const matchesKind = minimum.testKinds.some((kind) => test.id.startsWith(`${kind}.`));
        if (!matchesKind || !["proficient", "expertise"].includes(test.proficiency.level)) continue;
        if (test.dieMinimum !== undefined && test.dieMinimum.value >= minimum.minimum) continue;
        const traceId = `${test.id}.dieMinimum`;
        test.dieMinimum = {
          value: minimum.minimum,
          sourceName: entity.name.en ?? sourceId,
          traceId,
        };
        state.traces[traceId] = {
          id: traceId,
          result: minimum.minimum,
          nodes: [
            {
              id: `${traceId}.grant`,
              operation: "grant-proficient-check-d20-minimum",
              inputs: [test.id, test.proficiency.level, minimum.minimum],
              output: minimum.minimum,
            },
          ],
          sourceReferences: entitySourceReferences(entity),
        };
        state.traces[test.traceId]?.nodes.push({
          id: `${test.traceId}.minimum`,
          operation: "grant-proficient-check-d20-minimum",
          inputs: [test.proficiency.level],
          output: minimum.minimum,
        });
        state.traces[test.traceId]?.sourceReferences.push(...entitySourceReferences(entity));
      }
    }
  }
}

export function evaluateCharacter(input: EvaluateCharacterInput): CharacterEvaluation {
  const character = characterDocumentSchema.parse(input.character);
  const index = buildPackageIndex(input.packages);
  const state: EngineState = {
    facts: {},
    values: {},
    traces: {},
    validations: [],
    resources: [],
    actions: [],
    resistances: new Set<string>(),
    proficiencies: {
      savingThrows: {},
      skills: {},
    },
    d20Tests: {},
    inventory: [],
    attacks: [],
    spells: [],
  };
  validatePackagePins(character, index, state);
  const origins = resolveOrigins(character, index, state);
  validateProgressionSelections(character, index, state);
  state.validations.push(...validateFeatureOptionChoices(character, input.packages));
  const classLevels = materializeFacts(character, state);
  const declaredStatuses = resolveActiveStatuses(character, index, state);
  const magicEquipment = resolveMagicEquipment(character, index, state);
  const statuses = [...declaredStatuses, ...magicEquipment.statuses];
  const granted = grantedFeatureIds(classLevels, index);
  grantSubclassFeatures(character, classLevels, index, granted);
  if (character.build.speciesId !== undefined) {
    granted.add(character.build.speciesId);
  }
  if (character.build.backgroundId !== undefined) {
    granted.add(character.build.backgroundId);
  }
  character.build.featIds.forEach((featId) => granted.add(featId));
  character.build.levels
    .flatMap((level) => level.selectedFeatureChoices)
    .flatMap((choice) => choice.optionIds)
    .filter(
      (optionId) =>
        index.entities.get(optionId)?.kind !== "feat" || character.build.featIds.includes(optionId),
    )
    .forEach((optionId) => granted.add(optionId));
  const conditions = resolveActiveConditions(character, index, state, statuses, granted);
  const rules = applicableRules(index, granted);
  evaluateAbilities(state);
  evaluateProficiency(state);
  evaluateFeatureSaveDifficultyClass(character, index, state);
  const equipment = resolveEquipment(character, index, state, magicEquipment.summaries);
  for (const { entity, body } of statuses) {
    body.damageResistances.forEach((type) => state.resistances.add(type));
    const damageType = character.state.activeEffectSelections[entity.id];
    if (damageType !== undefined && body.damageResistanceChoices.includes(damageType))
      state.resistances.add(damageType);
  }
  evaluateWalkingSpeed(character, index, state);
  evaluateMovementRules(rules, granted, index, state);
  evaluateStatusMovement(statuses, state);
  evaluateStatusActions(character, statuses, state);
  const d20BonusDice = statusBonusDice(character, statuses);
  const savingThrowAuras = evaluateSavingThrowAuras(character, statuses, granted, index, state);
  evaluateD20Tests(
    character,
    origins,
    index,
    state,
    input.context,
    [
      ...equipment.rollEffects,
      ...speciesRollEffects(origins, input.context),
      ...ruleRollEffects(rules, state, index, granted),
      ...conditionRollEffects(conditions),
      ...statusRollEffects(character, statuses),
    ],
    [
      ...ruleD20TestModifiers(rules, state, index, granted),
      ...conditionD20Modifiers(character, conditions),
      ...statusD20Modifiers(statuses),
      ...savingThrowAuras.modifiers,
    ],
    d20BonusDice.tests,
  );
  evaluateHitPoints(character, rules, granted, index, state, statuses);
  evaluateSpellcasting(character, classLevels, granted, index, state);
  evaluateElementalAffinity(character, classLevels, index, state);
  evaluateMagicInitiate(character, index, state);
  evaluateRitualCaster(character, index, state);
  evaluateSpeciesTraits(character, origins, index, state);
  const resourceAmounts = evaluateResources(character, rules, granted, index, state);
  const spellSlotRecoveries = evaluateSpellRecoveryFeatures(granted, index, state);
  evaluateArmorClass(rules, granted, index, state, equipment, statuses);
  evaluateConditionalRules(character, rules, granted, resourceAmounts, index, state);
  const attackRules = evaluateAttackRules(rules, granted, index, state);
  evaluateAttacks(character, equipment, attackRules, index, state);
  evaluateGrantedAttackEnhancements(granted, index, state);
  evaluateConditionMechanics(character, conditions, statuses, state);
  const grantedAttackRollOptions = [...granted].flatMap((sourceId) => {
    const entity = index.entities.get(sourceId);
    if (
      entity === undefined ||
      entity.body === null ||
      typeof entity.body !== "object" ||
      Array.isArray(entity.body) ||
      !("attackRollOptions" in entity.body)
    )
      return [];
    const parsed = featureAutomationBodySchema.safeParse(entity.body);
    return parsed.success ? [{ entity, options: parsed.data.attackRollOptions }] : [];
  });
  const commonAttackEffects = [...conditions, ...statuses].flatMap(({ entity, body }) =>
    body.d20RollEffects
      .filter((effect) => effect.scope === "attack-rolls")
      .map((effect) => ({ kind: effect.kind, source: entity.id })),
  );
  const grappleBenefits = [...granted].flatMap((sourceId) => {
    const entity = index.entities.get(sourceId);
    if (
      !entity?.body ||
      typeof entity.body !== "object" ||
      Array.isArray(entity.body) ||
      !("grappleBenefits" in entity.body)
    )
      return [];
    const parsed = grappleBenefitsSchema.safeParse(entity.body.grappleBenefits);
    if (!parsed.success) return [];
    const traceId = `${sourceId}.grapple-benefits`;
    state.traces[traceId] = {
      id: traceId,
      result: true,
      nodes: [
        {
          id: `${traceId}.grant`,
          operation: "grant-declared-target-grapple-benefits",
          inputs: [sourceId],
          output: true,
          label:
            "Targets, timing, size, hand availability and target conditions require explicit declarations.",
        },
      ],
      sourceReferences: entitySourceReferences(entity),
    };
    return [
      {
        sourceId,
        sourceName: entity.name.en ?? sourceId,
        traceId,
        ...(parsed.data.damageAndGrapple === undefined
          ? {}
          : { damageAndGrapple: parsed.data.damageAndGrapple }),
        ...(parsed.data.targetAdvantage === undefined
          ? {}
          : { targetAdvantage: parsed.data.targetAdvantage }),
        ...(parsed.data.movement === undefined ? {} : { movement: parsed.data.movement }),
      },
    ];
  });
  for (const attack of state.attacks) {
    const effects = [...commonAttackEffects];
    effects.push(
      ...(input.context?.d20RollEffects ?? [])
        .filter((effect) => effect.testId === "attack-rolls" || effect.testId === attack.id)
        .map(({ kind, source }) => ({ kind, source })),
    );
    attack.advantageSources = effects
      .filter(({ kind }) => kind === "advantage")
      .map(({ source }) => source);
    attack.disadvantageSources = effects
      .filter(({ kind }) => kind === "disadvantage")
      .map(({ source }) => source);
    attack.rollOptions = grantedAttackRollOptions.flatMap(({ entity, options }) => {
      const sourceId = entity.id;
      return options
        .filter((option) => option.ability === attack.ability)
        .map((option, optionIndex) => {
          const traceId = `${attack.id}.${sourceId}.rollOption.${String(optionIndex)}`;
          const speed = state.values["speed.walking"]?.value;
          const effects = option.effects.map(({ movement, ...effect }) => ({
            ...effect,
            ...(movement === undefined
              ? {}
              : {
                  movement: {
                    ...movement,
                    maximumFeet: Math.floor(
                      (typeof speed === "number" ? speed : 0) * movement.speedFraction,
                    ),
                  },
                }),
          }));
          state.traces[traceId] = {
            id: traceId,
            result: option.kind,
            nodes: [
              {
                id: `${traceId}.grant`,
                operation: "grant-conditional-attack-roll-option",
                inputs: [
                  attack.ability,
                  option.kind,
                  option.requiredOptionSourceId ?? null,
                  option.requiresFirstAttackDeclaration,
                  option.onceOnYourTurn,
                  option.damage?.diceCount ?? null,
                  option.damage?.diceSize ?? null,
                  ...option.effects.map(({ id }) => id),
                  typeof speed === "number" ? speed : null,
                ],
                output: option.kind,
              },
              ...effects.flatMap((effect) =>
                effect.movement === undefined
                  ? []
                  : [
                      {
                        id: `${traceId}.${effect.id}.movement`,
                        operation: "fraction-of-final-speed-rounded-down",
                        inputs: [
                          typeof speed === "number" ? speed : 0,
                          effect.movement.speedFraction,
                        ],
                        output: effect.movement.maximumFeet,
                      },
                    ],
              ),
            ],
            sourceReferences: [
              ...entitySourceReferences(entity),
              ...(state.traces["speed.walking"]?.sourceReferences ?? []),
            ],
          };
          return { ...option, effects, sourceId, sourceName: entity.name.en ?? sourceId, traceId };
        });
    });
  }
  evaluateStatusSpellcastingEnhancements(statuses, conditions, granted, index, state);
  evaluateConditionAttackModifiers(character, conditions, state);
  if (grappleBenefits.some(({ targetAdvantage }) => targetAdvantage !== undefined)) {
    const spellAttackSources = (sourceId: string) => {
      const effects = [
        ...commonAttackEffects,
        ...(input.context?.d20RollEffects ?? [])
          .filter(({ testId }) => testId === "attack-rolls")
          .map(({ kind, source }) => ({ kind, source })),
      ];
      const classEnhancements = statuses
        .filter(
          ({ body }) =>
            body.spellcastingEnhancement?.castingClassId === sourceId &&
            body.sourceFeatureId !== undefined &&
            granted.has(body.sourceFeatureId) &&
            body.spellcastingEnhancement.attackRollAdvantage,
        )
        .map(({ entity }) => entity.id);
      return {
        advantageSources: [
          ...effects.filter(({ kind }) => kind === "advantage").map(({ source }) => source),
          ...classEnhancements,
        ],
        disadvantageSources: effects
          .filter(({ kind }) => kind === "disadvantage")
          .map(({ source }) => source),
      };
    };
    if (state.spellcasting)
      Object.assign(state.spellcasting, spellAttackSources(state.spellcasting.classId));
    for (const spell of state.spells)
      if (spell.castingOptions)
        spell.castingOptions = spell.castingOptions.map((option) => ({
          ...option,
          ...spellAttackSources(option.sourceId),
        }));
  }
  const attackDamageRiders = evaluateBattleBlessings(character, input.packages, index, state);
  evaluateD20Minimums(granted, index, state);
  evaluateGrantedActionEnhancements(granted, index, state);
  evaluateActionMovement(state);
  const movementCapabilities = evaluateMovementCapabilities(granted, index, state);
  validateConcentration(character, index, state);
  validateActiveState(character, state);
  const savingThrowDamageEffects = [...granted].flatMap((sourceId) => {
    const entity = index.entities.get(sourceId);
    const body = featureAutomationBodySchema.safeParse(entity?.body);
    if (entity === undefined || !body.success) return [];
    return body.data.savingThrowDamageEffects.map((effect, effectIndex) => {
      const reasons = effect.inactiveConditionIds
        .filter((id) => conditions.some((condition) => condition.entity.id === id))
        .map(
          (id) =>
            `${entity.name.en ?? entity.id} is inactive while ${index.entities.get(id)?.name.en ?? id}.`,
        );
      const traceId = `${sourceId}.saveDamage.${String(effectIndex)}`;
      state.traces[traceId] = {
        id: traceId,
        result: reasons.length === 0,
        nodes: [
          {
            id: `${traceId}.active`,
            operation: "saving-throw-damage-feature-eligibility",
            inputs: [effect.inactiveConditionIds],
            output: reasons.length === 0,
          },
        ],
        sourceReferences: entitySourceReferences(entity),
      };
      return {
        sourceId,
        sourceName: entity.name.en ?? sourceId,
        ability: effect.ability,
        requiresHalfDamageOnSuccess: effect.requiresHalfDamageOnSuccess,
        successFraction: effect.successFraction,
        failureFraction: effect.failureFraction,
        active: reasons.length === 0,
        reasons,
        traceId,
      };
    });
  });
  const coverageWarnings = index.authoringIr
    .filter((ir) => granted.has(ir.id) && ir.review.semantics !== "approved")
    .map((ir) => ({
      entityId: ir.id,
      status: ir.review.semantics,
      message: `${ir.text.title} mechanics are proposed and require semantic review.`,
    }));
  return {
    facts: state.facts,
    ...(grappleBenefits.length === 0 ? {} : { grappleBenefits }),
    movementCapabilities,
    attackDamageRiders,
    savingThrowDamageEffects,
    savingThrowAuras: savingThrowAuras.auras,
    spellSlotRecoveries,
    values: state.values,
    proficiencies: state.proficiencies,
    d20Tests: state.d20Tests,
    attackRollBonusDice: d20BonusDice.attacks,
    inventory: state.inventory,
    attacks: state.attacks,
    ...(state.spellcasting === undefined ? {} : { spellcasting: state.spellcasting }),
    spells: state.spells,
    spellProtections: [...granted].flatMap((sourceId) => {
      const entity = index.entities.get(sourceId);
      const body = featureAutomationBodySchema.safeParse(entity?.body);
      return entity !== undefined && body.success && body.data.spellProtection !== undefined
        ? [
            {
              ...body.data.spellProtection,
              sourceId,
              sourceName: entity.name.en ?? sourceId,
              sources: entitySourceReferences(entity),
            },
          ]
        : [];
    }),
    spellHealingEffects: [...granted].flatMap((sourceId) => {
      const entity = index.entities.get(sourceId);
      const body = featureAutomationBodySchema.safeParse(entity?.body);
      return entity !== undefined && body.success
        ? body.data.spellHealingEffects.map((effect) => ({
            ...effect,
            sourceId,
            sourceName: entity.name.en ?? sourceId,
            sources: entitySourceReferences(entity),
          }))
        : [];
    }),
    actions: state.actions,
    resources: state.resources,
    resistances: [...state.resistances].sort(),
    validations: state.validations,
    traces: state.traces,
    coverageWarnings,
  };
}
