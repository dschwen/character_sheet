import type { RollMode } from "@dnd/rules-api";
import { d20RerollRequest } from "./dice-roll";
import { damageText, signed, titleCase } from "./presentation";
import type { SheetContent } from "./sheet-content";
import { attackOptions } from "./srd-sheet-attack-options";
import { selectedAttackMastery } from "./weapon-mastery";
import { button, checkbox, select, type SrdContext } from "./srd-sheet-context";
import {
  selectedWeaponDamageMode,
  weaponDamageChoiceRequest,
  weaponDamageRollRequest,
} from "./weapon-damage-roll";

const rollModes: readonly { id: RollMode; label: string }[] = [
  { id: "normal", label: "Normal" },
  { id: "advantage", label: "Advantage" },
  { id: "disadvantage", label: "Disadvantage" },
];

export function defensesContent(ctx: SrdContext): SheetContent {
  const { evaluation, runtime } = ctx;
  const initiative = evaluation.d20Tests.initiative;
  return {
    type: "cards",
    cards: [
      {
        id: "vitals",
        title: "Initiative",
        commands: [
          ...(initiative
            ? [
                button("initiative", `Initiative ${signed(initiative.modifier)}`, async () => {
                  await runtime.rollCheck(
                    {
                      label: "Initiative",
                      testId: initiative.id,
                      modifier: initiative.modifier,
                      mode: initiative.rollMode,
                      ...d20RerollRequest(initiative),
                    },
                    true,
                  );
                }),
              ]
            : []),
        ],
      },
    ],
  };
}

