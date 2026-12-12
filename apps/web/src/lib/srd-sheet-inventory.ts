import type { CurrencyDenomination } from "@dnd/character-model";
import type { InventoryItemSummary } from "@dnd/rules-api";
import {
  addInventoryItem,
  adjustInventoryQuantity,
  attunementLimit,
  commitCharacterState,
  endActiveEffects,
  formatEquipmentCost,
  inventoryCatalog,
  proposeMagicItemUse,
  purchaseInventoryItem,
  removeInventoryItem,
  setCurrency,
  toggleAttunedItem,
  toggleEquippedItem,
  type InventoryChangeProposal,
} from "@dnd/rules-core";
import type { SheetContent } from "./sheet-content";
import { button, numberField, object, select, type SrdContext } from "./srd-sheet-context";

export function inventoryContent(ctx: SrdContext): SheetContent {
  const { character, evaluation, rulesPackage, runtime } = ctx;
  const catalog = inventoryCatalog(rulesPackage);
  const byId = new Map(catalog.map((item) => [item.id, item]));
  const selection = byId.get(ctx.text("loot", catalog[0]?.id));
  const lots = ctx.number("lots", 1);
  function save(proposal: InventoryChangeProposal, description: string) {
    const next = proposal.nextCharacter;
    if (!proposal.applicable || !next) {
      runtime.message(proposal.issues[0] ?? "The inventory could not be updated.");
      return;
    }
    const armored = next.loadout.inventory.some(
      (item) =>
        next.loadout.equippedItemIds.includes(item.id) &&
        byId.get(item.entityId)?.kind === "equipment-armor",
    );
    const ended = armored
      ? ctx.statuses.filter(
          (status) =>
            next.state.activeEffectIds.includes(status.id) &&
            object(object(status.body).armorClassCandidate).requiresUnarmored === true,
        )
      : [];
    if (ended.length)
      ctx.save(
        endActiveEffects(
          next,
          ended.map(({ id }) => id),
        ),
        `${description} Ended ${ended.map(({ id }) => ctx.name(id)).join(", ")} because armor was worn.`,
      );
    else ctx.save(next, description);
  }

  function acquire(purchase: boolean) {
    if (!selection) return;
    save(
      purchase
        ? purchaseInventoryItem(character, selection, lots)
        : addInventoryItem(character, selection, lots),
      `${purchase ? "Purchased" : "Added"} ${selection.name}.`,
    );
  }

  return {
    type: "cards",
    cards: [
      {
        id: "acquire",
        title: "Equipment",
        lines: [
          `Attunement ${String(evaluation.inventory.filter(({ attuned }) => attuned).length)} / ${String(attunementLimit)}`,
        ],
        fields: [
          select(
            "loot",
            "Equipment catalog",
            selection?.id ?? "",
            catalog.map((item) => ({
              id: item.id,
              label: `${item.name} · ${formatEquipmentCost(item)}`,
            })),
            (id) => {
              runtime.change("loot", id);
            },
          ),
          numberField("lots", "Lots", lots, 1, 999, (count) => {
            runtime.change("lots", count);
          }),
        ],
        commands: [
          button(
            "loot",
            "Add loot",
            () => {
              acquire(false);
            },
            !selection,
          ),
          button(
            "buy",
            "Buy",
            () => {
              acquire(true);
            },
            !selection,
          ),
        ],
      },
      ...evaluation.inventory.map((item) => ({
        id: item.id,
        title: item.name,
        detail: `Quantity ${String(item.quantity)}`,
        lines: [
          ...(item.attuned ? ["Attuned"] : []),
          ...(item.magicActive ? ["Magic active"] : []),
        ],
        commands: [
          button("equip", item.equipped ? "Unequip" : "Equip", () => {
            save(
              toggleEquippedItem(character, item.id, catalog),
              `${item.equipped ? "Unequipped" : "Equipped"} ${item.name}.`,
            );
          }),
          ...(item.requiresAttunement
            ? [
                button("attune", item.attuned ? "End attunement" : "Attune", () => {
                  save(
                    toggleAttunedItem(character, item.id, catalog),
                    `Updated attunement to ${item.name}.`,
                  );
                }),
              ]
            : []),
          button("more", `Add one ${item.name}`, () => {
            save(adjustInventoryQuantity(character, item.id, 1), `Added one ${item.name}.`);
          }),
          ...(item.quantity > 1
            ? [
                button("less", `Remove one ${item.name}`, () => {
                  save(
                    adjustInventoryQuantity(character, item.id, -1),
                    `Removed one ${item.name}.`,
                  );
                }),
              ]
            : []),
          button("remove", `Remove ${item.name}`, () => {
            save(removeInventoryItem(character, item.id), `Removed ${item.name}.`);
          }),
        ],
      })),
    ],
  };
}

