import type { CharacterEvaluation } from "../../../../packages/rules-core/src/test/dnd/api.js";
/**
 * Typed access to the D&D creation and level-up forms for tests. The rules live in the package
 * data; nothing here decides anything.
 */
import type { CharacterDocument } from "../../../../packages/rules-core/src/test/dnd/character.js";
import type {
  ClassBuilderMetadata,
  ClassFeatureChoice,
  featAcquisitionMetadataSchema,
  StartingEquipmentChoice,
} from "@dnd/content-schema";
import type { LoadedRulesPackage } from "@dnd/rules-api";
import type { z } from "zod";
import { completeForm, packageForms, previewForm, type FormPreview } from "../lib/package-forms";
import { characterDocumentSchema } from "../../../../packages/rules-core/src/test/dnd/character.js";
import type { FormField } from "../lib/creation-form";
import { guidedFormModel } from "../lib/guided-form-model";
import { abilities, type Ability } from "./abilities";

export const fighterId = "srd521.class.fighter";
export const wizardId = "srd521.class.wizard";
export const barbarianId = "srd521.class.barbarian";
export const bardId = "srd521.class.bard";
export const clericId = "srd521.class.cleric";
export const druidId = "srd521.class.druid";
export const monkId = "srd521.class.monk";
export const paladinId = "srd521.class.paladin";
export const rangerId = "srd521.class.ranger";
export const rogueId = "srd521.class.rogue";
export const sorcererId = "srd521.class.sorcerer";
export const warlockId = "srd521.class.warlock";

export const builderClassIds = [
  barbarianId,
  bardId,
  clericId,
  druidId,
  fighterId,
  monkId,
  paladinId,
  rangerId,
  rogueId,
  sorcererId,
  warlockId,
  wizardId,
] as const;
export type BuilderClassId = (typeof builderClassIds)[number];

export type SpeciesSize = NonNullable<CharacterDocument["build"]["speciesSize"]>;
export type AdvancementFeatMetadata = z.infer<typeof featAcquisitionMetadataSchema>;
export type AdvancementFeatSelection = NonNullable<
  CharacterDocument["build"]["levels"][number]["featSelections"]
>[number];

export interface CharacterBuilderDraft {
  classId: BuilderClassId;
  /** Recorded Hit Point rolls by class level. The other levels use the fixed value. */
  hitPointRolls?: Record<string, number>;
  /** Chosen languages by the rule or feature that grants them. */
  languageSelections: Record<string, string[]>;
  /** Spells chosen for a class option, such as Pact of the Tome. */
  spellGrantChoices: Record<string, string[]>;
  speciesId: string;
  speciesSize: SpeciesSize;
  backgroundId: string;
  backgroundAbilityScoreIncreases: Partial<Record<Ability, number>>;
  originFeatId: string;
  name: string;
  level: number;
  abilityScoreMethod: "standard-array" | "point-cost" | "random";
  abilityScores: Record<Ability, number>;
  advancementFeats: AdvancementFeatSelection[];
  classSkillIds: string[];
  speciesSkillIds: string[];
  speciesChoiceSelections: Readonly<Record<string, string[]>>;
  originFeatSkillIds: string[];
  toolProficiencySelections: Readonly<Record<string, string[]>>;
  magicInitiateChoices: Readonly<Record<string, MagicInitiateSelection>>;
  ritualCasterChoices: Readonly<Record<string, RitualCasterSelection>>;
  expertiseSkillIds: string[];
  featureChoiceSelections: Readonly<Record<string, string[]>>;
  startingEquipmentOptionId: string;
  weaponMasteryIds: string[];
  learnedSpellIds: string[];
  preparedSpellIds: string[];
}

export interface MagicInitiateSelection {
  ability: Ability;
  cantripIds: string[];
  levelOneSpellId: string;
}

export interface RitualCasterSelection {
  listClassId: string;
  spellIds: string[];
  researchSpellIds: string[];
}

export interface BuilderChoiceOption {
  id: string;
  label: string;
  description?: string;
  disabledReason?: string;
  abilityIncreases?: Partial<Record<Ability, number>>;
}

