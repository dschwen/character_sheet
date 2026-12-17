import { z } from "zod";

const entityIdSchema = z
  .string()
  .min(1)
  .regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/, "Must be a stable, namespaced entity ID");

const spellsByClassSchema = z.record(entityIdSchema, z.array(entityIdSchema)).prefault({});

const choiceSelectionSchema = z
  .object({
    choiceId: z.string().min(1),
    optionIds: z.array(entityIdSchema),
  })
  .strict();

const proficiencyChoiceSchema = z
  .object({
    skillId: entityIdSchema,
    sourceId: entityIdSchema,
  })
  .strict();

const uniqueProficiencyChoices = (choices: z.infer<typeof proficiencyChoiceSchema>[]): boolean =>
  new Set(choices.map((choice) => `${choice.sourceId}:${choice.skillId}`)).size === choices.length;

const proficiencyChoicesSchema = z
  .object({
    skills: z
      .array(proficiencyChoiceSchema)
      .default([])
      .refine(uniqueProficiencyChoices, "Skill proficiency choices must be unique per source"),
    expertise: z
      .array(proficiencyChoiceSchema)
      .default([])
      .refine(uniqueProficiencyChoices, "Skill expertise choices must be unique per source"),
  })
  .strict()
  .prefault({});

const backgroundAbilityScoreIncreasesSchema = z
  .object({
    strength: z.number().int().min(1).max(2).optional(),
    dexterity: z.number().int().min(1).max(2).optional(),
    constitution: z.number().int().min(1).max(2).optional(),
    intelligence: z.number().int().min(1).max(2).optional(),
    wisdom: z.number().int().min(1).max(2).optional(),
    charisma: z.number().int().min(1).max(2).optional(),
  })
  .strict()
  .prefault({});

const featAbilityScoreIncreasesSchema = z
  .object({
    strength: z.number().int().min(1).max(30).optional(),
    dexterity: z.number().int().min(1).max(30).optional(),
    constitution: z.number().int().min(1).max(30).optional(),
    intelligence: z.number().int().min(1).max(30).optional(),
    wisdom: z.number().int().min(1).max(30).optional(),
    charisma: z.number().int().min(1).max(30).optional(),
  })
  .strict()
  .prefault({});

const characterLevelSchema = z
  .object({
    characterLevel: z.number().int().min(1).max(20),
    classId: entityIdSchema,
    hitPointChoice: z.enum(["rolled", "fixed", "manual"]),
    hitPointRoll: z.number().int().positive().optional(),
    selectedFeatureChoices: z.array(choiceSelectionSchema).default([]),
    featSelections: z
      .array(
        z
          .object({
            featId: entityIdSchema,
            abilityScoreIncreases: featAbilityScoreIncreasesSchema,
            skillIds: z.array(entityIdSchema).optional(),
            toolIds: z.array(entityIdSchema).optional(),
          })
          .strict(),
      )
      .default([]),
  })
  .strict()
  .superRefine((level, context) => {
    if (level.hitPointChoice === "rolled" && level.hitPointRoll === undefined) {
      context.addIssue({
        code: "custom",
        message: "A rolled hit-point choice requires hitPointRoll",
        path: ["hitPointRoll"],
      });
    }
  });

