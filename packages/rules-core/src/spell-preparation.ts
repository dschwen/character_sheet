import type { CharacterDocument } from "@dnd/character-model";
import type { ContentEntity } from "@dnd/content-schema";
import type { LoadedRulesPackage } from "@dnd/rules-api";

import { changeLoadout, type LoadoutProposal } from "./loadout.js";
import { readRule } from "./package-rules.js";

export type SpellPreparationMode = "spellbook" | "full-list";

export interface PreparedSpellOption {
  id: string;
  name: string;
  level: number;
  school: string;
  selected: boolean;
  alwaysPrepared: boolean;
}

export interface SpellPreparationEditor {
  classId: string;
  className: string;
  mode: SpellPreparationMode;
  editable: boolean;
  changeDescription: string;
  requiredSelections: number;
  selectedSpellIds: string[];
  alwaysPreparedSpellIds: string[];
  options: PreparedSpellOption[];
}

export interface PreparedSpellLists {
  preparedSpellIds: string[];
  maximumExpandedSelections: number;
  /** Only when a feature adds the spell lists of other classes. */
  expansion?: {
    sourceFeatureId: string;
    preparedBeforeExpansion: number;
    preparedNow: number;
    levelsWithExpansion: number;
    replacementsPerLevel: number;
  };
}

/** Which spells a class can prepare, and how many may come from the lists of other classes. */
export function preparedSpellLists(
  classEntity: ContentEntity,
  level: number,
  entities: readonly ContentEntity[],
): PreparedSpellLists {
  return readRule("preparedLists", [classEntity, level, entities]);
}

export function spellPreparationEditor(
  character: CharacterDocument,
  rulesPackage: LoadedRulesPackage,
): SpellPreparationEditor | undefined {
  return readRule("spellPreparation", undefined, { character, packages: [rulesPackage] });
}

export function proposePreparedSpellLoadout(
  character: CharacterDocument,
  rulesPackage: LoadedRulesPackage,
  selectedSpellIds: string[],
  updatedAt = new Date(),
): LoadoutProposal {
  return changeLoadout("prepareSpells", character, [selectedSpellIds], updatedAt, [rulesPackage]);
}
