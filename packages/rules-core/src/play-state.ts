import type { CharacterDocument, CharacterState, CurrencyDenomination } from "@dnd/character-model";
import { readRule } from "./package-rules.js";

function nonNegativeInteger(value: number): number {
  return Math.max(0, Math.floor(Number.isFinite(value) ? value : 0));
}

export function commitCharacterState(
  character: CharacterDocument,
  state: CharacterState,
  updatedAt = new Date(),
): CharacterDocument {
  return {
    ...character,
    state,
    metadata: {
      ...character.metadata,
      updatedAt: updatedAt.toISOString(),
      revision: character.metadata.revision + 1,
    },
  };
}

export function applyDamage(
  character: CharacterDocument,
  amount: number,
  updatedAt?: Date,
  options: {
    maximumHitPoints?: number;
    critical?: boolean;
    concentrationEffectIds?: readonly string[];
    dropToOneEffectId?: string;
  } = {},
): CharacterDocument {
  return commitCharacterState(
    character,
    readRule("damagedState", [character.state, amount, options]),
    updatedAt,
  );
}

export function applyHealing(
  character: CharacterDocument,
  amount: number,
  maximumHitPoints: number,
  updatedAt?: Date,
): CharacterDocument {
  return commitCharacterState(
    character,
    readRule("healedState", [character.state, amount, maximumHitPoints]),
    updatedAt,
  );
}

export function setTemporaryHitPoints(
  character: CharacterDocument,
  amount: number,
  updatedAt?: Date,
): CharacterDocument {
  return commitCharacterState(
    character,
    { ...character.state, temporaryHitPoints: nonNegativeInteger(amount) },
    updatedAt,
  );
}

export function setHeroicInspiration(
  character: CharacterDocument,
  heroicInspiration: boolean,
  updatedAt?: Date,
): CharacterDocument {
  return commitCharacterState(character, { ...character.state, heroicInspiration }, updatedAt);
}

export function setExhaustion(
  character: CharacterDocument,
  exhaustion: number,
  updatedAt?: Date,
): CharacterDocument {
  return commitCharacterState(
    character,
    readRule("exhaustedState", [character.state, exhaustion]),
    updatedAt,
  );
}

export function clearConcentration(
  character: CharacterDocument,
  updatedAt?: Date,
): CharacterDocument {
  const state = { ...character.state };
  delete state.concentrationSpellId;
  return commitCharacterState(character, state, updatedAt);
}

function withoutActiveEffects(state: CharacterState, effectIds: readonly string[]): CharacterState {
  return readRule("withoutEffects", [state, effectIds]);
}

export function endActiveEffects(
  character: CharacterDocument,
  effectIds: readonly string[],
  updatedAt?: Date,
): CharacterDocument {
  return commitCharacterState(
    character,
    withoutActiveEffects(character.state, effectIds),
    updatedAt,
  );
}

export function clearConcentrationAndEffects(
  character: CharacterDocument,
  effectIds: readonly string[],
  updatedAt?: Date,
): CharacterDocument {
  const state = withoutActiveEffects(character.state, effectIds);
  delete state.concentrationSpellId;
  return commitCharacterState(character, state, updatedAt);
}

function setStateIdActive(values: readonly string[], id: string, active: boolean): string[] {
  return active ? [...new Set([...values, id])] : values.filter((value) => value !== id);
}

export function setConditionActive(
  character: CharacterDocument,
  conditionId: string,
  active: boolean,
  updatedAt?: Date,
  breaksConcentration = false,
): CharacterDocument {
  const state = {
    ...character.state,
    conditionIds: setStateIdActive(character.state.conditionIds, conditionId, active),
  };
  if (active && breaksConcentration) delete state.concentrationSpellId;
  return commitCharacterState(character, state, updatedAt);
}

export function setActiveEffectActive(
  character: CharacterDocument,
  effectId: string,
  active: boolean,
  updatedAt?: Date,
): CharacterDocument {
  const activeEffectSelections = active
    ? { ...character.state.activeEffectSelections }
    : Object.fromEntries(
        Object.entries(character.state.activeEffectSelections).filter(([id]) => id !== effectId),
      );
  const activeEffectParameters = active
    ? { ...character.state.activeEffectParameters }
    : Object.fromEntries(
        Object.entries(character.state.activeEffectParameters).filter(([id]) => id !== effectId),
      );
  return commitCharacterState(
    character,
    {
      ...character.state,
      activeEffectIds: setStateIdActive(character.state.activeEffectIds, effectId, active),
      activeEffectSelections,
      activeEffectParameters,
    },
    updatedAt,
  );
}

export function setActiveEffectSelection(
  character: CharacterDocument,
  effectId: string,
  selection: string,
  updatedAt?: Date,
): CharacterDocument {
  return commitCharacterState(
    character,
    {
      ...character.state,
      activeEffectSelections: {
        ...character.state.activeEffectSelections,
        [effectId]: selection,
      },
    },
    updatedAt,
  );
}

export function setActiveEffectParameter(
  character: CharacterDocument,
  effectId: string,
  parameter: string,
  value: string,
  updatedAt?: Date,
): CharacterDocument {
  return commitCharacterState(
    character,
    {
      ...character.state,
      activeEffectParameters: {
        ...character.state.activeEffectParameters,
        [effectId]: {
          ...character.state.activeEffectParameters[effectId],
          [parameter]: value,
        },
      },
    },
    updatedAt,
  );
}

export function setActiveEffectWithHitPointBonus(
  character: CharacterDocument,
  effectId: string,
  active: boolean,
  hitPointBonus: number,
  selection: string,
  updatedAt?: Date,
  dropToOneEffectId?: string,
): CharacterDocument {
  const state = readRule<CharacterState>("effectState", [
    character.state,
    effectId,
    active,
    hitPointBonus,
    selection,
    dropToOneEffectId,
  ]);
  return state === character.state ? character : commitCharacterState(character, state, updatedAt);
}

export function setActiveEffectSelectionWithHitPointAdjustment(
  character: CharacterDocument,
  effectId: string,
  selection: string,
  hitPointAdjustment: number,
  updatedAt?: Date,
  dropToOneEffectId?: string,
): CharacterDocument {
  return commitCharacterState(
    character,
    readRule("effectSelectionState", [
      character.state,
      effectId,
      selection,
      hitPointAdjustment,
      dropToOneEffectId,
    ]),
    updatedAt,
  );
}

export function setCurrency(
  character: CharacterDocument,
  denomination: CurrencyDenomination,
  amount: number,
  updatedAt = new Date(),
): CharacterDocument {
  return {
    ...character,
    loadout: {
      ...character.loadout,
      currency: {
        ...character.loadout.currency,
        [denomination]: nonNegativeInteger(amount),
      },
    },
    metadata: {
      ...character.metadata,
      updatedAt: updatedAt.toISOString(),
      revision: character.metadata.revision + 1,
    },
  };
}