const rulesetReferenceSchema = z
  .object({
    system: z.literal("dnd5e"),
    edition: z.literal("2024"),
    packages: z
      .array(
        z
          .object({
            id: z.string().min(1),
            version: z.string().min(1),
            sha256: z.string().regex(/^[a-f0-9]{64}$/),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

const characterBuildSchema = z
  .object({
    levels: z.array(characterLevelSchema).max(20),
    abilityScores: z
      .object({
        strength: z.number().int().min(1).max(30),
        dexterity: z.number().int().min(1).max(30),
        constitution: z.number().int().min(1).max(30),
        intelligence: z.number().int().min(1).max(30),
        wisdom: z.number().int().min(1).max(30),
        charisma: z.number().int().min(1).max(30),
      })
      .strict(),
    speciesId: entityIdSchema.optional(),
    speciesSize: z.enum(["small", "medium", "large"]).optional(),
    backgroundId: entityIdSchema.optional(),
    backgroundAbilityScoreIncreases: backgroundAbilityScoreIncreasesSchema,
    /** One subclass for each class that has one. */
    subclassIds: z.array(entityIdSchema).default([]),
    featAbilityScoreIncreases: featAbilityScoreIncreasesSchema,
    featIds: z.array(entityIdSchema).default([]),
    /** Cantrips and spellbook entries by the class that learned them. */
    learnedSpells: spellsByClassSchema,
    choices: z.array(choiceSelectionSchema).default([]),
    proficiencyChoices: proficiencyChoicesSchema,
    toolProficiencyChoices: z
      .array(
        z
          .object({
            sourceId: entityIdSchema,
            toolIds: z.array(entityIdSchema),
          })
          .strict(),
      )
      .default([]),
    /** Languages chosen for the starting rule or a class feature. */
    languageChoices: z
      .array(
        z
          .object({
            sourceId: entityIdSchema,
            languageIds: z.array(entityIdSchema),
          })
          .strict(),
      )
      .default([]),
  })
  .strict()
  .superRefine((build, context) => {
    build.levels.forEach((level, index) => {
      if (level.characterLevel !== index + 1) {
        context.addIssue({
          code: "custom",
          message: "Character levels must be contiguous and ordered from 1",
          path: ["levels", index, "characterLevel"],
        });
      }
    });
  });

const characterCurrencySchema = z
  .object({
    cp: z.number().int().nonnegative().default(0),
    sp: z.number().int().nonnegative().default(0),
    ep: z.number().int().nonnegative().default(0),
    gp: z.number().int().nonnegative().default(0),
    pp: z.number().int().nonnegative().default(0),
  })
  .strict()
  .prefault({});

const characterLoadoutSchema = z
  .object({
    preparedSpells: spellsByClassSchema,
    currency: characterCurrencySchema,
    inventory: z
      .array(
        z
          .object({
            id: z.string().min(1),
            entityId: entityIdSchema,
            quantity: z.number().int().positive().default(1),
            charges: z.number().int().nonnegative().optional(),
            timedPowerState: z
              .object({
                active: z.boolean(),
                remainingRounds: z.number().int().nonnegative(),
              })
              .strict()
              .optional(),
          })
          .strict(),
      )
      .default([]),
    equippedItemIds: z.array(z.string().min(1)).default([]),
    attunedItemIds: z.array(z.string().min(1)).default([]),
    selectedWeaponMasteryIds: z.array(entityIdSchema).default([]),
    choices: z.array(choiceSelectionSchema).default([]),
  })
  .strict()
  .superRefine((loadout, context) => {
    const inventoryIds = loadout.inventory.map((item) => item.id);
    if (new Set(inventoryIds).size !== inventoryIds.length) {
      context.addIssue({
        code: "custom",
        message: "Inventory item IDs must be unique",
        path: ["inventory"],
      });
    }
    const equippedIds = new Set(loadout.equippedItemIds);
    if (equippedIds.size !== loadout.equippedItemIds.length) {
      context.addIssue({
        code: "custom",
        message: "Equipped item IDs must be unique",
        path: ["equippedItemIds"],
      });
    }
    for (const [index, itemId] of loadout.equippedItemIds.entries()) {
      if (!inventoryIds.includes(itemId)) {
        context.addIssue({
          code: "custom",
          message: "Equipped items must reference inventory item IDs",
          path: ["equippedItemIds", index],
        });
      }
    }
    if (
      new Set(loadout.selectedWeaponMasteryIds).size !== loadout.selectedWeaponMasteryIds.length
    ) {
      context.addIssue({
        code: "custom",
        message: "Selected Weapon Mastery IDs must be unique",
        path: ["selectedWeaponMasteryIds"],
      });
    }
  });

export const familiarConfigurationSchema = z
  .object({
    form: z.string().trim().min(1).max(80),
    creatureType: z.enum(["celestial", "fey", "fiend"]),
    maximumHitPoints: z.number().int().positive(),
  })
  .strict();

export type FamiliarConfiguration = z.infer<typeof familiarConfigurationSchema>;

const familiarStateSchema = familiarConfigurationSchema
  .extend({
    currentHitPoints: z.number().int().nonnegative(),
    presence: z.enum(["present", "dismissed", "vanished"]),
    endsOnLongRest: z.boolean().optional(),
  })
  .strict()
  .refine((familiar) => familiar.currentHitPoints <= familiar.maximumHitPoints);

const ongoingEffectSchema = z
  .object({
    spellId: entityIdSchema,
    slotLevel: z.number().int().min(1).max(9).optional(),
    counters: z.record(z.string().min(1), z.number().int().min(0)).prefault({}),
  })
  .strict();

const characterStateSchema = z
  .object({
    currentHitPoints: z.number().int(),
    temporaryHitPoints: z.number().int().min(0).default(0),
    expendedResources: z.record(entityIdSchema, z.number().int().min(0)).prefault({}),
    expendedHitDice: z.record(entityIdSchema, z.number().int().min(0)).prefault({}),
    /**
     * By spell level, with the slots of Pact Magic under `pact`. A feature that creates a slot lowers
     * the number, so it is negative while the character has more slots than the class table gives.
     */
    expendedSpellSlots: z.record(z.string(), z.number().int()).prefault({}),
    conditionIds: z.array(entityIdSchema).default([]),
    activeEffectIds: z.array(entityIdSchema).default([]),
    activeEffectSelections: z.record(entityIdSchema, z.string().min(1)).prefault({}),
    activeEffectParameters: z
      .record(entityIdSchema, z.record(z.string().min(1), z.string().min(1)))
      .prefault({}),
    concentrationSpellId: entityIdSchema.optional(),
    /** Lasting spells the character cast, with what each one counts, until they end. */
    ongoingEffects: z.array(ongoingEffectSchema).default([]),
    familiar: familiarStateSchema.optional(),
    heroicInspiration: z.boolean().default(false),
    deathSaveSuccesses: z.number().int().min(0).max(3).default(0),
    deathSaveFailures: z.number().int().min(0).max(3).default(0),
    stableAtZeroHitPoints: z.boolean().optional(),
    dead: z.boolean().optional(),
    exhaustion: z.number().int().min(0).max(6).default(0),
  })
  .strict();

const characterOverrideSchema = z
  .object({
    id: z.string().min(1),
    path: z.string().min(1),
    value: z.unknown(),
    reason: z.string().min(1),
  })
  .strict();

const characterMetadataSchema = z
  .object({
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    revision: z.number().int().min(0),
  })
  .strict();

export const characterDocumentSchema = z
  .object({
    schemaVersion: z.literal("0.1.0"),
    id: z.string().min(1),
    name: z.string().min(1),
    ruleset: rulesetReferenceSchema,
    build: characterBuildSchema,
    loadout: characterLoadoutSchema,
    state: characterStateSchema,
    settings: z.object({ spellComponentTracking: z.boolean() }).strict().optional(),
    overrides: z.array(characterOverrideSchema).default([]),
    // Older exported characters carried storage bookkeeping. Never pass it on to a save.
    metadata: characterMetadataSchema.optional(),
  })
  .strict()
  .transform((character): Omit<typeof character, "metadata"> => {
    delete character.metadata;
    return character;
  });

export type EntityId = z.infer<typeof entityIdSchema>;
export type CharacterLevel = z.infer<typeof characterLevelSchema>;
export type RulesetReference = z.infer<typeof rulesetReferenceSchema>;
export type CharacterBuild = z.infer<typeof characterBuildSchema>;
export type ProficiencyChoice = z.infer<typeof proficiencyChoiceSchema>;
export type ProficiencyChoices = z.infer<typeof proficiencyChoicesSchema>;
export type CharacterCurrency = z.infer<typeof characterCurrencySchema>;
export type CurrencyDenomination = keyof CharacterCurrency;
export type InventoryItem = CharacterLoadout["inventory"][number];
export type CharacterLoadout = z.infer<typeof characterLoadoutSchema>;
export type CharacterState = z.infer<typeof characterStateSchema>;
export type CharacterDocument = z.infer<typeof characterDocumentSchema>;
