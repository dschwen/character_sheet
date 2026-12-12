import { familiarConfigurationSchema } from "@dnd/character-model";
import {
  endActiveEffects,
  ordinaryFamiliarForms,
  pactFamiliarForms,
  pactOfTheChainId,
  familiarStatBlock,
  findFamiliarId,
  proposePreparedSpellLoadout,
  proposeSpellCast,
  spellPreparationEditor,
  trackedSpellComponents,
} from "@dnd/rules-core";
import type { SpellCastRequest, SpellSummary } from "@dnd/rules-api";
import { bindCreation } from "./creation-session";
import { d20RerollRequest } from "./dice-roll";
import { spellDamageRollRequest } from "./feature-damage-roll";
import { materialComponentMessage } from "./spell-components";
import { spellHealingRequests } from "./spell-healing";
import { spellProtectionInstructions } from "./spell-protection";
import { spellStatusMessage } from "./spell-status";
import type { FormField } from "./creation-form";
import type { SheetButton, SheetContent } from "./sheet-content";
import {
  button,
  checkbox,
  choices,
  numberField,
  select,
  type SrdContext,
} from "./srd-sheet-context";
import { signed } from "./presentation";

export function castingContent(ctx: SrdContext): SheetContent {
  const { character, evaluation, rulesPackage, runtime } = ctx;
  const components = trackedSpellComponents([rulesPackage]);
  const tracking = character.settings?.spellComponentTracking !== false;
  const spells = evaluation.spells.toSorted(
    (a, b) => a.level - b.level || a.name.localeCompare(b.name),
  );

  function describe(spell: SpellSummary) {
    const id = spell.id;
    const spellcasting = evaluation.spellcasting;
    const slots = spellcasting?.slots.filter(({ level }) => level >= spell.level) ?? [];
    const baseSlot =
      spell.level === 0
        ? undefined
        : spellcasting?.model === "pact-magic"
          ? slots[0]
          : slots.find(({ level }) => level === spell.level);
    const higherSlots =
      spell.level > 0
        ? slots.filter(({ level }) => level > spell.level && level !== baseSlot?.level)
        : [];
    const chosenSource = ctx.text(`casting-${id}`, spell.castingOptions?.[0]?.sourceId);
    const option = spell.castingOptions?.find(({ sourceId }) => sourceId === chosenSource);
    const component = components.get(id);
    const carried = character.loadout.inventory
      .filter((item) => item.entityId === component?.itemId)
      .reduce((total, item) => total + item.quantity, 0);
    const componentKey = `component-${id}`;
    const targeted = runtime.targetedActions.find(
      ({ entity, placement }) => entity === id && placement === "entity",
    );
    const material = materialComponentMessage(
      spell,
      evaluation.inventory,
      rulesPackage,
      chosenSource || undefined,
    );
    const fields: FormField[] = [];
    if (spell.castingOptions && spell.castingOptions.length > 1)
      fields.push(
        select(
          `casting-${id}`,
          "Casting source",
          chosenSource,
          choices(
            spell.castingOptions.map(({ sourceId }) => sourceId),
            ctx.name,
          ),
          (value) => {
            runtime.change(`casting-${id}`, value);
          },
        ),
      );
    if (tracking && component)
      fields.push(
        checkbox(
          componentKey,
          `Use tracked ${ctx.name(component.itemId)} (${String(carried)} carried)`,
          ctx.checked(componentKey) && carried > 0,
          (value) => {
            runtime.change(componentKey, value);
          },
          carried === 0,
        ),
      );

    const isFamiliar = id === findFamiliarId;
    const form = ctx.text("familiar-form");
    const creatureType = ctx.text("familiar-type");
    if (isFamiliar) {
      const pact = spell.castingOptions?.some(({ sourceId }) => sourceId === pactOfTheChainId);
      const forms = pact ? [...ordinaryFamiliarForms, ...pactFamiliarForms] : ordinaryFamiliarForms;
      const statBlock = familiarStatBlock(form);
      fields.push(
        select(
          "familiar-form",
          "Familiar form",
          form,
          [
            { id: "", label: "Choose a form" },
            ...choices(forms, (value) => value),
            { id: "other", label: "Other CR 0 Beast" },
          ],
          (value) => {
            runtime.change("familiar-form", value);
          },
        ),
        select(
          "familiar-type",
          "Familiar creature type",
          creatureType,
          [{ id: "", label: "Choose a creature type" }, ...choices(["celestial", "fey", "fiend"])],
          (value) => {
            runtime.change("familiar-type", value);
          },
        ),
        {
          ...numberField(
            "familiar-hp",
            "Familiar maximum HP",
            statBlock?.hitPoints ?? ctx.number("familiar-hp", 1),
            1,
            200,
            (value) => {
              runtime.change("familiar-hp", value);
            },
          ),
          ...(statBlock ? { readOnly: true } : {}),
        },
      );
      if (form === "other")
        fields.push({
          id: "familiar-name",
          type: "text",
          label: "Other CR 0 Beast",
          value: ctx.text("familiar-name"),
          change: (value) => {
            runtime.change("familiar-name", value);
          },
        });
    }
    const protection = evaluation.spellProtections?.find(({ school }) => school === spell.school);
    if (protection)
      fields.push(
        numberField(
          `protected-${id}`,
          "Protected creatures",
          ctx.number(`protected-${id}`, 0),
          0,
          12,
          (value) => {
            runtime.change(`protected-${id}`, value);
          },
        ),
      );
    if (
      spell.healing?.length &&
      evaluation.spellHealingEffects?.some(({ target }) => target === "caster-after-healing-other")
    )
      fields.push(
        checkbox(
          `heal-other-${id}`,
          "Restores Hit Points to another creature",
          ctx.checked(`heal-other-${id}`),
          (value) => {
            runtime.change(`heal-other-${id}`, value);
          },
        ),
      );

    function cast({
      asRitual = false,
      freeSource,
      slotLevel,
    }: {
      asRitual?: boolean;
      freeSource?: string;
      slotLevel?: number | undefined;
    }) {
      if (targeted && !asRitual && !freeSource) {
        runtime.openTargetedAction(targeted, slotLevel ?? spell.level);
        return;
      }
      const source = freeSource ?? chosenSource;
      const request: SpellCastRequest = {
        spellId: id,
        asRitual,
        useFreeCast: freeSource !== undefined,
        ...(source ? { castingSourceId: source } : {}),
        ...(slotLevel === undefined ? {} : { slotLevel }),
        useTrackedComponent: tracking && carried > 0 && ctx.checked(componentKey),
        protectedCreatureCount: ctx.number(`protected-${id}`, 0),
        restoresHitPointsToOther: ctx.checked(`heal-other-${id}`),
      };
      if (isFamiliar) {
        const familiar = familiarConfigurationSchema.safeParse({
          form: form === "other" ? ctx.text("familiar-name") : form,
          creatureType,
          maximumHitPoints: familiarStatBlock(form)?.hitPoints ?? ctx.number("familiar-hp", 1),
        });
        if (!familiar.success) {
          runtime.message("Choose a familiar form, creature type, and maximum Hit Points.");
          return;
        }
        request.familiar = familiar.data;
      }
      const prior = spell.concentration ? ctx.linked(character.state.concentrationSpellId) : [];
      const castingActor = prior.length ? endActiveEffects(character, prior) : character;
      const proposal = proposeSpellCast({ ...ctx.input, character: castingActor }, request);
      if (
        !ctx.transition(
          proposal,
          [
            `${spell.name} was cast${asRitual ? " as a ritual" : slotLevel === undefined ? "" : ` with a level ${String(slotLevel)} slot`}.`,
            spellStatusMessage(spell),
            ...(proposal.guidance ?? []),
            proposal.protection ? spellProtectionInstructions(proposal.protection) : "",
          ]
            .filter(Boolean)
            .join(" "),
        )
      )
        return;
      runtime.change(componentKey, false);
      const slot = slots.find(({ level }) => level === slotLevel);
      runtime.present("castFeedback", {
        type: "cards",
        cards: [
          {
            id,
            title: spell.name,
            detail: slot
              ? `Level ${String(slot.level)} slot spent · ${String(Math.max(0, slot.current - 1))} remaining`
              : undefined,
            lines: [
              ...(spell.concentration ? ["Concentration started"] : []),
              spellStatusMessage(spell),
              ...(proposal.guidance ?? []),
            ].filter(Boolean),
            commands: spellHealingRequests(spell, evaluation, slotLevel, source || undefined).map(
              (request, index) =>
                button(
                  `heal-${String(index)}`,
                  `Heal ${String(request.diceCount)}d${String(request.diceSize)}${request.modifier ? signed(request.modifier) : ""}`,
                  async () => {
                    await runtime.rollPool(request);
                  },
                ),
            ),
          },
        ],
      });
    }

    const primaryAction: SheetButton = {
      ...button(
        "cast",
        targeted?.title ?? "Cast",
        () => {
          cast({ slotLevel: baseSlot?.level });
        },
        spell.level > 0 && (!spell.prepared || !baseSlot?.current),
      ),
      importance: "primary",
      ...(baseSlot && {
        detail: `Level ${String(baseSlot.level)} · ${String(baseSlot.current)} left`,
      }),
      ...(higherSlots.length > 0 && {
        menu: {
          label: `Upcast ${spell.name}`,
          disabled: !spell.prepared,
          options: higherSlots.map(({ level, current }) => {
            const increase = level - spell.level;
            return {
              id: String(level),
              label: `Cast +${String(increase)} ${increase === 1 ? "level" : "levels"}`,
              detail: `Level ${String(level)} · ${String(current)} left`,
              disabled: current === 0,
              run: () => {
                cast({ slotLevel: level });
              },
            };
          }),
        },
      }),
    };
    const commands = [
      ...(spell.ritual
        ? [
            button("ritual", "Ritual", () => {
              cast({ asRitual: true });
            }),
          ]
        : []),
      ...(spell.castingOptions ?? [])
        .filter(
          (source) => source.freeCastAtWill === true || source.freeCastResourceId !== undefined,
        )
        .map((source) =>
          button(
            source.sourceId,
            source.freeCastAtWill
              ? `Cast at will · ${ctx.name(source.sourceId)}`
              : `Free cast · ${ctx.name(source.sourceId)}`,
            () => {
              cast({ freeSource: source.sourceId });
            },
            source.freeCastAvailable !== true && !source.freeCastAtWill,
          ),
        ),
      ...(spell.attackType && option
        ? [
            button("attack", `Attack ${spell.name}`, async () => {
              await runtime.rollCheck({
                label: `${spell.name} attack`,
                modifier: option.attackBonus,
                mode: option.attackRollMode ?? "normal",
                ...d20RerollRequest(evaluation.d20Tests.initiative, evaluation.attackRollBonusDice),
              });
            }),
          ]
        : []),
      ...spell.damage.map((damage, index) =>
        button(`damage-${String(index)}`, `Roll ${damage.type} damage`, async () => {
          await runtime.rollPool(spellDamageRollRequest(spell, damage, option?.sourceId));
        }),
      ),
    ];
    return {
      id,
      title: spell.name,
      detail: spell.level === 0 ? "Cantrip" : `Level ${String(spell.level)}`,
      tags: [
        ...(spell.level > 0 ? [spell.prepared ? "Prepared" : "Not prepared"] : []),
        ...(spell.ritual ? ["Ritual"] : []),
        ...(spell.concentration ? ["Concentration"] : []),
      ],
      lines: [
        `${spell.castingTime} · ${spell.range} · ${spell.duration}`,
        ...new Set((spell.castingOptions ?? []).map(({ sourceId }) => ctx.name(sourceId))),
        ...(material ? [material] : []),
        ...(option && spell.savingThrows.length
          ? [`Save DC ${String(option.saveDifficultyClass)}`]
          : []),
        ...spell.appliedStatuses.map(({ statusName }) => `Recipient effect: ${statusName}`),
      ],
      fields,
      primaryAction,
      commands,
    };
  }
  return {
    type: "cards",
    layout: "action-rows",
    cards: spells.map(describe),
    empty: "No spells on this character.",
  };
}

