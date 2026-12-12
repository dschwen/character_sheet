import type { ActionSummary } from "@dnd/rules-api";
import { damageRiderRollRequest } from "./feature-damage-roll";
import {
  eligibleDamageWeapon,
  onHitDamageDefinition,
  onHitDamageOptions,
  onHitDamageRollRequest,
  onHitRequirements,
  onHitSave,
} from "./on-hit-damage";
import type { SheetCard, SheetContent } from "./sheet-content";
import { button, checkbox, choices, select, type SrdContext } from "./srd-sheet-context";
import { titleCase } from "./presentation";

function hitDeclaration(ctx: SrdContext, id: string) {
  const key = (name: string) => `extra-damage:${id}:${name}`;
  const checked = (name: string) => ctx.checked(key(name));
  const confirm = (name: string, label: string) =>
    checkbox(key(name), label, checked(name), (value) => {
      ctx.runtime.change(key(name), value);
    });
  const hitCreature = checked("hit");
  const unusedThisTurn = checked("unused");
  const critical = checked("critical");
  const fields = [
    confirm("hit", "This attack hit a creature"),
    confirm("unused", "This benefit is unused this turn"),
    confirm("critical", "Critical hit"),
  ];
  const reset = () => {
    for (const name of ["hit", "unused", "critical", "turn"]) ctx.runtime.change(key(name), false);
  };
  return { key, checked, confirm, hitCreature, unusedThisTurn, critical, fields, reset };
}

export function damageRiderContent(ctx: SrdContext): SheetContent {
  const { evaluation, runtime } = ctx;
  return {
    type: "cards",
    cards: (evaluation.attackDamageRiders ?? []).map((rider) => {
      const hit = hitDeclaration(ctx, rider.sourceId);
      const kind =
        rider.attackKinds.find((kind) => kind === ctx.text(hit.key("kind"))) ??
        rider.attackKinds[0];
      const type = ctx.text(hit.key("type"), rider.damageTypes[0]);
      const ownTurn = hit.checked("turn");
      return {
        id: rider.sourceId,
        title: rider.sourceName,
        detail: `${String(rider.diceCount)}d${String(rider.diceSize)} extra damage`,
        fields: [
          select(
            hit.key("kind"),
            "Attack kind",
            kind ?? "",
            choices(rider.attackKinds),
            (value) => {
              runtime.change(hit.key("kind"), value);
            },
          ),
          select(
            hit.key("type"),
            "Extra damage type",
            type,
            choices(rider.damageTypes),
            (value) => {
              runtime.change(hit.key("type"), value);
            },
          ),
          ...hit.fields,
          hit.confirm("turn", "This hit was on my turn"),
        ],
        commands: [
          button(
            "roll",
            "Roll extra damage",
            async () => {
              if (!kind) return;
              const request = damageRiderRollRequest(rider, {
                attackKind: kind,
                damageType: type,
                ownTurn,
                hitCreature: hit.hitCreature,
                unusedThisTurn: hit.unusedThisTurn,
                critical: hit.critical,
              });
              hit.reset();
              await runtime.rollPool(request);
            },
            !kind ||
              !ownTurn ||
              !hit.hitCreature ||
              !hit.unusedThisTurn ||
              evaluation.facts["actions.disabled"] === true,
          ),
          button("explain", `Explain ${rider.sourceName}`, () => {
            ctx.inspect(rider.traceId);
          }),
        ],
      };
    }),
  };
}

export function onHitAction(
  ctx: SrdContext,
  action: ActionSummary,
  title: string,
): SheetCard | undefined {
  const definition = onHitDamageDefinition(action);
  if (!definition) return;
  const { runtime, evaluation } = ctx;
  const hit = hitDeclaration(ctx, action.id);
  const weapons = evaluation.attacks.filter((weapon) => eligibleDamageWeapon(action, weapon));
  const weapon = weapons.find(({ id }) => id === ctx.text(hit.key("weapon"))) ?? weapons[0];
  const options = onHitDamageOptions(action, evaluation.actions).filter(
    ({ available }) => available,
  );
  const selected = options.filter(({ id }) => hit.checked(id));
  const requirements = [...new Set([action, ...selected].flatMap(onHitRequirements))];
  const confirmedRequirements = requirements.filter((requirement) => hit.checked(requirement));
  const cost = selected.reduce((sum, option) => {
    const amount = option.parameters?.sneakAttackDiceCost;
    return sum + (typeof amount === "number" ? amount : 0);
  }, 0);
  return {
    id: action.id,
    title,
    detail: `${String(definition.diceCount - cost)}d${String(definition.diceSize)} extra damage`,
    lines: action.reasons,
    fields: [
      select(
        hit.key("weapon"),
        "Weapon that hit",
        weapon?.id ?? "",
        weapons.map(({ id, name }) => ({ id, label: name })),
        (value) => {
          runtime.change(hit.key("weapon"), value);
        },
      ),
      ...hit.fields,
      ...options.map(({ id }) => hit.confirm(id, ctx.name(id))),
      ...requirements.map((requirement) => hit.confirm(requirement, requirement)),
    ],
    commands: [
      button(
        "roll",
        "Roll extra damage",
        async () => {
          if (!weapon) return;
          const damage = onHitDamageRollRequest(
            action,
            evaluation.actions,
            weapons,
            {
              attackId: weapon.id,
              optionIds: selected.map(({ id }) => id),
              hitCreature: hit.hitCreature,
              unusedThisTurn: hit.unusedThisTurn,
              critical: hit.critical,
              confirmedRequirements,
            },
            title,
          );
          hit.reset();
          for (const id of [...selected.map(({ id }) => id), ...requirements])
            runtime.change(hit.key(id), false);
          await runtime.rollPool(damage.request);
          if (damage.options.length)
            runtime.message(
              damage.options
                .map((option) => {
                  const save = onHitSave(option);
                  return `${ctx.name(option.id)}${save ? ` · DC ${String(save.difficultyClass)} ${titleCase(save.ability)} saving throw` : ""}`;
                })
                .join(" · "),
            );
        },
        !action.available ||
          !weapon ||
          !hit.hitCreature ||
          !hit.unusedThisTurn ||
          selected.length > definition.maximumOptions ||
          cost >= definition.diceCount ||
          confirmedRequirements.length !== requirements.length,
      ),
      button("explain", `Explain ${title}`, () => {
        ctx.inspect(action.traceId);
      }),
    ],
  };
}
