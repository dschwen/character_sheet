import { z } from "zod";
import {
  teamEncounterDefinitionSchema,
  teamEncounterStateSchema,
  unassignedParty,
} from "../../../../packages/system-workflows/encounter.mjs";
import {
  activeTurnNeedsParty,
  delayedIds,
  delayedInitiativeSchema,
  delayedParticipantsSchema,
  delayOptions,
} from "../../../../packages/system-workflows/delayed-initiative.mjs";
import {
  availableInitiativeGrants,
  initiativeBenefitsSchema,
  initiativeBenefitUsesSchema,
} from "../../../../packages/system-workflows/initiative-benefits.mjs";
import type { CampaignCommand } from "./campaign-command";
import {
  encounterAction,
  encounterCheckbox,
  type EncounterAnnouncement,
  type EncounterBlock,
  type EncounterPresentation,
} from "./encounter-presentation";

export const teamTrackerSchema = z.object({
  revision: z.number().int().nonnegative(),
  teamEncounter: teamEncounterStateSchema,
  effectTimers: z.boolean().optional(),
  expireStatuses: z.boolean().optional(),
  definition: teamEncounterDefinitionSchema,
  delayedInitiative: delayedInitiativeSchema.optional(),
  delayedParticipants: delayedParticipantsSchema.optional(),
  initiativeBenefits: initiativeBenefitsSchema.optional(),
  initiativeBenefitUses: initiativeBenefitUsesSchema.optional(),
  canManage: z.boolean(),
  rulesAvailable: z.boolean(),
  characters: z.array(z.object({ id: z.string(), name: z.string() })),
});

export type TeamTracker = z.infer<typeof teamTrackerSchema>;
export interface TeamActor {
  id: string;
  revision: number | undefined;
}
export type TeamCommand = Omit<CampaignCommand, "requestId">;

export function teamTrackerAnnouncement(
  snapshot: TeamTracker | undefined,
  characterId: string | undefined,
): EncounterAnnouncement | undefined {
  const state = snapshot?.teamEncounter;
  if (!state || state.phase === "idle") return;
  const participant = state.participants.find(({ id }) => id === characterId);
  const current = state.turn === null ? undefined : state.slots[state.turn];
  return {
    detail:
      state.phase === "initiative"
        ? participant?.result
          ? `Initiative recorded · ${String(participant.result.total)}`
          : "Rolling initiative"
        : `Round ${String(state.round)}${current ? ` · ${snapshot.definition.teams[current.side]} turn` : ""}`,
    ...(characterId ? { link: { label: "View encounter", href: "#campaign-encounter" } } : {}),
  };
}

