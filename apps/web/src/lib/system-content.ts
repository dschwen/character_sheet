import { proposeAttack, resolveAttack } from "../../../../packages/system-workflows/attacks.mjs";
import {
  creationOptions,
  resolveCreation,
} from "../../../../packages/system-workflows/creation.mjs";
import {
  createEvaluator,
  isRecord,
  listOf,
  queryItems,
  valueAt,
} from "../../../../packages/system-workflows/expression.mjs";
import type {
  ContentBlock,
  ContentCard,
} from "../../../../packages/system-workflows/presentation.mjs";
import { evaluateSheet, type SheetInputs } from "../../../../packages/system-workflows/sheet.mjs";
import type { FormField } from "./creation-form";
import type { SheetCard, SheetContent, SheetRuntime } from "./sheet-content";
import type { SystemCharacter } from "./stored-character";
import type { SystemRules } from "./system-packages.mjs";

type Item = Record<string, unknown>;
type Attack = NonNullable<SystemRules["attack"]>;

/** Builds the sheet's content blocks from a package's presentation data. */
export function systemContent(
  blocks: Readonly<Record<string, ContentBlock>>,
  rules: SystemRules,
  character: SystemCharacter,
  inputs: SheetInputs,
  runtime: SheetRuntime,
  openSetup: (group: string) => void,
): Record<string, SheetContent> {
  const { creation, sheetDefinition, attack } = rules;
  const { build } = character;
  const view = evaluateSheet(sheetDefinition, inputs);

  function describe(item: Item = {}, extra: Item = {}) {
    const values = { item, ...extra };
    return createEvaluator(
      (path) => ((path.split(".")[0] ?? "") in values ? valueAt(values, path) : view.read(path)),
      (catalog, id) => creationOptions(creation, build, catalog).find((option) => option.id === id),
    );
  }

  function integer(id: string, label: string, value: number, min: number, max: number) {
    const current = runtime.value(id);
    return {
      id,
      label,
      value: typeof current === "number" ? current : value,
      type: "integer",
      min,
      max,
      change: (next: number) => {
        runtime.change(id, next);
      },
    } satisfies FormField;
  }

  function attackCard(
    card: SheetCard,
    item: Item,
    slot: string,
    rule: Attack,
    texts: NonNullable<ContentCard["attack"]>,
  ): SheetCard {
    const { resource, timing } = rule;
    const defense = integer(`attack-defense-${slot}`, texts.defense, NaN, 1, rule.defense.max);
    const { min = 0, max = 0 } = sheetDefinition.advantage ?? {};
    const advantage = integer(`attack-advantage-${slot}`, texts.advantage, 0, min, max);
    const timingId = `attack-timing-${slot}`;
    const chosen =
      timing?.options.find(({ id }) => id === runtime.value(timingId)) ?? timing?.options[0];
    const prepaid = chosen?.prepaid ?? [];
    const benefits = rule.benefits ? runtime.rollBenefits : undefined;
    const selection = rule.inputs.safeParse({
      slot,
      defense: defense.value,
      advantage: advantage.value,
      ...(chosen && { timing: chosen.id }),
      ...(benefits && {
        benefits: {
          encounterId: benefits.encounterId,
          grants: benefits.grants.map(({ id }) => id).sort(),
        },
      }),
    });
    const proposal = selection.success
      ? proposeAttack(rule, sheetDefinition, inputs, selection.data, prepaid)
      : undefined;
    const { text } = describe(item, {
      cost: prepaid.includes(resource) ? 0 : rule.cost,
      benefits: benefits?.grants.map(({ label }) => label).join(" and "),
    });
    return {
      ...card,
      lines: [...texts.lines, ...(benefits ? [texts.benefits] : [])].map(text),
      fields: [
        defense,
        advantage,
        ...(timing
          ? [
              {
                id: timingId,
                type: "select" as const,
                label: texts.timing,
                value: chosen?.id ?? "",
                options: timing.options.map(({ id, label }) => ({ id, label })),
                change: (next: string) => {
                  runtime.change(timingId, next);
                },
              },
            ]
          : []),
      ],
      primaryAction: {
        id: "attack",
        label: text(texts.submit),
        detail: text(texts.cost),
        importance: "primary",
        disabled: !proposal,
        run: async () => {
          if (!selection.success || !proposal) return;
          await runtime.rollAction({
            id: rule.id,
            inputs: { ...selection.data },
            request: { ...proposal.request.request, label: `${proposal.weapon.label} attack` },
            changes: proposal.changes,
            resolve: (dice) => resolveAttack(proposal, dice),
          });
          // A prepaid action covers one attack.
          if (prepaid.length && timing?.options[0]) runtime.change(timingId, timing.options[0].id);
        },
      },
    };
  }

  /** The items a card template repeats for, or a single card without an item. */
  function cardItems({ items, chosen }: ContentCard): readonly (Item | undefined)[] {
    if (items) return listOf(valueAt(inputs, "items." + items)).filter(isRecord);
    if (!chosen) return [undefined];
    const ids = listOf(valueAt(inputs, "lists." + chosen.list));
    const field = resolveCreation(creation, { ...build, [chosen.field]: ids })
      .sections.flatMap(({ fields }) => fields)
      .find(({ path }) => path === chosen.field);
    return (field?.options ?? []).filter(({ id }) => ids.includes(id));
  }

  function renderCard(template: ContentCard, item: Item | undefined): SheetCard {
    const { text, available } = describe(item);
    const notes = (entries: ContentCard["lines"]) =>
      (entries ?? [])
        .filter(({ when }) => available(when && [when]))
        .map((entry) => text(entry.text));
    const id = template.id ?? String(item?.slot ?? item?.id);
    const tags = notes(template.tags);
    const lines = notes(template.lines);
    const card: SheetCard = {
      id,
      title: text(template.title),
      ...(template.detail && { detail: text(template.detail) }),
      ...(tags.length && { tags }),
      ...(lines.length && { lines }),
    };
    if (template.action) {
      const action = runtime.targetedActions.find(({ entity }) => entity === id);
      if (!action) return { ...card, tags: [...tags, template.action.manual] };
      return {
        ...card,
        detail: action.resource.option,
        tags: [...tags, template.action.available],
        primaryAction: {
          id: action.action,
          label: action.title,
          importance: "primary",
          run: () => {
            runtime.openTargetedAction(action, 1);
          },
        },
      };
    }
    const canAttack =
      template.attack &&
      attack &&
      item &&
      template.items === attack.items &&
      queryItems([item], { where: attack.where, selected: true }).length > 0;
    return canAttack && template.attack
      ? attackCard(card, item, id, attack, template.attack)
      : card;
  }

  return Object.fromEntries(
    Object.entries(blocks).flatMap(([id, block]): [string, SheetContent][] => {
      if (!rules.supports(block.group, build)) return [];
      const { setup, layout, empty } = block;
      if (setup && build[block.group] === undefined) {
        const command = {
          id: setup.id,
          label: setup.label,
          run: () => {
            openSetup(block.group);
          },
        };
        return [
          [
            id,
            setup.title
              ? {
                  type: "cards",
                  cards: [{ id: setup.id, title: setup.title, commands: [command] }],
                }
              : { type: "commands", commands: [command] },
          ],
        ];
      }
      return [
        [
          id,
          {
            type: "cards",
            ...(layout && { layout }),
            ...(empty && { empty }),
            cards: block.cards.flatMap((template) =>
              cardItems(template).map((item) => renderCard(template, item)),
            ),
          },
        ],
      ];
    }),
  );
}
