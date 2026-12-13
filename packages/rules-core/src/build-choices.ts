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

export interface ToolGrant {
  name: string;
  sourceId: string;
  toolId?: string;
  checkId?: string;
}

export function resolveToolGrants(
  character: CharacterDocument,
  entities: ReadonlyMap<string, ContentEntity>,
): { grants: ToolGrant[]; issues: { code: string; message: string }[] } {
  return readRule("toolGrants", [character.build, [...entities.values()]]);
}