export function describeTeamEncounter({
  encounter,
  actor,
  locked,
  error,
  connecting,
  excluded,
  setExcluded,
  party,
  setParty,
  delays,
  setDelay,
  send,
}: {
  encounter?: TeamTracker | undefined;
  actor?: TeamActor | undefined;
  locked: boolean;
  error: string;
  connecting: boolean;
  excluded: readonly string[];
  setExcluded: (ids: string[]) => void;
  party: readonly string[];
  setParty: (ids: string[]) => void;
  delays: Readonly<Record<string, string>>;
  setDelay: (key: string, value: string) => void;
  send: (command: TeamCommand) => Promise<void>;
}): EncounterPresentation {
  if (!encounter)
    return {
      title: "Encounter",
      status: connecting ? "Loading encounter…" : "The encounter is unavailable.",
      blocks: [],
    };
  const { definition, teamEncounter: state, revision, canManage, delayedParticipants } = encounter;
  const activeSlot = state.turn === null ? undefined : state.slots[state.turn];
  const self = state.participants.find(({ id }) => id === actor?.id);
  const status =
    state.phase === "idle"
      ? `Out of combat · ${String(state.elapsedRounds)} ${state.elapsedRounds === 1 ? "round" : "rounds"} elapsed`
      : `${definition.difficulty.label} ${String(state.difficulty)} · ${
          state.phase === "initiative"
            ? "Rolling initiative"
            : `Round ${String(state.round)} · ${activeSlot ? definition.teams[activeSlot.side] + " turn" : ""}`
        }`;
  const control = (operation: string, inputs?: Record<string, unknown>) =>
    send({
      actionId: "team.control",
      encounterRevision: revision,
      inputs: { operation, ...inputs },
    });
  const controlAction = (id: string, label: string, primary = false, disabled = false) =>
    encounterAction(id, label, () => control(id), {
      importance: primary ? "primary" : "secondary",
      disabled,
    });
  const blocks: EncounterBlock[] = [];

  if (state.phase === "idle" && canManage) {
    const prospective = encounter.characters.filter(({ id }) => !excluded.includes(id));
    blocks.push(
      {
        type: "form",
        id: "setup",
        label: "Start combat",
        primary: true,
        disabled: !prospective.length,
        fields: [
          {
            id: "difficulty",
            label: definition.difficulty.label,
            type: "number",
            required: true,
            value: definition.difficulty.default,
            min: definition.difficulty.min,
            max: definition.difficulty.max,
          },
        ],
        blocks: [
          {
            id: "participants",
            type: "group",
            label: "Participating characters",
            blocks: encounter.characters.length
              ? [
                  {
                    id: "characters",
                    type: "fields",
                    fields: encounter.characters.map(({ id, name }) =>
                      encounterCheckbox(id, name, !excluded.includes(id), (checked) => {
                        setExcluded(
                          checked ? excluded.filter((value) => value !== id) : [...excluded, id],
                        );
                      }),
                    ),
                  },
                ]
              : [
                  {
                    id: "empty",
                    type: "text",
                    text: "Assign a character to the campaign to start combat.",
                  },
                ],
          },
        ],
        submit: (form) => {
          void control("start", {
            difficulty: Number(form.get("difficulty")),
            characterIds: prospective.map(({ id }) => id),
          });
        },
      },
      { id: "round", type: "actions", actions: [controlAction("pass-round", "Pass round")] },
    );
  }

  if (state.phase === "initiative") {
    if (actor && self && !self.result && state.id)
      blocks.push({
        type: "form",
        id: "initiative",
        label: "Roll initiative",
        primary: true,
        disabled: actor.revision === undefined,
        fields: [
          {
            id: "advantage",
            type: "number",
            label: "Initiative advantage",
            min: -10,
            max: 10,
            value: 0,
            required: true,
          },
        ],
        submit: (form) => {
          if (actor.revision !== undefined)
            void send({
              actionId: "team.initiative",
              actor: { id: actor.id, revision: actor.revision },
              inputs: { encounterId: state.id, advantage: Number(form.get("advantage")) },
            });
        },
      });
    blocks.push({
      type: "list",
      id: "scores",
      label: "Party initiative",
      items: state.participants.map(({ id, name, result }) => ({
        id,
        label: `${name} · ${result ? `${String(result.total)} (${result.success ? "success" : "failure"})` : "Waiting for initiative"}`,
        blocks: canManage
          ? [
              {
                type: "form",
                id: `override:${String(result?.total)}:${result?.critical ?? "ordinary"}`,
                label: "Set initiative",
                fields: [
                  {
                    id: "score",
                    type: "number",
                    label: `Initiative for ${name}`,
                    min: -99,
                    max: 999,
                    value: result?.total,
                    required: true,
                  },
                  ...(encounter.initiativeBenefits
                    ? [
                        {
                          id: "critical",
                          type: "select" as const,
                          label: `Natural result for ${name}`,
                          value: result?.critical ?? "",
                          options: [
                            { id: "", label: "Ordinary roll" },
                            { id: "success", label: "Natural 20" },
                            { id: "failure", label: "Natural 1" },
                          ],
                        },
                      ]
                    : []),
                ],
                submit: (form) => {
                  const critical = form.get("critical");
                  void send({
                    actionId: "team.set-initiative",
                    actor: { id },
                    encounterRevision: revision,
                    inputs: {
                      total: Number(form.get("score")),
                      ...(critical === "success" || critical === "failure" ? { critical } : {}),
                    },
                  });
                },
              },
            ]
          : [],
      })),
    });
    if (canManage)
      blocks.push({
        type: "actions",
        id: "begin",
        actions: [
          controlAction(
            "begin",
            "Begin turns",
            true,
            state.participants.some(({ result }) => !result),
          ),
        ],
      });
  }

  if (state.phase === "turns") {
    const counts = { party: 0, opposition: 0 };
    const turns = state.slots.map((slot) => ({
      ...slot,
      title: `${definition.teams[slot.side]} turn ${String(++counts[slot.side])}`,
      names:
        slot.side === "party"
          ? state.participants
              .filter(({ id }) => slot.party.includes(id))
              .map(({ name }) => name)
              .join(", ")
          : slot.label,
    }));
    if (state.firstSide)
      blocks.push({
        type: "text",
        id: "winner",
        text: `${definition.teams[state.firstSide]} team won initiative.`,
      });
    blocks.push({
      type: "list",
      id: "turns",
      label: "Turn order",
      ordered: true,
      items: turns.map((slot, index) => ({
        id: String(index),
        current: index === state.turn,
        label: `${slot.title} · ${slot.names || "Unassigned"}`,
        blocks:
          slot.side === "opposition" && canManage
            ? [
                {
                  type: "form",
                  id: `group:${slot.label}`,
                  label: "Assign group",
                  fields: [
                    {
                      id: "name",
                      type: "text",
                      label: `Group for ${slot.title}`,
                      maxLength: 80,
                      value: slot.label,
                    },
                  ],
                  submit: (form) => {
                    void control("opposition", { slot: index, label: form.get("name") });
                  },
                },
              ]
            : [],
      })),
    });
    const delayed = encounter.delayedInitiative;
    if (delayed && state.id && activeSlot?.side === "party") {
      for (const { id, name } of state.participants.filter(
        ({ id }) => activeSlot.party.includes(id) && (canManage || id === actor?.id),
      )) {
        const options = delayOptions(delayed, state, id, delayedParticipants).flatMap((option) => {
          const turn = turns[option.slot];
          if (!turn) return [];
          return [
            {
              ...option,
              id: `${option.destination}:${String(option.slot)}`,
              label: `${option.destination === "after-opposition" ? "After " : ""}${turn.title}${turn.names ? " · " + turn.names : ""}`,
            },
          ];
        });
        if (!options.length) continue;
        const key = `delay:${id}:${String(revision)}`;
        const selected = options.find((option) => option.id === delays[key]);
        blocks.push({
          type: "form",
          id: key,
          label: `${delayed.label} for ${name}`,
          disabled: !selected,
          fields: [
            {
              id: "destination",
              type: "select",
              label: `Delay destination for ${name}`,
              required: true,
              value: selected?.id ?? "",
              options: [{ id: "", label: "Choose a later turn" }, ...options],
              change: (value) => {
                setDelay(key, value);
              },
            },
            ...(selected?.destination === "after-opposition"
              ? [
                  {
                    type: "checkbox" as const,
                    id: `visible:${selected.id}`,
                    required: true,
                    label: delayed.visibilityConfirmation,
                  },
                ]
              : []),
          ],
          submit: (form) => {
            if (selected)
              void send({
                actionId: "team.delay-turn",
                actor: { id },
                encounterRevision: revision,
                inputs: {
                  encounterId: state.id,
                  slot: selected.slot,
                  destination: selected.destination,
                  canSeeEnemy: form.get(`visible:${selected.id}`) === "on",
                },
              });
          },
        });
      }
    }

    if (canManage) {
      const moved = delayedIds(state, delayedParticipants);
      const choices = [
        ...unassignedParty(state),
        ...state.participants.filter(
          ({ id }) => activeSlot?.party.includes(id) && !moved.includes(id),
        ),
      ];
      if (state.round === 1 && activeSlot?.side === "party" && choices.length)
        blocks.push({
          type: "group",
          id: "party",
          label: "Choose who takes this turn",
          blocks: [
            {
              type: "fields",
              id: "choices",
              fields: choices.map(({ id, name }) =>
                encounterCheckbox(id, name, party.includes(id), (checked) => {
                  setParty(checked ? [...party, id] : party.filter((value) => value !== id));
                }),
              ),
            },
            {
              type: "actions",
              id: "assign",
              actions: [
                encounterAction(
                  "party",
                  "Assign turn",
                  () => control("party", { characterIds: party }),
                  { disabled: !party.length },
                ),
              ],
            },
          ],
        });
      blocks.push({
        type: "actions",
        id: "next",
        actions: [
          controlAction(
            "next",
            "Next turn",
            true,
            activeTurnNeedsParty(state, delayedParticipants),
          ),
        ],
      });
    }
  }

  if (self?.result && !encounter.initiativeBenefits) {
    const benefit = definition.initiative.benefits;
    const notes = [
      ...(self.result.success ? [benefit.success] : []),
      ...(state.round === null || state.round === 1
        ? self.result.critical === "success"
          ? [benefit.criticalSuccess]
          : self.result.critical === "failure"
            ? [benefit.criticalFailure]
            : []
        : []),
    ];
    if (notes.length)
      blocks.push({
        type: "list",
        id: "benefits",
        label: "Initiative benefits to use at the table",
        items: notes.map((label) => ({ id: label, label })),
      });
  }
  const incoming = state.participants
    .filter(({ id }) => canManage || id === actor?.id)
    .flatMap(({ id, name }) =>
      availableInitiativeGrants(
        encounter.initiativeBenefits,
        state,
        encounter.initiativeBenefitUses,
        id,
      )
        .filter(({ effect }) => effect.type === "incoming-advantage")
        .map((grant) => ({
          id: id + grant.id,
          label: `${name} · ${grant.label}`,
          blocks:
            canManage && state.id
              ? [
                  {
                    type: "actions" as const,
                    id: "resolve",
                    actions: [
                      encounterAction("resolve", `Mark first attack on ${name} resolved`, () =>
                        send({
                          actionId: "team.resolve-incoming-attack",
                          actor: { id },
                          encounterRevision: revision,
                          inputs: { encounterId: state.id },
                        }),
                      ),
                    ],
                  },
                ]
              : [],
        })),
    );
  if (incoming.length)
    blocks.push({
      type: "list",
      id: "incoming",
      label: "Incoming attack advantages",
      items: incoming,
    });
  if (canManage && encounter.effectTimers) {
    blocks.push({
      type: "fields",
      id: "expiry",
      fields: [
        encounterCheckbox(
          "expiry",
          "Expire timed statuses as rounds pass",
          encounter.expireStatuses ?? false,
          (enabled) => {
            void control("set-expiry", { enabled });
          },
        ),
      ],
    });
  }
  if (state.phase !== "idle" && canManage)
    blocks.push({ type: "actions", id: "end", actions: [controlAction("end", "End combat")] });
  return {
    title: definition.title,
    anchor: actor ? "campaign-encounter" : undefined,
    status,
    locked,
    error,
    blocks,
  };
}
