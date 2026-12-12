import type { CharacterDocument } from "@dnd/character-model";
import { evaluateCharacter } from "@dnd/rules-core";
import { d20RerollRequest } from "./dice-roll";
import type { LoadedRulesPackage } from "@dnd/rules-api";
import definition from "../../../../packages/content-srd-5.2.1/sheet.json";
import { srdSheetViews } from "../../../../packages/content-srd-5.2.1/sheet-layout";
import { loadSheetDefinition } from "../../../../packages/system-workflows/sheet.mjs";
import type { BoundSheet } from "./sheet-packages";
import type { SheetContent, SheetRuntime } from "./sheet-content";
import { advancementContent } from "./srd-sheet-advancement";
import { describeSrdChecks } from "./srd-checks";
import { familiarContent } from "./srd-sheet-companions";
import { attackContent, defensesContent } from "./srd-sheet-combat";
import {
  button,
  checkbox,
  createSrdContext,
  localized,
  type SrdContext,
} from "./srd-sheet-context";
import {
  currencyContent,
  inventoryContent,
  magicItemContent,
  passiveItemContent,
} from "./srd-sheet-inventory";
import {
  actionContent,
  conditionContent,
  effectContent,
  healthContent,
  recoveryContent,
} from "./srd-sheet-play";
import { editTraining } from "./srd-sheet-training";
import { grappleContent } from "./srd-sheet-grapple";
import { damageRiderContent } from "./srd-sheet-extra-damage";
import { castingContent, preparationContent, slotsContent } from "./srd-sheet-spells";
import { classSummary, numericFact, signed, titleCase } from "./presentation";

const sheetDefinition = loadSheetDefinition(definition);
const projections: Record<string, (context: SrdContext) => SheetContent> = {
  health: healthContent,
  conditions: conditionContent,
  effects: effectContent,
  recovery: recoveryContent,
  actions: actionContent,
  items: magicItemContent,
  itemEffects: passiveItemContent,
  casting: castingContent,
  spellList: castingContent,
  preparation: preparationContent,
  slots: slotsContent,
  defenses: defensesContent,
  attacks: attackContent,
  grapple: grappleContent,
  extraDamage: damageRiderContent,
  inventory: inventoryContent,
  currency: currencyContent,
  vitals: (ctx) => ({
    type: "facts",
    values: [
      {
        label: "Proficiency bonus",
        value: signed(numericFact(ctx.evaluation, "proficiencyBonus")),
      },
      {
        label: "Passive perception",
        value: String(numericFact(ctx.evaluation, "passive.perception")),
      },
      { label: "Temporary HP", value: String(ctx.character.state.temporaryHitPoints) },
      {
        label: "Resistances",
        value: ctx.evaluation.resistances.map(titleCase).join(", ") || "None",
      },
    ],
  }),
  movement: (ctx) => ({
    type: "cards",
    cards: (ctx.evaluation.movementCapabilities ?? []).map((item) => ({
      id: item.id,
      title: item.sourceName,
      lines: item.available ? item.instructions : item.reasons,
      commands: [
        button("inspect", "Explain", () => {
          ctx.inspect(item.traceId);
        }),
      ],
    })),
  }),
  resources: (ctx) => ({
    type: "facts",
    values: ctx.evaluation.resources.map(({ id, current, maximum, traceId }) => ({
      label: ctx.name(id),
      value: `${String(current)} / ${String(maximum)}`,
      inspect: () => {
        ctx.inspect(traceId);
      },
    })),
  }),
  traits: (ctx) => ({
    type: "paragraphs",
    lines: [
      ...ctx.evaluation.actions.map(({ id }) => id),
      ...ctx.character.build.featIds,
      ...ctx.character.build.levels.flatMap(({ selectedFeatureChoices }) =>
        selectedFeatureChoices.flatMap(({ optionIds }) => optionIds),
      ),
    ].map(ctx.name),
  }),
  diagnostics: (ctx) => ({
    type: "cards",
    empty: "No validation issues.",
    cards: ctx.evaluation.validations.map(({ code, message, severity }, index) => ({
      id: `${code}:${String(index)}`,
      title: code,
      detail: titleCase(severity),
      lines: [localized(message)],
    })),
  }),
  companions: familiarContent,
  settings: (ctx) => ({
    type: "commands",
    fields: [
      checkbox(
        "tracking",
        "Track spell components",
        ctx.character.settings?.spellComponentTracking !== false,
        (checked) => {
          ctx.save(
            {
              ...ctx.character,
              settings: { ...ctx.character.settings, spellComponentTracking: checked },
            },
            checked
              ? "Spell component tracking enabled."
              : "Spell components are handled at the table.",
          );
        },
      ),
    ],
    commands: [],
  }),
};

