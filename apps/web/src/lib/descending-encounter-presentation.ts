import { z } from "zod";
import {
  encounterAction,
  encounterCheckbox,
  type EncounterAnnouncement,
  type EncounterBlock,
  type EncounterPresentation,
} from "./encounter-presentation";

export const descendingEncounterSchema = z.object({
  revision: z.number(),
  elapsedRounds: z.number(),
  round: z.number().nullable(),
  turn: z.number().nullable(),
  expireStatuses: z.boolean(),
  canManage: z.boolean(),
  rulesAvailable: z.boolean(),
  characters: z.array(z.object({ id: z.string(), name: z.string() })),
  entries: z.array(
    z.object({
      id: z.string(),
      characterId: z.string().nullable(),
      name: z.string(),
      initiative: z.number(),
    }),
  ),
});

export type DescendingEncounter = z.infer<typeof descendingEncounterSchema>;
export type DescendingOperation = { action: string } & Record<string, unknown>;

export function descendingAnnouncement(
  encounter: DescendingEncounter | undefined,
  characterId?: string,
  onRoll?: () => void,
  rollDisabled?: boolean,
  onView?: () => void,
): EncounterAnnouncement | undefined {
  if (encounter?.round === null || encounter?.round === undefined) return;
  const entry = encounter.entries.find((combatant) => combatant.characterId === characterId);
  return {
    detail: entry
      ? `Initiative recorded · ${String(entry.initiative)}`
      : characterId
        ? "Roll initiative to join the turn order."
        : "Roll initiative from your campaign sheet.",
    actions: [
      ...(!entry && onRoll
        ? [
            encounterAction("roll", "Roll initiative", onRoll, {
              importance: "primary",
              disabled: rollDisabled,
            }),
          ]
        : []),
      ...(onView ? [encounterAction("view", "View Combat", onView)] : []),
    ],
  };
}

export function describeDescendingEncounter({
  encounter,
  locked,
  error,
  connecting,
  combatant,
  setCombatant,
  addRevision,
  update,
}: {
  encounter?: DescendingEncounter | undefined;
  locked: boolean;
  error: string;
  connecting: boolean;
  combatant: string;
  addRevision: number;
  setCombatant: (id: string) => void;
  update: (operation: DescendingOperation) => Promise<void>;
}): EncounterPresentation {
  const title = "Initiative tracker";
  if (!encounter)
    return {
      title,
      status: connecting ? "Loading initiative…" : "The campaign tracker is unavailable.",
      blocks: [],
    };
  const active = encounter.round !== null;
  const status = [
    active ? `Combat round ${String(encounter.round)}` : "Out of combat",
    `${String(encounter.elapsedRounds)} ${encounter.elapsedRounds === 1 ? "round" : "rounds"} elapsed`,
    encounter.turn === null
      ? active
        ? "Rolling initiative"
        : ""
      : `Turn: ${encounter.entries[encounter.turn]?.name ?? ""}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const control = (id: string, label: string, primary = false, disabled = false) =>
    encounterAction(id, label, () => update({ action: id }), {
      importance: primary ? "primary" : "secondary",
      disabled,
    });
  const blocks: EncounterBlock[] = [
    {
      type: "list",
      id: "order",
      label: "Initiative order",
      ordered: true,
      items: encounter.entries.map((entry, index) => ({
        id: entry.id,
        label: entry.name,
        current: index === encounter.turn,
        detail: encounter.canManage ? undefined : String(entry.initiative),
        blocks: encounter.canManage
          ? [
              {
                type: "form",
                id: `initiative:${String(entry.initiative)}`,
                label: "Update",
                fields: [
                  {
                    id: "initiative",
                    type: "number",
                    label: `Initiative for ${entry.name}`,
                    value: entry.initiative,
                    min: -99,
                    max: 999,
                    required: true,
                  },
                ],
                submit: (form) => {
                  void update({
                    action: "initiative",
                    id: entry.id,
                    initiative: Number(form.get("initiative")),
                  });
                },
                actions:
                  encounter.turn === null
                    ? [
                        encounterAction("remove", `Remove ${entry.name}`, () =>
                          update({ action: "remove", id: entry.id }),
                        ),
                      ]
                    : [],
              },
            ]
          : [],
      })),
    },
  ];
  if (encounter.canManage) {
    if (encounter.turn === null)
      blocks.push({
        type: "form",
        id: `add:${String(addRevision)}`,
        label: "Add combatant",
        fields: [
          {
            id: "combatant",
            type: "select",
            label: "Combatant",
            value: combatant,
            change: setCombatant,
            options: [
              { id: "", label: "NPC or other combatant" },
              ...encounter.characters
                .filter(
                  ({ id }) => !encounter.entries.some(({ characterId }) => characterId === id),
                )
                .map(({ id, name }) => ({ id, label: name })),
            ],
          },
          ...(!combatant
            ? [
                {
                  id: "name",
                  type: "text" as const,
                  label: "Combatant name",
                  maxLength: 80,
                  required: true,
                },
              ]
            : []),
          {
            id: "initiative",
            type: "number",
            label: "Initiative",
            value: 10,
            min: -99,
            max: 999,
            required: true,
          },
        ],
        submit: (form) => {
          const initiative = Number(form.get("initiative"));
          const name = form.get("name");
          const operation = combatant
            ? { action: "add", characterId: combatant, initiative }
            : { action: "add-npc", name: typeof name === "string" ? name : "", initiative };
          void update(operation);
        },
      });
    blocks.push(
      {
        type: "actions",
        id: "actions",
        actions: active
          ? [
              control(
                "next-turn",
                encounter.turn === null ? "Begin turns" : "Next turn",
                true,
                !encounter.entries.length,
              ),
              control("end", "End combat"),
            ]
          : [
              control("start", "Start combat", true),
              control("pass-round", "Pass round"),
              ...(encounter.entries.length
                ? [
                    encounterAction("clear", "Clear initiative", () => {
                      if (window.confirm("Clear the initiative order for the next combat?"))
                        return update({ action: "clear" });
                    }),
                  ]
                : []),
            ],
      },
      {
        type: "fields",
        id: "expiry",
        fields: [
          encounterCheckbox(
            "expiry",
            "Expire timed statuses as rounds pass",
            encounter.expireStatuses,
            (enabled) => {
              void update({ action: "set-expiry", enabled });
            },
          ),
        ],
      },
    );
  }
  return { title, status, blocks, error, locked };
}
