import type { CharacterDocument } from "@dnd/character-model";
import type { ContentEntity } from "@dnd/content-schema";
import type { ValidationMessage } from "@dnd/rules-api";

import { readRule } from "./package-rules.js";

export function validateExpertiseChoices(
  character: CharacterDocument,
  entities: readonly ContentEntity[],
  granted: ReadonlySet<string>,
): ValidationMessage[] {
  return readRule("expertiseIssues", [character.build, entities, [...granted]]);
}