export function bindSrdSheet(
  character: CharacterDocument,
  rulesPackage: LoadedRulesPackage,
): BoundSheet {
  return {
    definition: sheetDefinition,
    views: srdSheetViews,
    inputs: {
      state: character.state,
      build: {
        summary: classSummary(character),
        origin: [character.build.speciesId, character.build.backgroundId].filter(Boolean),
      },
    },
    updateResources: () => character,
    initiative: () => {
      const initiative = evaluateCharacter({ character, packages: [rulesPackage] }).d20Tests
        .initiative;
      if (!initiative) return;
      return {
        label: "Initiative",
        testId: initiative.id,
        modifier: initiative.modifier,
        mode: initiative.rollMode,
        ...d20RerollRequest(initiative),
      };
    },
    quickActions(runtime) {
      const request = this.initiative?.();
      return [
        ...(request
          ? [
              button(
                "initiative",
                `Initiative ${signed(request.modifier)} · click to roll`,
                async () => {
                  await runtime.rollCheck(request, true);
                },
              ),
            ]
          : []),
        ...advancementContent({ character, rulesPackage, runtime }).commands,
      ];
    },
    content(runtime: SheetRuntime, section: string | undefined) {
      const context = createSrdContext(character, rulesPackage, runtime);
      const current = srdSheetViews.find(({ id }) => id === section) ?? srdSheetViews[0];
      const checks =
        current?.id === "overview"
          ? describeSrdChecks(context.evaluation, {
              roll: (request) => {
                void runtime.rollCheck(request).catch(() => undefined);
              },
              inspect: context.inspect,
              missingTraining: character.build.toolProficiencyChoices === undefined,
              editTraining: () => {
                editTraining(context);
              },
              minimums: context.checked("minimums", true),
              toggleMinimums: () => {
                runtime.change("minimums", !context.checked("minimums", true));
              },
            })
          : [];
      const blocks =
        current?.panels.flatMap(({ id }) => {
          const check = checks.find((panel) => panel.id === id);
          const content: SheetContent | undefined = check
            ? { type: "checks", panel: check }
            : projections[id]?.(context);
          return !content || (content.type === "cards" && !content.cards.length && !content.empty)
            ? []
            : [[id, content] as const];
        }) ?? [];
      return {
        blocks: Object.fromEntries(blocks),
        summary: {
          type: "facts",
          layout: "vitals",
          values: [
            {
              label: "Hit Points",
              presentationClass: "hp-card",
              value: `${String(character.state.currentHitPoints)} / ${String(numericFact(context.evaluation, "hitPoints.maximum"))}`,
              inspect: () => {
                context.inspect("hitPoints.maximum");
              },
            },
            ...(
              [
                ["armorClass", "Armor class"],
                ["speed.walking", "Speed"],
                ["speed.climb", "Climb speed"],
                ["speed.swim", "Swim speed"],
                ["speed.fly", "Fly speed"],
                ["proficiencyBonus", "Proficiency bonus"],
              ] as const
            ).flatMap(([id, label]) => {
              const value = context.evaluation.values[id]?.value ?? context.evaluation.facts[id];
              return typeof value === "number"
                ? [
                    {
                      label,
                      value: id.startsWith("speed.") ? `${String(value)} ft.` : String(value),
                      inspect: () => {
                        context.inspect(id);
                      },
                    },
                  ]
                : [];
            }),
          ],
        },
        inputs: {
          state: character.state,
          build: {
            summary: classSummary(character),
            origin: [character.build.speciesId, character.build.backgroundId].flatMap((id) =>
              id ? [context.name(id)] : [],
            ),
            maximumHP: numericFact(context.evaluation, "hitPoints.maximum"),
            armorClass: numericFact(context.evaluation, "armorClass"),
            speed: numericFact(context.evaluation, "speed.walking"),
          },
        },
      };
    },
  };
}
