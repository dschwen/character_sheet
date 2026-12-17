import type { CharacterDocument, InventoryItem } from "./character.js";

import { readRule } from "./package-rules.js";

export const attunementLimit = () => readRule<number>("attunementLimit");

/** Which attuned items count, and why the others do not. `names` lists the items that can attune. */
export function resolveAttunement(
  loadout: CharacterDocument["state"]["loadout"],
  names: Readonly<Record<string, string>>,
  limit = attunementLimit(),
) {
  return readRule<{ attuned: InventoryItem[]; rejected: { id: string; reason: string }[] }>(
    "attunement",
    [loadout, names, limit],
  );
}
