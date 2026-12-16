import type { LoadedRulesPackage } from "@dnd/rules-api";
import type { SheetView } from "../../../../packages/system-workflows/sheet-presentation";
import type { SheetDefinition, SheetInputs } from "../../../../packages/system-workflows/sheet.mjs";
import { openSystemCreation } from "./creation-packages";
import type { SheetButton, SheetContent, SheetRuntime } from "./sheet-content";
import { bindDeclaredSheet } from "./declared-sheet";
import type { D20RollRequest } from "./dice-roll";
import type { CreationSession } from "./creation-session";
import { systemContent } from "./system-content";
import { installedSystem, manifestOf } from "./system-packages.mjs";
import { isSystemCharacter, type StoredCharacter, type SystemCharacter } from "./stored-character";

export interface BoundSheet {
  definition: SheetDefinition;
  views: readonly SheetView[];
  inputs: SheetInputs;
  updateResources: (changes: Record<string, number>) => StoredCharacter;
  edit?: () => CreationSession;
  initiative?: () => D20RollRequest | undefined;
  quickActions?: (runtime: SheetRuntime) => readonly SheetButton[];
  content?: (
    runtime: SheetRuntime,
    section: string | undefined,
  ) => {
    blocks: Readonly<Record<string, SheetContent>>;
    summary?: SheetContent;
    inputs: SheetInputs;
  };
}

function bindSystemSheet(character: SystemCharacter, version: string | undefined): BoundSheet {
  const system = installedSystem(character.system);
  const { presentation } = system;
  const rules = system.rules(version);
  const inputs = rules.sheetInputs(character);
  const edit = (setup?: readonly string[]) =>
    openSystemCreation(rules, presentation.navigation, character, setup);
  return {
    definition: rules.sheetDefinition,
    views: presentation.views,
    inputs,
    updateResources: (changes) => ({ ...character, state: { ...character.state, ...changes } }),
    edit: () => edit(),
    content: (runtime) => ({
      inputs,
      blocks: systemContent(presentation.content, rules, character, inputs, runtime, (group) => {
        runtime.openForm(edit([group]));
      }),
    }),
  };
}

/** Binds a character to the release its campaign uses, or the newest one outside a campaign. */
export function bindSheet(
  character: StoredCharacter,
  rulesPackage: LoadedRulesPackage,
  version?: string,
): BoundSheet {
  if (!isSystemCharacter(character)) return bindDeclaredSheet(character, rulesPackage);
  const former = bindSystemSheet(character, version);
  if (manifestOf(rulesPackage).releases.systemId !== character.system) return former;
  // The sheet runs on the shared engine; editing still opens the former creation form.
  return {
    ...bindDeclaredSheet(character, rulesPackage),
    ...(former.edit && { edit: former.edit }),
    updateResources: former.updateResources,
  };
}
