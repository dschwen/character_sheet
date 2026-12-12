import {
  dc20EquipmentKit,
  dc20EquipmentRules,
  dc20Gear,
  dc20WeaponInputs,
  proposeDc20WeaponAttack,
  resolveDc20WeaponAttack,
} from "./dc20-equipment.mjs";
import type { FormField } from "./creation-form";
import { openDefinitionCreation } from "./creation-packages";
import { dc20OrderGear } from "./dc20-order.mjs";
import type { SheetCard, SheetContent, SheetRuntime } from "./sheet-content";
import type { Dc20Character } from "./stored-character";

export function dc20EquipmentContent(
  character: Dc20Character,
  runtime: SheetRuntime,
  order: boolean,
): SheetContent | undefined {
  if (!dc20EquipmentKit(character.build)) return;
  const gear = order ? dc20OrderGear(character.build) : dc20Gear(character.build);
  if (!gear)
    return {
      type: "commands",
      commands: [
        {
          id: "setup-equipment",
          label: "Choose starting equipment",
          run: () => {
            runtime.openForm(openDefinitionCreation(character, { setupEquipment: true, order }));
          },
        },
      ],
    };

  function input(
    id: string,
    label: string,
    value: number,
    min: number,
    max: number,
  ): Extract<FormField, { type: "integer" }> {
    const current = runtime.value(id);
    return {
      id,
      label,
      value: typeof current === "number" ? current : value,
      type: "integer",
      min,
      max,
      change: (next) => {
        runtime.change(id, next);
      },
    };
  }

  const cards: SheetCard[] = gear.arsenal.map(({ slot, item, held }) => {
    const card = {
      id: slot,
      title: item.label,
      detail: item.detail,
      tags: [held ? "Held" : "Stowed"],
      ...(held &&
        item.speedPenalty && {
          lines: [`−${String(item.speedPenalty)} Speed · Disadvantage on Agility Checks`],
        }),
    };
    if (!held || item.kind !== "weapon") return card;
    const defense = input(`weapon-defense-${slot}`, "Target PD", NaN, 1, 99);
    const advantage = input(`weapon-advantage-${slot}`, "Attack net advantage", 0, -10, 10);
    const selection = dc20WeaponInputs.safeParse({
      slot,
      defense: defense.value,
      advantage: advantage.value,
    });
    const proposal = selection.success
      ? proposeDc20WeaponAttack(character, selection.data)
      : undefined;
    return {
      ...card,
      lines: [
        `${String(item.damage)} ${item.damageType} base damage · ${String(item.reach)}-space melee reach`,
        "Use net advantage for situational modifiers and repeated attacks.",
      ],
      fields: [defense, advantage],
      primaryAction: {
        id: "attack",
        label: `Attack with ${item.label}`,
        detail: `${String(dc20EquipmentRules.weaponAttack.cost)} AP`,
        importance: "primary",
        disabled: !proposal,
        run: async () => {
          if (!selection.success || !proposal) return;
          await runtime.rollAction({
            id: dc20EquipmentRules.weaponAttack.id,
            inputs: selection.data,
            request: { ...proposal.request.request, label: `${item.label} attack` },
            changes: proposal.changes,
            resolve: (dice) => resolveDc20WeaponAttack(proposal, dice),
          });
        },
      },
    };
  });
  if (gear.armor)
    cards.push({
      id: "armor",
      title: gear.armor.label,
      detail: `+${String(gear.armor.precision)} PD · +${String(gear.armor.area)} AD`,
      tags: ["Worn"],
      lines: [
        ...(gear.armor.physicalReductionHalf ? ["Physical Damage Reduction (Half)"] : []),
        ...(gear.armor.speedPenalty
          ? [`−${String(gear.armor.speedPenalty)} Speed · Disadvantage on Agility Checks`]
          : []),
      ],
    });
  if (gear.tools) cards.push({ id: "tools", title: gear.tools.label });
  return { type: "cards", layout: "action-rows", cards };
}
