import {
  eligibleReactionAttack,
  proposeAction,
  reactionAttackDefinition,
  resolveReactionAttack,
} from "@dnd/rules-core";
import type { ActionSummary } from "@dnd/rules-api";
import { d20RerollRequest, type D20RollRequest } from "./dice-roll";
import { failedSaveRerollDefinition, failedSaveRerollRequest } from "./failed-save-reroll";
import { abilities } from "./presentation";
import { savingThrowRerollDefinition, savingThrowRerollRequest } from "./saving-throw-reroll";
import type { SheetCard } from "./sheet-content";
import {
  button,
  checkbox,
  choices,
  numberField,
  select,
  type SrdContext,
} from "./srd-sheet-context";

export function actionResponse(
  ctx: SrdContext,
  action: ActionSummary,
  title: string,
): SheetCard | undefined {
  const { runtime, evaluation } = ctx;
  const failedDefinition = failedSaveRerollDefinition(action);
  const saveDefinition = savingThrowRerollDefinition(action);
  const attackDefinition = reactionAttackDefinition(action);
  if (!failedDefinition && !saveDefinition && !attackDefinition) return;
  const key = (id: string) => `response:${action.id}:${id}`;
  const checked = (id: string) => ctx.checked(key(id));
  const confirm = (id: string, label: string) =>
    checkbox(key(id), label, checked(id), (value) => {
      runtime.change(key(id), value);
    });
  const choice = (
    id: string,
    label: string,
    value: string,
    options: readonly { id: string; label: string }[],
  ) =>
    select(key(id), label, value, options, (next) => {
      runtime.change(key(id), next);
    });
  const number = (id: string, label: string, value: number, minimum: number, maximum: number) =>
    numberField(key(id), label, value, minimum, maximum, (next) => {
      runtime.change(key(id), next);
    });
  const explain = button("explain", `Explain ${title}`, () => {
    ctx.inspect(action.traceId);
  });
  const base = { id: action.id, title, lines: action.reasons };

  if (attackDefinition) {
    const attacks = evaluation.attacks.filter((attack) => eligibleReactionAttack(action, attack));
    const attack = attacks.find(({ id }) => id === ctx.text(key("attack"))) ?? attacks[0];
    const damageTaken = ctx.number(key("damage"), 0);
    const distanceFeet = ctx.number(key("distance"), attackDefinition.rangeFeet);
    const reactionAvailable = checked("reaction");
    const sourceIsCreature = checked("creature");
    return {
      ...base,
      detail: "Reaction",
      fields: [
        number("damage", "Damage already taken", damageTaken, 0, Number.MAX_SAFE_INTEGER),
        number(
          "distance",
          "Distance to damaging creature (feet)",
          distanceFeet,
          0,
          attackDefinition.rangeFeet,
        ),
        confirm("creature", "Damage came from the creature I will attack"),
        confirm("reaction", "My Reaction is available"),
        choice(
          "attack",
          "Reaction attack",
          attack?.id ?? "",
          attacks.map(({ id, name }) => ({ id, label: name })),
        ),
      ],
      commands: [
        explain,
        button(
          "attack",
          "Use Reaction & roll attack",
          async () => {
            if (!attack) return;
            resolveReactionAttack(evaluation, action.id, {
              attackId: attack.id,
              damageTaken,
              sourceIsCreature,
              distanceFeet,
              reactionAvailable,
            });
            runtime.change(key("reaction"), false);
            runtime.change(key("creature"), false);
            const advantage = (attack.advantageSources?.length ?? 0) > 0;
            const disadvantage = (attack.disadvantageSources?.length ?? 0) > 0;
            await runtime.rollCheck({
              label: `${title} · ${attack.name} attack`,
              testId: attack.id,
              modifier: attack.attackBonus,
              mode:
                advantage === disadvantage ? "normal" : advantage ? "advantage" : "disadvantage",
              criticalThreshold: attack.criticalHitThreshold,
              ...d20RerollRequest(undefined, evaluation.attackRollBonusDice),
            });
            runtime.message("Reaction used. If the attack hit, roll its damage in Combat.");
          },
          !action.available ||
            !attack ||
            !sourceIsCreature ||
            !reactionAvailable ||
            damageTaken < 1,
        ),
      ],
    };
  }

  const prior = runtime.previousRoll;
  const previous =
    prior?.kind === "d20" &&
    prior.testId?.startsWith("savingThrow.") &&
    !prior.appliedActionIds?.includes(action.id)
      ? prior
      : undefined;
  const completedD20Test = previous?.testId
    ? {
        testId: previous.testId,
        appliedActionIds: [...(previous.appliedActionIds ?? [])],
      }
    : undefined;
  const reroll = async (request: D20RollRequest) => {
    const result = await runtime.rollCheck(request);
    runtime.showRoll({
      ...result,
      appliedActionIds: [...(completedD20Test?.appliedActionIds ?? []), action.id],
    });
    return result.total;
  };
  const failed = checked("failed");

  if (failedDefinition)
    return {
      ...base,
      detail: previous?.label ?? "Roll a saving throw first",
      fields: [confirm("failed", "Confirm the latest saving throw failed")],
      commands: [
        explain,
        button(
          "reroll",
          "Spend use & reroll failed save",
          async () => {
            if (!completedD20Test) return;
            const proposal = proposeAction(ctx.input, {
              actionId: action.id,
              failedSave: failed,
              completedD20Test,
            });
            if (!proposal.applicable) {
              ctx.transition(proposal, "Reroll unavailable.");
              return;
            }
            const result = await reroll(failedSaveRerollRequest(action, evaluation, previous));
            runtime.change(key("failed"), false);
            ctx.transition(
              proposal,
              `${title}: ${String(result)} replaces the failed save. One use spent.`,
            );
          },
          !action.available || !failed || !completedD20Test,
        ),
      ],
    };

  if (!saveDefinition) return;
  const target = ctx.text(key("target")) === "other" ? "other" : "self";
  const ability =
    target === "self"
      ? abilities.find((id) => previous?.testId === `savingThrow.${id}`)
      : (abilities.find((id) => id === ctx.text(key("ability"))) ?? "wisdom");
  const distanceFeet = ctx.number(key("distance"), 0);
  const condition = ctx.text(key("condition"), saveDefinition.conditionIds[0]);
  const reactionAvailable = checked("reaction");
  return {
    ...base,
    detail: "Reaction",
    fields: [
      choice("target", "Target", target, [
        { id: "self", label: "My latest saving throw" },
        { id: "other", label: "Another creature" },
      ]),
      ...(target === "other"
        ? [
            choice("ability", "Saving throw", ability ?? "", choices(abilities)),
            number("distance", "Distance (feet)", distanceFeet, 0, saveDefinition.rangeFeet),
          ]
        : [confirm("disadvantage", "Additional Disadvantage applies")]),
      choice(
        "condition",
        "Effect applies",
        condition,
        choices(saveDefinition.conditionIds, ctx.name),
      ),
      confirm("failed", "The selected save failed against this effect"),
      confirm("reaction", "My Reaction is available"),
    ],
    commands: [
      explain,
      button(
        "reroll",
        target === "self" ? "Use Reaction & reroll" : "Use Reaction & instruct target",
        async () => {
          if (!ability) return;
          const proposal = proposeAction(ctx.input, {
            actionId: action.id,
            failedSavingThrow: {
              target,
              ability,
              conditionId: condition,
              failed,
              reactionAvailable,
              ...(target === "other" ? { distanceFeet } : {}),
            },
            ...(target === "self" && completedD20Test ? { completedD20Test } : {}),
          });
          if (!proposal.applicable) {
            ctx.transition(proposal, "Reroll unavailable.");
            return;
          }
          runtime.change(key("failed"), false);
          runtime.change(key("reaction"), false);
          if (target === "other") {
            runtime.message(
              `Ask the target to reroll its ${ability} saving throw with Advantage and use the new result.`,
            );
            return;
          }
          const result = await reroll(
            savingThrowRerollRequest(action, evaluation, previous, checked("disadvantage")),
          );
          runtime.message(`${String(result)} replaces the failed saving throw. Reaction used.`);
        },
        !action.available || !ability || !reactionAvailable || !failed,
      ),
    ],
  };
}