export interface SpeciesBuilderCatalog {
  id: string;
  name: string;
  description: string;
  walkingSpeed: number;
  sizeOptions: SpeciesSize[];
  recommendedOriginFeatId?: string;
  skillMinimum: number;
  skillMaximum: number;
  skillIds: string[];
  originFeatMinimum: number;
  originFeatMaximum: number;
  traitNames: string[];
  choices: SpeciesChoiceCatalog[];
}

export interface SpeciesChoiceCatalog {
  id: string;
  prompt: string;
  minimum: number;
  maximum: number;
  options: BuilderChoiceOption[];
  requiredWhen?: { choiceId: string; optionId: string };
  changeOn: string[];
}

export interface BackgroundBuilderCatalog {
  id: string;
  name: string;
  description: string;
  abilityIds: Ability[];
  abilityIncreaseOptions: BuilderChoiceOption[];
  skillIds: string[];
  featId: string;
}

export interface FeatBuilderCatalog {
  id: string;
  name: string;
  description: string;
  category: string;
  repeatable: boolean;
  advancement?: AdvancementFeatMetadata;
  skillMinimum: number;
  skillMaximum: number;
  magicInitiate?: MagicInitiateCatalog;
  allowsTools: boolean;
  ritualCaster?: RitualCasterCatalog;
  editionReference?: EditionReferenceCatalog;
}

export interface MagicInitiateCatalog {
  spellListClassId: string;
  abilityIds: Ability[];
  cantripMinimum: number;
  cantripMaximum: number;
  levelOneSpellMinimum: number;
  levelOneSpellMaximum: number;
  cantrips: SpellOption[];
  levelOneSpells: SpellOption[];
  replacementMaximum: number;
}

export interface SpellOption {
  id: string;
  name: string;
  level: number;
  school: string;
}

export interface RitualCasterCatalog {
  edition: "2014" | "2024";
  maximumSpellLevel: number;
  initialSpellCount: number;
  maximumInitialSpellLevel: number;
  researchLevelCap: "half-character-level-rounded-up" | undefined;
  classListOptions: { id: string; name: string }[];
  allRitualSpells: SpellOption[];
  spellsByClass: Record<string, SpellOption[]>;
}

export interface EditionReferenceCatalog {
  edition: string;
  book: string;
  referenceUrl: string;
}

export interface ClassBuilderCatalog {
  id: BuilderClassId;
  name: string;
  subclassId?: string;
  subclassName?: string;
  subclassLevel?: number;
  skillIds: string[];
  skillMinimum: number;
  skillMaximum: number;
  skillCountByLevel: Readonly<Record<number, number>>;
  abilityScoreImprovementLevels: number[];
  description: string;
  builder: ClassBuilderMetadata;
  featureChoices: ClassFeatureChoiceCatalog[];
  weaponMasteryIds: string[];
  weaponMasteryCountByLevel: Readonly<Record<number, number>>;
  startingEquipment: StartingEquipmentChoice;
  spellcasting?: ClassSpellcastingCatalog;
}

export interface ClassFeatureChoiceOptionCatalog {
  id: string;
  name: string;
  description: string;
  additionalCantrips: number;
  alwaysPreparedSpellsByLevel: Readonly<Record<string, string[]>>;
  minimumClassLevel: number;
  prerequisiteOptionIds: string[];
  repeatable: boolean;
  grantedFeatId?: string;
}

export interface ClassFeatureChoiceCatalog extends Omit<ClassFeatureChoice, "options"> {
  options: ClassFeatureChoiceOptionCatalog[];
  changeOn?: ("level-up" | "short-rest" | "long-rest")[] | undefined;
}

export interface SpellSelectionCounts {
  cantrips: number;
  learnedLeveledSpells: number;
  preparedSpells: number;
  maximumSpellLevel: number;
  alwaysPreparedSpellIds: string[];
  eligiblePreparedSpellIds: string[];
  maximumExpandedSelections: number;
}