export function attackContent(ctx: SrdContext): SheetContent {
  const { evaluation, runtime } = ctx;
  const declaration = ctx.number("damage-declaration", 0);
  return {
    type: "cards",
    cards: evaluation.attacks.map((attack) => {
      const id = attack.id;
      const positive = (attack.advantageSources?.length ?? 0) > 0;
      const negative = (attack.disadvantageSources?.length ?? 0) > 0;
      const defaultMode =
        positive === negative ? "normal" : positive ? "advantage" : "disadvantage";
      const mode =
        rollModes.find((entry) => entry.id === ctx.text(`mode-${id}`, defaultMode))?.id ??
        defaultMode;
      const choice = ctx.text(`damage-${id}`);
      const modeId = choice === "" ? undefined : choice;
      const damageMode = selectedWeaponDamageMode(attack, modeId);
      const damage = damageMode?.damage ?? attack.damage;
      const mastery = attack.mastery?.enabled ? attack.mastery : undefined;
      const masteryKey = `mastery-${id}`;
      const replacement = mastery?.replacements?.find((option) => option === ctx.text(masteryKey));
      const property = selectedAttackMastery(attack, replacement);
      const declared = attackOptions(
        ctx,
        attack,
        damageMode,
        rollModes.find((entry) => entry.id === ctx.text(`mode-${id}`))?.id,
        replacement,
      );
      const critical = ctx.checked(`critical-${id}`);
      const type = ctx.text(`damage-type-${id}`, damage.type);
      const alternativeTypes = damage.alternativeTypes ?? [];
      const damageType = alternativeTypes.includes(type) ? type : damage.type;
      const canAct =
        evaluation.facts["actions.disabled"] !== true &&
        evaluation.facts["deathSave.dead"] !== true;
      const rollDamage = async (critical: boolean) => {
        if (damage.diceSize)
          await runtime.rollPool(weaponDamageRollRequest(attack, modeId, critical, damageType));
        else
          runtime.message(
            `${attack.name} deals ${String(Math.max(0, (damage.flat ?? 0) + damage.bonus))} ${damageType} damage.`,
          );
      };
      return {
        id,
        title: attack.name,
        detail: `${signed(attack.attackBonus)} to hit · ${damageText(attack.damage)}`,
        lines: [
          ...(attack.properties.length ? [attack.properties.join(" · ")] : []),
          ...(property ? [`Weapon Mastery: ${titleCase(property)}`] : []),
          ...(attack.grapple ? [`Grapple DC ${String(attack.grapple.difficultyClass)}`] : []),
          ...[...(attack.advantageSources ?? []), ...(attack.disadvantageSources ?? [])],
        ],
        fields: [
          select(`mode-${id}`, `${attack.name} roll mode`, mode, rollModes, (value) => {
            runtime.change(`mode-${id}`, value);
          }),
          ...(attack.damageModes && attack.damageModes.length > 1
            ? [
                select(
                  `damage-${id}`,
                  `${attack.name} damage mode`,
                  choice,
                  [
                    { id: "", label: "Default" },
                    ...attack.damageModes.map((entry) => ({
                      id: entry.id,
                      label: entry.name,
                      unavailable: entry.available ? undefined : "Unavailable",
                    })),
                  ],
                  (value) => {
                    runtime.change(`damage-${id}`, value);
                  },
                ),
              ]
            : []),
          checkbox(`critical-${id}`, "Critical hit", critical, (value) => {
            runtime.change(`critical-${id}`, value);
          }),
          ...(mastery?.replacements?.length
            ? [
                select(
                  masteryKey,
                  `Mastery for ${attack.name}`,
                  replacement ?? "",
                  [
                    { id: "", label: `${titleCase(mastery.property)} (original)` },
                    ...mastery.replacements
                      .filter((option) => option !== mastery.property)
                      .map((option) => ({
                        id: option,
                        label: `${titleCase(option)} (replacement)`,
                      })),
                  ],
                  (value) => {
                    runtime.change(masteryKey, value);
                  },
                ),
              ]
            : []),
          ...(alternativeTypes.length
            ? [
                select(
                  `damage-type-${id}`,
                  `${attack.name} damage type`,
                  damageType,
                  [damage.type, ...alternativeTypes].map((type) => ({ id: type, label: type })),
                  (type) => {
                    runtime.change(`damage-type-${id}`, type);
                  },
                ),
              ]
            : []),
        ],
        commands: [
          button(
            "attack",
            `Attack ${signed(attack.attackBonus)}`,
            async () => {
              if (declared.controls) {
                await declared.roll();
                runtime.change(masteryKey, "");
                return;
              }
              runtime.present("attackFeedback", undefined);
              await runtime.rollCheck({
                label: `${attack.name} attack${property ? ` · ${titleCase(property)} mastery` : ""}`,
                testId: attack.id,
                modifier: attack.attackBonus,
                mode,
                criticalThreshold: attack.criticalHitThreshold,
                bonusDice: evaluation.attackRollBonusDice,
              });
              runtime.change(masteryKey, "");
            },
            !canAct,
          ),
          button("damage", "Roll damage", () => rollDamage(critical), !canAct),
          button("crit", "Crit", () => rollDamage(true), !canAct),
          button("inspect", "Explain attack", () => {
            ctx.inspect(attack.traceId);
          }),
        ],
        groups: [
          ...(declared.controls ? [declared.controls] : []),
          ...(attack.damageRollChoices?.map((alternative) => {
            const key = `${String(declaration)}:${id}:${alternative.sourceId}`;
            const check = (id: string, label: string) =>
              checkbox(`${key}:${id}`, label, ctx.checked(`${key}:${id}`), (value) => {
                runtime.change(`${key}:${id}`, value);
              });
            const hitTarget = ctx.checked(`${key}:hit`);
            const unusedThisTurn = ctx.checked(`${key}:unused`);
            return {
              id: alternative.sourceId,
              title: alternative.sourceName,
              groupLabel: `${alternative.sourceName} for ${attack.name}`,
              lines: [
                "Choose a complete damage pool for the hit. Roll any additional damage separately.",
              ],
              fields: [
                check("hit", "This weapon hit a target"),
                check("unused", "This benefit is unused this turn"),
                check("critical", "Critical hit (double weapon dice only)"),
              ],
              commands: [
                button(
                  "roll",
                  `${alternative.sourceName}: roll ${String(alternative.rollCount)} damage pools`,
                  async () => {
                    const request = weaponDamageChoiceRequest(
                      attack,
                      alternative.sourceId,
                      {
                        hitTarget,
                        unusedThisTurn,
                        critical: ctx.checked(`${key}:critical`),
                      },
                      modeId,
                    );
                    runtime.change("damage-declaration", declaration + 1);
                    await runtime.rollAlternativePools(
                      alternative.sourceName,
                      request.pool,
                      alternative.rollCount,
                    );
                  },
                  !hitTarget || !unusedThisTurn || !canAct || damageMode?.available === false,
                ),
                button("explain", `Explain ${alternative.sourceName}`, () => {
                  ctx.inspect(alternative.traceId);
                }),
              ],
            };
          }) ?? []),
        ],
      };
    }),
  };
}
