// Static types for the D&D test fixtures. The parser uses the package's document data.
import type { z } from "zod";
import { characterDocumentShape } from "../../../../system-workflows/character-document.mjs";
import manifest from "../../../../content-srd-5.2.1/index.mjs";

export interface CharacterBuild {
  levels: {
    characterLevel: number;
    classId: string;
    hitPointChoice: "rolled" | "fixed" | "manual";
    hitPointRoll?: number;
    selectedFeatureChoices: { choiceId: string; optionIds: string[] }[];
    featSelections: {
      featId: string;
      abilityScoreIncreases: {
        strength?: number;
        dexterity?: number;
        constitution?: number;
        intelligence?: number;
        wisdom?: number;
        charisma?: number;
      };
      skillIds?: string[];
      toolIds?: string[];
    }[];
  }[];
  abilityScores: {
    strength: number;
    dexterity: number;
    constitution: number;
    intelligence: number;
    wisdom: number;
    charisma: number;
  };
  speciesId?: string;
  speciesSize?: "small" | "medium" | "large";
  backgroundId?: string;
  backgroundAbilityScoreIncreases: {
    strength?: number;
    dexterity?: number;
    constitution?: number;
    intelligence?: number;
    wisdom?: number;
    charisma?: number;
  };
  subclassIds: string[];
  featAbilityScoreIncreases: {
    strength?: number;
    dexterity?: number;
    constitution?: number;
    intelligence?: number;
    wisdom?: number;
    charisma?: number;
  };
  featIds: string[];
  learnedSpells: Record<string, string[]>;
  choices: { choiceId: string; optionIds: string[] }[];
  proficiencyChoices: {
    skills: { skillId: string; sourceId: string }[];
    expertise: { skillId: string; sourceId: string }[];
  };
  toolProficiencyChoices: { sourceId: string; toolIds: string[] }[];
  languageChoices: { sourceId: string; languageIds: string[] }[];
  settings?: { spellComponentTracking: boolean };
  overrides: { id: string; path: string; value: unknown; reason: string }[];
}
export interface CharacterState {
  currentHitPoints: number;
  temporaryHitPoints: number;
  expendedResources: Record<string, number>;
  expendedHitDice: Record<string, number>;
  expendedSpellSlots: Record<string, number>;
  conditionIds: string[];
  activeEffectIds: string[];
  activeEffectSelections: Record<string, string>;
  activeEffectParameters: Record<string, Record<string, string>>;
  concentrationSpellId?: string;
  ongoingEffects: { spellId: string; slotLevel?: number; counters: Record<string, number> }[];
  familiar?: {
    form: string;
    creatureType: "celestial" | "fey" | "fiend";
    maximumHitPoints: number;
    currentHitPoints: number;
    presence: "present" | "dismissed" | "vanished";
    endsOnLongRest?: boolean;
  };
  heroicInspiration: boolean;
  deathSaveSuccesses: number;
  deathSaveFailures: number;
  stableAtZeroHitPoints?: boolean;
  dead?: boolean;
  exhaustion: number;
  loadout: {
    preparedSpells: Record<string, string[]>;
    currency: { cp: number; sp: number; ep: number; gp: number; pp: number };
    inventory: {
      id: string;
      entityId: string;
      quantity: number;
      charges?: number;
      timedPowerState?: { active: boolean; remainingRounds: number };
    }[];
    equippedItemIds: string[];
    attunedItemIds: string[];
    selectedWeaponMasteryIds: string[];
    choices: { choiceId: string; optionIds: string[] }[];
  };
}
export interface CharacterDocument {
  system: "dnd5e";
  edition: "2024";
  schemaVersion: "1.0.0";
  id: string;
  name: string;
  build: CharacterBuild;
  state: CharacterState;
}
export type CharacterLevel = CharacterBuild["levels"][number];
export type ProficiencyChoices = CharacterBuild["proficiencyChoices"];
export type ProficiencyChoice = ProficiencyChoices["skills"][number];
export type CharacterLoadout = CharacterState["loadout"];
export type CharacterCurrency = CharacterLoadout["currency"];
export type CurrencyDenomination = keyof CharacterCurrency;
export type InventoryItem = CharacterLoadout["inventory"][number];
export type FamiliarConfiguration = Pick<
  NonNullable<CharacterState["familiar"]>,
  "form" | "creatureType" | "maximumHitPoints"
>;
export type EntityId = string;
export const characterDocumentSchema = characterDocumentShape({
  ...manifest.releases,
  ...manifest.document,
}) as unknown as z.ZodType<CharacterDocument>;