export interface ClassSpellcastingCatalog {
  ability: Ability;
  preparation: "spellbook" | "full-list";
  preparationChange?: {
    event: "level-up";
    replacementMaximum: number;
  };
  cantripChange?: {
    event: "level-up";
    replacementMaximum: number;
  };
  spells: SpellOption[];
  baseSpellIds: string[];
  countsByLevel: Readonly<Record<number, SpellSelectionCounts>>;
}

export interface BuilderCatalog {
  rulesPackage: LoadedRulesPackage;
  tools: Record<string, { id: string; name: string; category: string }>;
  classes: Record<BuilderClassId, ClassBuilderCatalog>;
  species: Record<string, SpeciesBuilderCatalog>;
  backgrounds: Record<string, BackgroundBuilderCatalog>;
  feats: Record<string, FeatBuilderCatalog>;
  weaponIds: string[];
}

type Draft = CharacterBuilderDraft;
interface SaveOptions {
  id: string;
  now: Date;
}

function read(
  catalog: BuilderCatalog,
  name: string,
  values: { draft?: Draft; character?: CharacterDocument } = {},
  args?: readonly unknown[],
): unknown {
  const { draft, character } = values;
  return packageForms(catalog.rulesPackage).read(
    name,
    { draft: { ...draft }, options: { character } },
    args,
  );
}

function act(
  catalog: BuilderCatalog,
  draft: Draft,
  action: string,
  value: unknown,
  ...args: unknown[]
): Draft {
  const form = packageForms(catalog.rulesPackage).form("create");
  return form.act({ ...draft }, action, {
    value,
    clicked: value,
    args,
  }) as unknown as Draft;
}

export function characterBuilderCatalog(rulesPackage: LoadedRulesPackage): BuilderCatalog {
  const forms = packageForms(rulesPackage);
  const all = (ids: string, info: string) =>
    Object.fromEntries(
      (forms.read(ids) as string[]).map((id) => [id, structuredClone(forms.read(info, {}, [id]))]),
    );
  return {
    rulesPackage,
    tools: all("toolIds", "toolInfo"),
    classes: all("classIds", "classInfo"),
    species: all("speciesIds", "speciesInfo"),
    backgrounds: all("backgroundIds", "backgroundInfo"),
    feats: all("featIds", "featInfo"),
    weaponIds: forms.read("weaponIds"),
  } as BuilderCatalog;
}

export function defaultBuilderDraft(
  classId: BuilderClassId,
  catalog: BuilderCatalog,
  level = 1,
  name = "",
): Draft {
  const form = packageForms(catalog.rulesPackage).form("create");
  return structuredClone(form.start({ classId, level, name })) as unknown as Draft;
}

export const updateBuilderLevel = (draft: Draft, catalog: BuilderCatalog, level: number) =>
  structuredClone(act(catalog, draft, "setLevel", level));
export const updateBuilderSpecies = (draft: Draft, catalog: BuilderCatalog, id: string) =>
  act(catalog, draft, "chooseSpecies", id);
export const updateBuilderBackground = (draft: Draft, catalog: BuilderCatalog, id: string) =>
  act(catalog, draft, "chooseBackground", id);
export const updateBuilderSpeciesChoice = (
  draft: Draft,
  catalog: BuilderCatalog,
  choiceId: string,
  optionIds: string[],
) => act(catalog, draft, "chooseSpeciesOption", optionIds, choiceId);
export const updateBuilderFeatureChoice = (
  draft: Draft,
  catalog: BuilderCatalog,
  choiceId: string,
  optionId: string,
) => act(catalog, draft, "chooseFeature", optionId, choiceId);
export const updateAdvancementFeatSelection = (
  draft: Draft,
  catalog: BuilderCatalog,
  index: number,
  selection: AdvancementFeatSelection,
) => act(catalog, draft, "setFeat", undefined, index, selection);
export function updateRitualCasterSelection(
  draft: Draft,
  catalog: BuilderCatalog,
  featId: string,
  change: Partial<RitualCasterSelection>,
): Draft {
  return Object.entries(change).reduce(
    (current, [key, value]) => act(catalog, current, "setRitualChoice", value, featId, key),
    draft,
  );
}
export const reconcileRitualCasterChoices = (draft: Draft, catalog: BuilderCatalog) =>
  act(catalog, draft, "fillRitualChoices", undefined);

