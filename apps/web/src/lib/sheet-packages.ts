import type { LoadedRulesPackage } from "@dnd/rules-api";
import { dc20SheetViews } from "../../../../packages/content-dc20-0.10/sheet-views";
import type { SheetView } from "../../../../packages/system-workflows/sheet-presentation";
import type { SheetDefinition, SheetInputs } from "../../../../packages/system-workflows/sheet.mjs";
import { openDefinitionCreation } from "./creation-packages";
import type { SheetButton, SheetContent, SheetRuntime } from "./sheet-content";
import { bindSrdSheet } from "./srd-sheet";
import type { D20RollRequest } from "./dice-roll";
import type { CreationSession } from "./creation-session";
import { dc20SheetDefinition, dc20SheetInputs } from "./dc20.mjs";
import { dc20SpellWorkflow } from "./dc20-build.mjs";
import { equippedDc20SheetDefinition, equippedDc20SheetInputs } from "./dc20-equipment.mjs";
import { dc20EquipmentContent } from "./dc20-sheet-equipment";
import {
  dc20OrderedSheetDefinition,
  dc20OrderedSheetInputs,
  dc20OrderGrants,
  dc20OrderSpellCatalog,
  dc20OrderSpellIds,
  supportsDc20Order,
} from "./dc20-order.mjs";
import { creationOptions } from "../../../../packages/system-workflows/creation.mjs";
import {
  characterRules,
  isDc20,
  type GameSystemId,
  type StoredCharacter,
} from "./stored-character";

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

const sheets: Partial<
  Record<
    GameSystemId,
    (
      character: StoredCharacter,
      rulesPackage: LoadedRulesPackage,
      features?: readonly string[],
    ) => BoundSheet | undefined
  >
> = {
  dnd5e: (character, rulesPackage) =>
    isDc20(character) ? undefined : bindSrdSheet(character, rulesPackage),
  dc20: (character, _rulesPackage, features) => {
    if (!isDc20(character)) return;
    const loadouts = features?.includes("spell-loadouts") ?? true;
    const equipment = features?.includes("starting-equipment") ?? true;
    const order = features?.includes("cleric-order") ?? true;
    const workflow = loadouts ? dc20SpellWorkflow(character.build) : undefined;
    const spellField = workflow?.sections.find(({ id }) => id === "spells")?.fields[0];
    const spells = order
      ? dc20OrderSpellCatalog(character.build).filter(({ id }) =>
          dc20OrderSpellIds(character.build).includes(id),
        )
      : workflow && spellField?.type === "multiple"
        ? creationOptions(workflow, spellField.catalog).filter(({ id }) =>
            character.build.spells?.includes(id),
          )
        : [];
    const inputs = order
      ? dc20OrderedSheetInputs(character)
      : equipment
        ? equippedDc20SheetInputs(character)
        : dc20SheetInputs(character);
    const grants = order ? dc20OrderGrants(character.build) : [];
    return {
      definition: order
        ? dc20OrderedSheetDefinition
        : equipment
          ? equippedDc20SheetDefinition
          : dc20SheetDefinition,
      views: dc20SheetViews,
      inputs,
      updateResources: (changes) => ({ ...character, state: { ...character.state, ...changes } }),
      edit: () => openDefinitionCreation(character, { spells: loadouts, equipment, order }),
      content: (runtime) => {
        const gear = equipment ? dc20EquipmentContent(character, runtime, order) : undefined;
        const clericOrder: SheetContent | undefined =
          order && supportsDc20Order(character.build)
            ? {
                type: "cards",
                cards: character.build.order
                  ? [
                      {
                        id: "divine-damage",
                        title: "Divine Damage",
                        detail: character.build.order.divineDamage,
                      },
                      ...grants.map((grant) => ({
                        id: grant.slot,
                        title: grant.label,
                        lines: [
                          grant.detail,
                          ...[
                            grant.mana && `+${String(grant.mana)} maximum Mana`,
                            grant.skillPoints && `+${String(grant.skillPoints)} Skill Points`,
                            grant.ancestryPoints &&
                              `+${String(grant.ancestryPoints)} Ancestry Points`,
                            grant.darkvision && `Darkvision ${String(grant.darkvision)} spaces`,
                            grant.divineResistance &&
                              `Resistance (${String(grant.divineResistance)}) to ${character.build.order?.divineDamage ?? ""}`,
                            grant.training?.length &&
                              `Combat Training · ${grant.training.join(", ")}`,
                            grant.tag && `Spell tag · ${grant.tag}`,
                            grant.learnedManeuver && `Known maneuver · ${grant.learnedManeuver}`,
                          ].filter((line): line is string => typeof line === "string"),
                        ],
                      })),
                    ]
                  : [
                      {
                        id: "setup-order",
                        title: "Divine domains",
                        commands: [
                          {
                            id: "choose-order",
                            label: "Choose Cleric Order",
                            run: () => {
                              runtime.openForm(
                                openDefinitionCreation(character, { setupOrder: true }),
                              );
                            },
                          },
                        ],
                      },
                    ],
              }
            : undefined;
        return {
          inputs,
          blocks: {
            ...(gear && { equipment: gear }),
            ...(clericOrder && { "cleric-order": clericOrder }),
            ...(workflow && {
              "known-spells": {
                type: "cards",
                layout: "action-rows",
                empty: "Edit this character to select spells.",
                cards: spells.map(({ id, label }) => {
                  const cast = runtime.targetedActions.find(({ entity }) => entity === id);
                  return {
                    id,
                    title: label ?? id,
                    detail: cast?.resource.option,
                    tags: [cast ? "Campaign action" : "Resolve at the table"],
                    ...(cast && {
                      primaryAction: {
                        id: cast.action,
                        label: cast.title,
                        importance: "primary",
                        run: () => {
                          runtime.openTargetedAction(cast, 1);
                        },
                      },
                    }),
                  };
                }),
              },
            }),
          },
        };
      },
    };
  },
};

export function bindSheet(
  character: StoredCharacter,
  rulesPackage: LoadedRulesPackage,
  features?: readonly string[],
) {
  return sheets[characterRules(character).systemId]?.(character, rulesPackage, features);
}
