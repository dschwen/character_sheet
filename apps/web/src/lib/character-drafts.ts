import { storedCharacterSchema, type StoredCharacter } from "./stored-character";
import { z } from "zod";
import { ApiError, campaignRequest } from "./campaign-api";

const draftPrefix = "dnd-character-manager.sheet-draft.";
const draftSchema = z.object({
  expectedRevision: z.number().int().positive(),
  character: storedCharacterSchema,
});
export type CharacterDraft = z.infer<typeof draftSchema>;
interface Sheet {
  viewerId: string;
  path: string;
}

const storageKey = ({ viewerId, path }: Sheet) => draftPrefix + viewerId + ":" + path;
export const sameDocument = (left: StoredCharacter, right: StoredCharacter) =>
  left === right || JSON.stringify(left) === JSON.stringify(right);

export function readCharacterDraft(sheet: Sheet) {
  const stored = localStorage.getItem(storageKey(sheet));
  try {
    if (stored) return draftSchema.parse(JSON.parse(stored));
  } catch {
    return undefined;
  }
}

export function writeCharacterDraft(sheet: Sheet, draft: CharacterDraft) {
  localStorage.setItem(storageKey(sheet), JSON.stringify(draft));
}

export function clearCharacterDraft(sheet: Sheet) {
  localStorage.removeItem(storageKey(sheet));
}

export function holdCharacterDraft(sheet: Sheet, signal: AbortSignal) {
  if (typeof navigator.locks === "undefined") return;
  void navigator.locks
    .request(storageKey(sheet), { signal }, () => {
      return new Promise<void>((resolve) => {
        if (signal.aborted) resolve();
        else
          signal.addEventListener(
            "abort",
            () => {
              resolve();
            },
            { once: true },
          );
      });
    })
    .catch(() => undefined);
}

export function acknowledgeCharacterDraft(sheet: Sheet, sent: CharacterDraft) {
  const current = readCharacterDraft(sheet);
  if (
    current?.expectedRevision === sent.expectedRevision &&
    sameDocument(current.character, sent.character)
  )
    clearCharacterDraft(sheet);
}

export function hasOtherCharacterDrafts(viewerId: string, activePath?: string) {
  return otherDraftPaths(viewerId, activePath).length > 0;
}

function otherDraftPaths(viewerId: string, activePath?: string) {
  const prefix = draftPrefix + viewerId + ":";
  const paths: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(prefix)) continue;
    const path = key.slice(prefix.length);
    if (
      path !== activePath &&
      /^\/api\/(?:campaigns\/[\w-]+\/)?characters\/[\w-]+\/edit$/.test(path)
    )
      paths.push(path);
  }
  return paths;
}

export async function syncOtherCharacterDrafts(viewerId: string, activePath?: string) {
  let message = "";
  for (const path of otherDraftPaths(viewerId, activePath)) {
    const sheet = { viewerId, path };
    let issue: string | undefined;
    if (typeof navigator.locks === "undefined") issue = await syncCharacterDraft(sheet);
    else {
      issue = await navigator.locks.request(storageKey(sheet), { ifAvailable: true }, (lock) =>
        lock ? syncCharacterDraft(sheet) : undefined,
      );
    }
    if (issue) message = issue;
  }
  return message;
}

async function syncCharacterDraft(sheet: Sheet) {
  const draft = readCharacterDraft(sheet);
  if (!draft) return;
  const { path, viewerId } = sheet;
  try {
    await campaignRequest(path, { ...draft, expectedViewer: viewerId }, AbortSignal.timeout(8000));
    acknowledgeCharacterDraft(sheet, draft);
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 409) {
      const result = await campaignRequest(path, undefined, AbortSignal.timeout(5000)).catch(
        () => undefined,
      );
      const remote = z
        .object({ viewerId: z.string(), character: storedCharacterSchema })
        .safeParse(result);
      if (
        remote.success &&
        remote.data.viewerId === viewerId &&
        sameDocument(remote.data.character, draft.character)
      ) {
        acknowledgeCharacterDraft(sheet, draft);
        return;
      }
    }
    return cause instanceof ApiError && [403, 404, 409, 422].includes(cause.status)
      ? `Unsynced edits for ${draft.character.name} are stored in this browser. Reopen the sheet to review them.`
      : "Character edits will sync when the server is available.";
  }
}

export function clearAccountDrafts(viewerId: string) {
  for (const path of otherDraftPaths(viewerId)) clearCharacterDraft({ viewerId, path });
}
