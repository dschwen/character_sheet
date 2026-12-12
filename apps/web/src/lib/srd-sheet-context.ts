import type { CharacterDocument } from "@dnd/character-model";
import {
  clearConcentrationAndEffects,
  commitCharacterState,
  endActiveEffects,
  evaluateCharacter,
} from "@dnd/rules-core";
import type {
  ActionTransitionProposal,
  LoadedRulesPackage,
  StateTransitionProposal,
  SpellCastTransitionProposal,
} from "@dnd/rules-api";
import type { FormField } from "./creation-form";
import type { SheetButton, SheetInspection, SheetRuntime } from "./sheet-content";
import { entityNames, shortEntityName, titleCase } from "./presentation";

export function object(value: unknown): Readonly<Record<string, unknown>> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

export function localized(messages: Record<string, string>): string {
  return messages.en ?? Object.values(messages)[0] ?? "";
}

export function button(
  id: string,
  label: string,
  run: SheetButton["run"],
  disabled = false,
): SheetButton {
  return { id, label, run, disabled };
}

export function select(
  id: string,
  label: string,
  value: string,
  options: readonly { id: string; label: string }[],
  change: (value: string) => void,
): FormField {
  return { id, type: "select", label, value, options, change };
}

export function choices(ids: readonly string[], label = titleCase) {
  return ids.map((id) => ({ id, label: label(id) }));
}

export function numberField(
  id: string,
  label: string,
  value: number,
  min: number,
  max: number,
  change: (amount: number) => void,
): FormField {
  return { id, type: "integer", label, value, min, max, change };
}

export function checkbox(
  id: string,
  label: string,
  checked: boolean,
  change: (checked: boolean) => void,
  disabled = false,
): FormField {
  return { id, label, type: "checkbox", checked, change, disabled };
}

type Transition = ActionTransitionProposal | StateTransitionProposal | SpellCastTransitionProposal;

export function createSrdContext(
  character: CharacterDocument,
  rulesPackage: LoadedRulesPackage,
  runtime: SheetRuntime,
) {
  const input = { character, packages: [rulesPackage] };
  const evaluation = evaluateCharacter(
    runtime.externalEffects.length
      ? {
          ...input,
          character: {
            ...character,
            state: {
              ...character.state,
              activeEffectIds: [
                ...new Set([...character.state.activeEffectIds, ...runtime.externalEffects]),
              ],
            },
          },
        }
      : input,
  );
  const names = entityNames(rulesPackage);
  const name = (id: string) => names.get(id) ?? shortEntityName(id);
  const statuses = rulesPackage.entities.filter(({ kind }) => kind === "status");
  const linked = (spellId: string | undefined) =>
    spellId
      ? statuses
          .filter((status) => object(status.body).sourceSpellId === spellId)
          .map(({ id }) => id)
      : [];
  const dropping = statuses.find(
    (status) =>
      object(status.body).preventsDropToZero === true &&
      character.state.activeEffectIds.includes(status.id),
  );
  const text = (id: string, fallback = "") => {
    const value = runtime.value(id);
    return typeof value === "string" ? value : fallback;
  };
  const number = (id: string, fallback: number) => {
    const value = runtime.value(id);
    return typeof value === "number" ? value : fallback;
  };
  const checked = (id: string, fallback = false) => {
    const value = runtime.value(id);
    return typeof value === "boolean" ? value : fallback;
  };

  function save(
    next: CharacterDocument,
    message: string,
    rested = false,
    restoreControls?: () => void,
  ) {
    let { state } = next;
    if (character.state.concentrationSpellId !== state.concentrationSpellId) {
      const ended = linked(character.state.concentrationSpellId).filter((id) =>
        state.activeEffectIds.includes(id),
      );
      if (ended.length) state = endActiveEffects(next, ended).state;
    }
    const followUps = rested
      ? []
      : statuses.flatMap((status) => {
          const followUp = object(status.body).onEndStatusId;
          return typeof followUp === "string" &&
            character.state.activeEffectIds.includes(status.id) &&
            !state.activeEffectIds.includes(status.id)
            ? [followUp]
            : [];
        });
    if (followUps.length) {
      if (
        followUps.some(
          (id) =>
            object(statuses.find((status) => status.id === id)?.body).breaksConcentration === true,
        )
      )
        state = clearConcentrationAndEffects(
          { ...next, state },
          linked(state.concentrationSpellId),
        ).state;
      state = { ...state, activeEffectIds: [...new Set([...state.activeEffectIds, ...followUps])] };
    }
    runtime.save(
      commitCharacterState({ ...next, metadata: character.metadata }, state),
      followUps.length ? `${message} Applied ${followUps.map(name).join(", ")}.` : message,
      restoreControls,
    );
  }

  function transition(
    proposal: Transition,
    message: string,
    rested = false,
    restoreControls?: () => void,
  ) {
    if (!proposal.applicable) {
      runtime.message(
        proposal.validations.map(({ message }) => localized(message)).join(" ") ||
          "That change is unavailable.",
      );
      return false;
    }
    if (!proposal.changes.length) {
      runtime.message(message);
      return true;
    }
    const build =
      "nextBuild" in proposal ? (proposal.nextBuild ?? character.build) : character.build;
    const loadout =
      "nextLoadout" in proposal ? (proposal.nextLoadout ?? character.loadout) : character.loadout;
    save(
      { ...character, build, loadout, state: proposal.nextState },
      message,
      rested,
      restoreControls,
    );
    return true;
  }

  function inspect(id: string, details: SheetInspection["entries"] = []) {
    const trace = evaluation.traces[id];
    if (!trace) return;
    runtime.inspect({
      title: name(id),
      entries: [
        ...details,
        ...trace.nodes.map((step) => ({
          label: step.label ?? step.operation,
          value: Object.values(step)
            .flatMap((item) =>
              typeof item === "string" || typeof item === "number" ? [String(item)] : [],
            )
            .join(" · "),
        })),
        ...trace.sourceReferences.map((source) => ({
          label: source.entityId === undefined ? "Source" : name(source.entityId),
          value: [
            source.sourceId,
            source.page === undefined ? "" : `p. ${String(source.page)}`,
            ...(source.blocks ?? []),
          ]
            .filter(Boolean)
            .join(" · "),
        })),
      ],
    });
  }

  return {
    character,
    rulesPackage,
    runtime,
    input,
    evaluation,
    name,
    statuses,
    linked,
    dropping,
    text,
    number,
    checked,
    save,
    transition,
    inspect,
  };
}

export type SrdContext = ReturnType<typeof createSrdContext>;
