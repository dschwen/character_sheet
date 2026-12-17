import type { CharacterDocument } from "./character.js";
import type { ContentEntity } from "@dnd/content-schema";
import type { ValidationMessage } from "./api.js";

import { readRule } from "./package-rules.js";

export function validateExpertiseChoices(
  character: CharacterDocument,
  entities: readonly ContentEntity[],
  granted: ReadonlySet<string>,
): ValidationMessage[] {
  return readRule("expertiseIssues", [character.build, entities, [...granted]]);
}
