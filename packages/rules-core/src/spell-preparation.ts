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

/** One editor for each class that prepares spells. */
export function spellPreparationEditors(
  character: CharacterDocument,
  rulesPackage: LoadedRulesPackage,
): SpellPreparationEditor[] {
  return readRule("spellPreparations", undefined, { character, packages: [rulesPackage] });
}

/** The editor of a class, or of the first class that prepares spells. */
export function spellPreparationEditor(
  character: CharacterDocument,
  rulesPackage: LoadedRulesPackage,
  classId?: string,
): SpellPreparationEditor | undefined {
  return readRule("spellPreparation", [classId], { character, packages: [rulesPackage] });
}

export function proposePreparedSpellLoadout(
  character: CharacterDocument,
  rulesPackage: LoadedRulesPackage,
  selectedSpellIds: string[],
  updatedAt = new Date(),
  classId?: string,
): LoadoutProposal {
  const change = [selectedSpellIds, classId];
  return changeLoadout("prepareSpells", character, change, updatedAt, [rulesPackage]);
}
