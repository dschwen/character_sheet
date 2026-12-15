import type { CharacterDocument } from "@dnd/character-model";
import type { ContentEntity } from "@dnd/content-schema";
import type { LoadedRulesPackage } from "@dnd/rules-api";

import { readRule } from "./package-rules.js";
import { commitCharacterState } from "./play-state.js";

export function effectDurationInRounds(entity: ContentEntity | undefined): number | undefined {
  return readRule("durationRounds", [entity]);
}

export function expireCharacterRoundEffects(
  character: CharacterDocument,
  rulesPackage: LoadedRulesPackage,
  statusIds: readonly string[],
  concentration: boolean,
  now: Date,
): CharacterDocument {
  const input = { character, packages: [rulesPackage] };
  return commitCharacterState(
    character,
    readRule("expiredState", [statusIds, concentration], input),
    now,
  );
}
