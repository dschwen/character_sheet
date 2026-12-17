import type { LoadedRulesPackage } from "@dnd/rules-api";
import type { SheetView } from "../../../../packages/system-workflows/sheet-presentation";
import type { SheetButton, SheetContent, SheetRuntime } from "./sheet-content";
import { bindDeclaredSheet } from "./declared-sheet";
import type { D20RollRequest } from "./dice-roll";
import { isSystemCharacter, type StoredCharacter } from "./stored-character";

export interface BoundSheet {
  views: readonly SheetView[];
  /** The character with state changes applied outside a campaign. */
  updateResources: (changes: Record<string, number>) => StoredCharacter;
  initiative?: () => D20RollRequest | undefined;
  quickActions?: (runtime: SheetRuntime) => readonly SheetButton[];
  content: (
    runtime: SheetRuntime,
    section: string | undefined,
  ) => {
    blocks: Readonly<Record<string, SheetContent>>;
    summary?: SheetContent;
    subtitle: string;
  };
}

/** Binds a character to the sheet program of its package. */
export function bindSheet(
  character: StoredCharacter,
  rulesPackage: LoadedRulesPackage,
): BoundSheet {
  return {
    ...bindDeclaredSheet(character, rulesPackage),
    updateResources: (changes) =>
      isSystemCharacter(character) &&
      character.state !== null &&
      typeof character.state === "object" &&
      !Array.isArray(character.state)
        ? { ...character, state: { ...character.state, ...changes } }
        : character,
  };
}