export const validateBuilderDraft = (draft: Draft, catalog: BuilderCatalog) =>
  packageForms(catalog.rulesPackage)
    .form("create")
    .issues({ ...draft });

/** One field of the creation form, wherever it is nested. */
export function formField(draft: Draft, catalog: BuilderCatalog, id: string) {
  const form = packageForms(catalog.rulesPackage).form("create");
  const model = guidedFormModel(form.form({ ...draft }, {}, undefined, []), () => undefined);
  const all = (fields: readonly FormField[]): FormField[] =>
    fields.flatMap((field) => [field, ...(field.type === "group" ? all(field.fields) : [])]);
  return all(model.steps.flatMap(({ fields }) => fields)).find((field) => field.id === id);
}
/** The options that a field offers, or those of the first choice inside a group. */
export function offeredOptions(draft: Draft, catalog: BuilderCatalog, id: string) {
  const field = formField(draft, catalog, id);
  const choice = field?.type === "group" ? field.fields.find((child) => "options" in child) : field;
  return choice && "options" in choice ? choice.options : [];
}

const saving = ({ id, now }: SaveOptions) => ({ id, now: now.toISOString() });
/** A preview whose character, if any, is a D&D document. */
const dndPreview = ({ character, evaluation, ...preview }: FormPreview) => ({
  ...(evaluation && { evaluation: evaluation as CharacterEvaluation }),
  ...preview,
  ...(character && { character: characterDocumentSchema.parse(character) }),
});
export const previewBuilderCharacter = (
  draft: Draft,
  rulesPackage: LoadedRulesPackage,
  options: SaveOptions,
) => dndPreview(previewForm(rulesPackage, "create", { ...draft }, saving(options)));
export const buildCharacter = (
  draft: Draft,
  rulesPackage: LoadedRulesPackage,
  options: SaveOptions,
) =>
  characterDocumentSchema.parse(
    completeForm(rulesPackage, "create", { ...draft }, saving(options)),
  );

interface Advancement {
  eligible: boolean;
  currentLevel: number;
  targetLevel?: number;
  reason?: string;
  /** Every class that can gain the next level. */
  classIds: string[];
}
export const advancement = (character: CharacterDocument, catalog: BuilderCatalog) =>
  read(catalog, "advancement", { character }) as Advancement;

/** Whether a character can gain a level in their starting class. */
export function levelUpEligibility(
  character: CharacterDocument,
  catalog: BuilderCatalog,
): Omit<Advancement, "classIds"> {
  const { classIds, currentLevel } = advancement(character, catalog);
  const classId = character.build.levels[0]?.classId ?? "";
  const eligible = classIds.includes(classId);
  return {
    eligible,
    currentLevel,
    ...(eligible
      ? { targetLevel: currentLevel + 1 }
      : { reason: read(catalog, "levelReason", { character }, [classId]) as string }),
  };
}
export function createLevelUpDraft(
  character: CharacterDocument,
  catalog: BuilderCatalog,
  classId?: string,
): Draft {
  const form = packageForms(catalog.rulesPackage).form("advance");
  return structuredClone(form.start({ character, classId })) as unknown as Draft;
}
export const previewLevelUp = (
  character: CharacterDocument,
  draft: Draft,
  rulesPackage: LoadedRulesPackage,
  options: SaveOptions,
) =>
  dndPreview(previewForm(rulesPackage, "advance", { ...draft }, { ...saving(options), character }));
export const levelUpCharacter = (
  character: CharacterDocument,
  draft: Draft,
  rulesPackage: LoadedRulesPackage,
  options: SaveOptions,
) =>
  characterDocumentSchema.parse(
    completeForm(rulesPackage, "advance", { ...draft }, { ...saving(options), character }),
  );

