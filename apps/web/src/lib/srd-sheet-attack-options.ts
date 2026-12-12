import { resolveAttackRollOptions } from "@dnd/rules-core";
import type { AttackSummary, RollMode, WeaponDamageModeSummary } from "@dnd/rules-api";
import { attackTradeoffDamageRequest, declaredAttackRollRequest } from "./attack-roll-options";
import type { SheetCard } from "./sheet-content";
import { button, checkbox, select, type SrdContext } from "./srd-sheet-context";

export function attackOptions(
  ctx: SrdContext,
  attack: AttackSummary,
  damageMode: WeaponDamageModeSummary | undefined,
  mode: RollMode | undefined,
  masteryReplacement: string | undefined,
) {
  const { runtime, evaluation } = ctx;
  const options = attack.rollOptions ?? [];
  const benefits = options.filter(({ kind }) => kind === "advantage");
  const tradeoffs = options.filter(({ kind }) => kind === "forgo-advantage");
  const key = (name: string) => `attack:${attack.id}:${name}`;
  const checked = (id: string) => ctx.checked(key(id));
  const confirm = (id: string, label: string) =>
    checkbox(key(id), label, checked(id), (value) => {
      runtime.change(key(id), value);
    });
  const selected = tradeoffs.find(({ sourceId }) => sourceId === ctx.text(key("tradeoff")));
  const effect = selected?.effects.find(({ id }) => id === ctx.text(key("effect")));
  const declaration = {
    benefitSourceIds: benefits
      .filter(({ sourceId }) => checked(sourceId))
      .map(({ sourceId }) => sourceId),
    firstAttackDeclarationConfirmed: checked("first"),
    ownTurnConfirmed: checked("turn"),
    unusedThisTurnConfirmed: checked("unused"),
    additionalAdvantage: mode === "advantage",
    additionalDisadvantage: mode === "disadvantage",
    ...(selected
      ? {
          tradeoffSourceId: selected.sourceId,
          ...(effect ? { effectId: effect.id } : {}),
        }
      : {}),
  };

  async function roll() {
    const resolved = resolveAttackRollOptions(evaluation, attack.id, declaration);
    const result = await runtime.rollCheck(
      declaredAttackRollRequest(evaluation, attack, resolved, masteryReplacement),
    );
    if (!resolved.tradeoff) {
      runtime.present("attackFeedback", undefined);
      return;
    }
    for (const setting of ["tradeoff", "effect"]) runtime.change(key(setting), "");
    runtime.change(key("unused"), false);
    const title = `${resolved.tradeoff.sourceName} · ${attack.name}`;
    const instructions = resolved.effect?.instructions ?? resolved.tradeoff.instructions;
    const commands = resolved.tradeoff.damage
      ? [
          button("apply", "Confirm hit and roll extra damage", async () => {
            await runtime.rollPool(
              attackTradeoffDamageRequest(
                attack,
                resolved,
                true,
                result.kept >= (result.criticalThreshold ?? 20),
                damageMode,
              ),
            );
            runtime.present("attackFeedback", { type: "paragraphs", lines: [instructions] });
          }),
        ]
      : [];
    runtime.present("attackFeedback", {
      type: "cards",
      cards: [{ id: attack.id, title, lines: [instructions], commands }],
    });
  }

  const controls: SheetCard | undefined = options.length
    ? {
        id: "options",
        title: "Attack options",
        groupLabel: `Attack options for ${attack.name}`,
        lines: options.map(({ instructions }) => instructions),
        fields: [
          ...benefits.map(({ sourceId, sourceName }) => confirm(sourceId, sourceName)),
          ...(benefits.some(({ requiresFirstAttackDeclaration }) => requiresFirstAttackDeclaration)
            ? [confirm("first", "I declared this benefit on my first attack roll this turn.")]
            : []),
          ...(tradeoffs.length
            ? [
                select(
                  key("tradeoff"),
                  "Trade Advantage for an effect",
                  selected?.sourceId ?? "",
                  [
                    { id: "", label: "Keep Advantage" },
                    ...tradeoffs.map(({ sourceId, sourceName }) => ({
                      id: sourceId,
                      label: sourceName,
                    })),
                  ],
                  (value) => {
                    runtime.change(key("tradeoff"), value);
                    runtime.change(key("effect"), "");
                  },
                ),
              ]
            : []),
          ...(selected?.onceOnYourTurn
            ? [
                confirm("turn", "This is my turn"),
                confirm("unused", "This benefit is unused this turn"),
              ]
            : []),
          ...(selected?.effects.length
            ? [
                select(
                  key("effect"),
                  "Attack effect",
                  effect?.id ?? "",
                  [
                    { id: "", label: "Choose an effect" },
                    ...selected.effects.map(({ id, name }) => ({ id, label: name })),
                  ],
                  (value) => {
                    runtime.change(key("effect"), value);
                  },
                ),
              ]
            : []),
        ],
        commands: options.map(({ sourceId, sourceName, traceId }) =>
          button(sourceId, `Explain ${sourceName}`, () => {
            ctx.inspect(traceId);
          }),
        ),
      }
    : undefined;
  return { roll, controls };
}
