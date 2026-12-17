import type {
  CharacterCurrency,
  CharacterDocument,
  CurrencyDenomination,
} from "@dnd/character-model";
import type { LoadedRulesPackage } from "@dnd/rules-api";

import { attunementLimit } from "./attunement.js";
import { changeLoadout, type LoadoutProposal } from "./loadout.js";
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

export function addInventoryItem(
  character: CharacterDocument,
  item: InventoryCatalogItem,
  lots = 1,
): LoadoutProposal {
  return changeLoadout("addItem", character, [item, lots]);
}

export function purchaseInventoryItem(
  character: CharacterDocument,
  item: InventoryCatalogItem,
  lots = 1,
): LoadoutProposal {
  return changeLoadout("buyItem", character, [item, lots]);
}

export function adjustInventoryQuantity(
  character: CharacterDocument,
  itemId: string,
  delta: number,
): LoadoutProposal {
  return changeLoadout("changeQuantity", character, [itemId, delta]);
}

export function removeInventoryItem(character: CharacterDocument, itemId: string): LoadoutProposal {
  return changeLoadout("removeItem", character, [itemId]);
}

export function toggleEquippedItem(
  character: CharacterDocument,
  itemId: string,
  catalog: InventoryCatalogItem[],
): LoadoutProposal {
  return changeLoadout("toggleEquipped", character, [itemId, catalog]);
}

export function toggleAttunedItem(
  character: CharacterDocument,
  itemId: string,
  catalog: InventoryCatalogItem[],
  limit = attunementLimit(),
): LoadoutProposal {
  return changeLoadout("toggleAttuned", character, [itemId, catalog, limit]);
}