export const proficiencyBonusAtLevel = (level: number, catalog: BuilderCatalog) =>
  read(catalog, "proficiencyBonus", {}, [level]) as number;
export const expertiseSkillCandidates = (draft: Draft, catalog: BuilderCatalog) =>
  read(catalog, "expertiseCandidates", { draft }) as string[];
export const expertiseCount = (draft: Draft, catalog: BuilderCatalog) =>
  read(catalog, "expertiseCount", { draft }) as number;
export const expertiseSelectionSources = (draft: Draft, catalog: BuilderCatalog) =>
  read(catalog, "expertiseSources", { draft }, [draft.level]) as string[];
export const spellSelectionCounts = (draft: Draft, catalog: BuilderCatalog) =>
  read(catalog, "spellCounts", { draft }) as SpellSelectionCounts | undefined;
export const featureSpellbookChoices = (draft: Draft, catalog: BuilderCatalog) =>
  read(catalog, "featureSpellbookIds", { draft }) as string[];
export const ritualCasterFeatIds = (draft: Draft, catalog: BuilderCatalog) =>
  read(catalog, "ritualFeatIds", { draft }) as string[];
export const ritualCasterSpellIds = (
  catalog: BuilderCatalog,
  featId: string,
  classId: string,
  level: number,
) => read(catalog, "ritualSpellIds", {}, [featId, classId, level]) as string[];
export const ritualCasterInitialIds = (draft: Draft, catalog: BuilderCatalog, featId: string) =>
  read(catalog, "ritualInitialIds", { draft }, [
    featId,
    draft.ritualCasterChoices[featId]?.listClassId ?? "",
  ]) as string[];
export const sourceToolCandidates = (draft: Draft, catalog: BuilderCatalog, sourceId: string) =>
  read(catalog, "sourceToolCandidates", { draft }, [sourceId]) as string[];
export const advancementToolCandidates = (draft: Draft, catalog: BuilderCatalog, index: number) =>
  read(catalog, "advancementToolCandidates", { draft }, [index]) as string[];

export interface FeatOption {
  value: string;
  label: string;
  selection: AdvancementFeatSelection;
}
export const advancementOptions = (draft: Draft, catalog: BuilderCatalog, index: number) =>
  read(catalog, "advancementOptions", { draft }, [index]) as FeatOption[];
export const featAllocationOptions = (featId: string, catalog: BuilderCatalog) =>
  read(catalog, "featAllocations", {}, [featId]) as FeatOption[];
export const savedAdvancementFeats = (
  character: CharacterDocument,
  levels: readonly number[],
  catalog: BuilderCatalog,
) => read(catalog, "savedFeats", { character }, [levels]) as AdvancementFeatSelection[];
export const featSelectionKey = (selection: AdvancementFeatSelection, catalog: BuilderCatalog) =>
  read(catalog, "featKey", {}, [selection]) as string;

export const abilityScoreImprovementId = "srd521.feat.general.ability-score-improvement";
export function asiFeatSelection([first, second]: [Ability, Ability]): AdvancementFeatSelection {
  return {
    featId: abilityScoreImprovementId,
    abilityScoreIncreases: first === second ? { [first]: 2 } : { [first]: 1, [second]: 1 },
  };
}
/** Independent of the package's own sum, so that tests can check one against the other. */
export function featIncreases(selections: readonly AdvancementFeatSelection[]) {
  const result: Partial<Record<Ability, number>> = {};
  for (const { abilityScoreIncreases } of selections)
    for (const ability of abilities) {
      const increase = abilityScoreIncreases[ability];
      if (increase !== undefined) result[ability] = (result[ability] ?? 0) + increase;
    }
  return result;
}

// Advancement can change prepared spells and mastery choices, but should preserve everything else.
export function retainedState(state: CharacterDocument["state"]) {
  return {
    ...state,
    loadout: { ...state.loadout, preparedSpells: undefined, selectedWeaponMasteryIds: undefined },
  };
}
