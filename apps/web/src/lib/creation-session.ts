import type { CreationFormModel } from "./creation-form";
import type { StoredCharacter } from "./stored-character";

export interface CreationSession {
  describe: (replace: (session: CreationSession) => void) => CreationFormModel;
  complete: () => StoredCharacter;
}

export function bindCreation<Draft>(
  draft: Draft,
  describe: (draft: Draft, update: (change: (draft: Draft) => Draft) => void) => CreationFormModel,
  complete: (draft: Draft) => StoredCharacter,
): CreationSession {
  return {
    describe: (replace) =>
      describe(draft, (change) => {
        replace(bindCreation(change(draft), describe, complete));
      }),
    complete: () => complete(draft),
  };
}
