import {
  characterDocumentSchema,
  type CharacterCurrency,
  type CharacterDocument,
  type CurrencyDenomination,
} from "@dnd/character-model";
import type { LoadedRulesPackage } from "@dnd/rules-api";

import { readRule } from "./package-rules.js";

export interface InventoryCatalogItem {
  id: string;
  name: string;
  kind: string;
  equippable: boolean;
  requiresAttunement?: boolean;
  wearSlot?: string;
  description?: string;
  rarity?: string;
  purchaseQuantity: number;
  cost?: {
    amount: number;
    denomination: CurrencyDenomination;
  };
}

export interface InventoryChangeProposal {
  applicable: boolean;
  issues: string[];
  nextCharacter?: CharacterDocument;
}

export function inventoryCatalog(rulesPackage: LoadedRulesPackage): InventoryCatalogItem[] {
  return readRule("catalog", undefined, { packages: [rulesPackage] });
}

export function currencyInCopper(currency: CharacterCurrency): number {
  return readRule("copperIn", [currency]);
}

export function currencyFromCopper(totalCopper: number): CharacterCurrency {
  return readRule("coinsFor", [totalCopper]);
}

export function formatEquipmentCost(item: InventoryCatalogItem): string {
  return readRule("priceLabel", [item]);
}

/** Runs a rule that returns the issues or the new loadout, and commits the loadout. */
function changeLoadout(
  rule: string,
  character: CharacterDocument,
  args: readonly unknown[],
  updatedAt: Date,
): InventoryChangeProposal {
  const { loadout, ...result } = readRule<
    InventoryChangeProposal & { loadout?: CharacterDocument["loadout"] }
  >(rule, [character.loadout, ...args]);
  if (loadout === undefined) return result;
  const nextCharacter = characterDocumentSchema.parse({
    ...character,
    loadout,
    metadata: {
      ...character.metadata,
      updatedAt: updatedAt.toISOString(),
      revision: character.metadata.revision + 1,
    },
  });
  return { ...result, nextCharacter };
}

export function addInventoryItem(
  character: CharacterDocument,
  item: InventoryCatalogItem,
  lots = 1,
  updatedAt = new Date(),
): InventoryChangeProposal {
  return changeLoadout("addItem", character, [item, lots], updatedAt);
}

export function purchaseInventoryItem(
  character: CharacterDocument,
  item: InventoryCatalogItem,
  lots = 1,
  updatedAt = new Date(),
): InventoryChangeProposal {
  return changeLoadout("buyItem", character, [item, lots], updatedAt);
}

export function adjustInventoryQuantity(
  character: CharacterDocument,
  itemId: string,
  delta: number,
  updatedAt = new Date(),
): InventoryChangeProposal {
  return changeLoadout("changeQuantity", character, [itemId, delta], updatedAt);
}

export function removeInventoryItem(
  character: CharacterDocument,
  itemId: string,
  updatedAt = new Date(),
): InventoryChangeProposal {
  return changeLoadout("removeItem", character, [itemId], updatedAt);
}

export function toggleEquippedItem(
  character: CharacterDocument,
  itemId: string,
  catalog: InventoryCatalogItem[],
  updatedAt = new Date(),
): InventoryChangeProposal {
  return changeLoadout("toggleEquipped", character, [itemId, catalog], updatedAt);
}

export function toggleAttunedItem(
  character: CharacterDocument,
  itemId: string,
  catalog: InventoryCatalogItem[],
  updatedAt = new Date(),
): InventoryChangeProposal {
  return changeLoadout("toggleAttuned", character, [itemId, catalog], updatedAt);
}