export function preparationContent(ctx: SrdContext): SheetContent {
  const { character, rulesPackage, runtime } = ctx;
  const editor = spellPreparationEditor(character, rulesPackage);
  if (!editor) return { type: "paragraphs", lines: ["This character has no preparation list."] };
  return {
    type: "commands",
    help: [
      `${String(editor.selectedSpellIds.length)} / ${String(editor.requiredSelections)} chosen.`,
      editor.alwaysPreparedSpellIds.length > 0
        ? `${String(editor.alwaysPreparedSpellIds.length)} additional always prepared.`
        : "",
      editor.mode === "spellbook" ? "Selected from this character’s spellbook." : "",
      editor.changeDescription + ".",
    ]
      .filter(Boolean)
      .join(" "),
    commands: editor.editable
      ? [
          button("prepare", "Change preparation", () => {
            const options = editor.options
              .filter(({ alwaysPrepared }) => !alwaysPrepared)
              .map(({ id, name, level }) => ({
                id,
                label: name,
                detail: `Level ${String(level)}`,
              }));
            const automatic = editor.options.filter(({ alwaysPrepared }) => alwaysPrepared);
            const session = bindCreation(
              editor.selectedSpellIds,
              (selected, update) => ({
                title: "Change preparation",
                subtitle: `${String(selected.length)} / ${String(editor.requiredSelections)} chosen.`,
                submitLabel: "Save preparation",
                issues:
                  selected.length === editor.requiredSelections
                    ? []
                    : [`Prepare ${String(editor.requiredSelections)} spells.`],
                submitDisabled: selected.length !== editor.requiredSelections,
                steps: [
                  {
                    id: "preparation",
                    label: "Prepared spells",
                    fields: [
                      ...(automatic.length
                        ? [
                            {
                              id: "always",
                              label: "Always prepared",
                              type: "choices" as const,
                              showLabel: true,
                              selected: automatic.map(({ id }) => id),
                              options: automatic.map(({ id, name }) => ({
                                id,
                                label: name,
                                unavailable: "Always prepared",
                              })),
                              change: () => undefined,
                            },
                          ]
                        : []),
                      {
                        id: "prepared",
                        label: "Prepared spells",
                        type: "choices",
                        layout: "rows",
                        selected,
                        max: editor.requiredSelections,
                        options,
                        change: (next) => {
                          update(() => next);
                        },
                      },
                    ],
                  },
                ],
              }),
              (selected) => {
                const proposal = proposePreparedSpellLoadout(character, rulesPackage, selected);
                if (!proposal.applicable || !proposal.nextCharacter)
                  throw new Error(proposal.issues[0] ?? "Invalid preparation.");
                return proposal.nextCharacter;
              },
            );
            runtime.openForm(session);
          }),
        ]
      : [],
  };
}

export function slotsContent(ctx: SrdContext): SheetContent {
  const casting = ctx.evaluation.spellcasting;
  return {
    type: "facts",
    values: casting
      ? [
          {
            label: "Spell save DC",
            value: String(casting.saveDifficultyClass),
            inspect: () => {
              ctx.inspect(casting.saveTraceId);
            },
          },
          ...casting.slots.map((slot) => ({
            label: `Level ${String(slot.level)} slots`,
            value: `${String(slot.current)} / ${String(slot.maximum)}`,
            inspect: () => {
              ctx.inspect(slot.traceId);
            },
          })),
        ]
      : [],
  };
}