export function currencyContent(ctx: SrdContext): SheetContent {
  const denominations: CurrencyDenomination[] = ["pp", "gp", "ep", "sp", "cp"];
  return {
    type: "commands",
    fields: denominations.map((id) =>
      numberField(id, id.toUpperCase(), ctx.character.loadout.currency[id], 0, 999999, (amount) => {
        if (Number.isSafeInteger(amount) && amount >= 0)
          ctx.save(setCurrency(ctx.character, id, amount), `Updated ${id.toUpperCase()}.`);
      }),
    ),
    commands: [],
  };
}

export function passiveItemContent(ctx: SrdContext): SheetContent {
  const catalog = new Map(inventoryCatalog(ctx.rulesPackage).map((item) => [item.id, item]));
  return {
    type: "cards",
    cards: ctx.evaluation.inventory
      .filter(({ magicActive, power, timedPower }) => magicActive && !power && !timedPower)
      .map(({ id, entityId, name }) => ({
        id,
        title: name,
        detail: catalog.get(entityId)?.description,
      })),
  };
}

export function magicItemContent(ctx: SrdContext): SheetContent {
  const { runtime } = ctx;
  function apply(request: Parameters<typeof proposeMagicItemUse>[1], message: string) {
    const proposal = proposeMagicItemUse(ctx.input, request);
    if (!proposal.applicable) {
      runtime.message(proposal.reason);
      return;
    }
    const { nextCharacter } = proposal;
    const gained = nextCharacter.state.currentHitPoints - ctx.character.state.currentHitPoints;
    ctx.save(
      commitCharacterState(nextCharacter, nextCharacter.state),
      gained > 0 ? `${message} ${ctx.character.name} regained ${String(gained)} HP.` : message,
    );
  }

  async function usePower(item: InventoryItemSummary, mode: "cast" | "dawn", spend: number) {
    const power = item.power;
    if (!power) return;
    const charges = power.charges;
    const size =
      mode === "dawn"
        ? charges?.dawnDieSize
        : spend === charges?.current
          ? charges.lastChargeDieSize
          : undefined;
    const roll =
      size === undefined
        ? undefined
        : await runtime.rollPool({
            label: `${item.name} ${mode === "dawn" ? "dawn recharge" : "last charge"}`,
            diceCount: 1,
            diceSize: size,
            modifier: 0,
          });
    const die = roll?.dice[0];
    if (mode === "dawn" && die !== undefined)
      apply({ mode, itemId: item.id, roll: die }, `${item.name} recharged at dawn.`);
    if (mode === "cast" && power.kind === "spell") {
      apply(
        {
          mode,
          itemId: item.id,
          ...(charges ? { charges: spend } : {}),
          ...(die === undefined ? {} : { lastChargeRoll: die }),
        },
        `Cast ${power.spellName} from ${item.name}.${power.baseDarts === undefined ? "" : ` ${String(power.baseDarts + spend - 1)} darts.`}`,
      );
    }
  }

  return {
    type: "cards",
    empty: "No magic item actions are available.",
    cards: ctx.evaluation.inventory.flatMap((item) => {
      const { power, timedPower, healingPotion, statusPotionId } = item;
      if (!power && !timedPower && !healingPotion && !statusPotionId) return [];
      const charges = power?.charges;
      const spend = ctx.number(`charges-${item.id}`, 1);
      const rounds = ctx.number(`duration-${item.id}`, 1);
      const lines = [
        ...(healingPotion
          ? [
              `${String(item.quantity)} ${item.quantity === 1 ? "dose" : "doses"} · ${String(healingPotion.diceCount)}d${String(healingPotion.diceSize)} + ${String(healingPotion.bonus)} HP`,
            ]
          : []),
        ...(charges ? [`${String(charges.current)} / ${String(charges.maximum)} charges`] : []),
        ...(timedPower
          ? [
              `${String(timedPower.remainingRounds)} / ${String(timedPower.maximumRounds)} rounds remaining`,
            ]
          : []),
        ...(timedPower?.active ? [timedPower.activeDescription] : []),
      ];
      return [
        {
          id: item.id,
          title: item.name,
          lines,
          fields: [
            ...(charges && power.kind === "spell"
              ? [
                  select(
                    `charges-${item.id}`,
                    "Charges to spend",
                    String(spend),
                    Array.from(
                      { length: Math.min(charges.maximumSpend, charges.current) },
                      (_, index) => {
                        const id = String(index + 1);
                        return { id, label: id };
                      },
                    ),
                    (value) => {
                      runtime.change(`charges-${item.id}`, Number(value));
                    },
                  ),
                ]
              : []),
            ...(timedPower
              ? [
                  numberField(
                    `duration-${item.id}`,
                    "Elapsed rounds",
                    rounds,
                    1,
                    timedPower.maximumRounds,
                    (value) => {
                      runtime.change(`duration-${item.id}`, value);
                    },
                  ),
                ]
              : []),
          ],
          commands: [
            ...(power?.kind === "spell"
              ? [
                  button(
                    "cast",
                    `Cast ${power.spellName}`,
                    () => usePower(item, "cast", spend),
                    !power.available,
                  ),
                ]
              : []),
            ...(charges
              ? [
                  button(
                    "dawn",
                    "Record dawn",
                    () => usePower(item, "dawn", spend),
                    charges.current >= charges.maximum,
                  ),
                ]
              : []),
            ...(timedPower
              ? [
                  button(
                    "activate",
                    timedPower.active ? "Deactivate · Bonus Action" : "Activate · Bonus Action",
                    () => {
                      apply({ mode: "toggle", itemId: item.id }, `Updated ${item.name}.`);
                    },
                    !timedPower.available,
                  ),
                  button(
                    "elapsed",
                    "Record rounds",
                    () => {
                      apply(
                        { mode: "elapse", itemId: item.id, rounds },
                        `Recorded ${String(rounds)} rounds.`,
                      );
                    },
                    !timedPower.active,
                  ),
                ]
              : []),
            ...(healingPotion || statusPotionId
              ? (["self", "other"] as const).map((target) =>
                  button(
                    target,
                    target === "self" ? "Drink · Bonus Action" : "Administer · Bonus Action",
                    async () => {
                      const roll = healingPotion
                        ? await runtime.rollPool({
                            label: `${item.name} healing`,
                            diceCount: healingPotion.diceCount,
                            diceSize: healingPotion.diceSize,
                            modifier: healingPotion.bonus,
                          })
                        : undefined;
                      apply(
                        { mode: "consume", itemId: item.id, target, rolls: roll?.dice ?? [] },
                        `${item.name} consumed.${target === "other" && roll ? ` Apply ${String(roll.total)} healing to the recipient’s sheet.` : ""}`,
                      );
                    },
                  ),
                )
              : []),
          ],
        },
      ];
    }),
  };
}
