import { useEffect, useState } from "react";
import { gameSystemSchema, storedCharacterSchema, type StoredCharacter } from "./stored-character";
import { z } from "zod";
import { ApiError, campaignRequest } from "./campaign-api";
import {
  clearAccountDrafts,
  hasOtherCharacterDrafts,
  syncOtherCharacterDrafts,
} from "./character-drafts";

const accountSchema = z.object({ id: z.string(), name: z.string(), admin: z.number() });
export type Account = z.infer<typeof accountSchema>;
const sessionSchema = z.object({
  signedIn: z.boolean(),
  userId: z.string().optional(),
  available: z.boolean().optional(),
  user: accountSchema.optional(),
});

export const librarySchema = z.object({
  characters: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      revision: z.number(),
      createdAt: z.iso.datetime().optional(),
      updatedAt: z.iso.datetime().optional(),
      campaignId: z.string().nullable(),
      campaignName: z.string().nullable(),
      system: gameSystemSchema,
      edition: z.string(),
    }),
  ),
});

type LibraryCharacter = z.infer<typeof librarySchema>["characters"][number];
const browserPrefix = "dnd-character-manager.browser-character.";
const browserCharacterSchema = z.object({
  key: z.string(),
  character: storedCharacterSchema,
  // Entries saved before storage owned the dates have no timestamps.
  revision: z.number().int().positive().default(1),
  createdAt: z.iso.datetime().optional(),
  updatedAt: z.iso.datetime().optional(),
  ownerId: z.string().optional(),
  serverId: z.string().optional(),
  pending: z.boolean(),
});
type BrowserCharacter = z.infer<typeof browserCharacterSchema>;

const legacyBrowserDates = z.object({
  character: z.object({
    metadata: z.object({
      revision: z.number().int().nonnegative(),
      createdAt: z.iso.datetime(),
      updatedAt: z.iso.datetime(),
    }),
  }),
});

export function characterUrl({ id, campaignId }: Pick<LibraryCharacter, "id" | "campaignId">) {
  const query = new URLSearchParams({ character: id });
  if (campaignId) query.set("campaign", campaignId);
  return "/campaign-sheet?" + query.toString();
}

export async function moveStoredCharacter(
  sheet: { path: string; viewerId: string },
  id: string,
  campaignId: string | null,
  expectedRevision: number,
) {
  await campaignRequest(
    sheet.path.replace(/\/edit$/, campaignId === null ? "/unassign" : "/assign"),
    {
      ...(campaignId === null ? {} : { campaignId }),
      expectedRevision,
      expectedViewer: sheet.viewerId,
    },
    AbortSignal.timeout(8000),
  );
  window.location.replace(characterUrl({ id, campaignId }) + "#campaigns");
}

export function characterLibraryChanged() {
  window.dispatchEvent(new Event("character-library-change"));
}

function readBrowserCharacter(key: string) {
  const raw = localStorage.getItem(browserPrefix + key);
  try {
    if (!raw) return undefined;
    const input: unknown = JSON.parse(raw);
    const entry = browserCharacterSchema.parse(input);
    if (entry.createdAt) return entry;
    // The first edit of an older browser save retains its original creation date.
    const legacy = legacyBrowserDates.safeParse(input);
    if (!legacy.success) return entry;
    const { revision, createdAt, updatedAt } = legacy.data.character.metadata;
    return { ...entry, revision: Math.max(1, revision), createdAt, updatedAt };
  } catch {
    return undefined;
  }
}

export function browserCharacters(ownerId?: string) {
  const entries: BrowserCharacter[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(browserPrefix)) continue;
    const entry = readBrowserCharacter(key.slice(browserPrefix.length));
    if (entry && (!entry.ownerId || entry.ownerId === ownerId)) entries.push(entry);
  }
  return entries;
}

function writeBrowserCharacter(entry: BrowserCharacter) {
  const key = browserPrefix + entry.key;
  const value = JSON.stringify(entry);
  if (localStorage.getItem(key) === value) return;
  localStorage.setItem(key, value);
  window.dispatchEvent(new Event("browser-character-change"));
}

export function queueBrowserCharacter(character: StoredCharacter, ownerId?: string, key?: string) {
  const saved = key ? readBrowserCharacter(key) : undefined;
  if (saved?.ownerId && saved.ownerId !== ownerId) return saved.key;
  if (saved && JSON.stringify(saved.character) === JSON.stringify(character)) return saved.key;
  const now = new Date().toISOString();
  const entry = {
    ...saved,
    revision: (saved?.revision ?? 0) + 1,
    createdAt: saved?.createdAt ?? now,
    updatedAt: now,
    key: saved?.key ?? crypto.randomUUID(),
    ownerId: saved?.ownerId ?? ownerId,
    character,
    pending: true,
  };
  writeBrowserCharacter(entry);
  return entry.key;
}

export function deleteBrowserCharacter(key: string) {
  localStorage.removeItem(browserPrefix + key);
  window.dispatchEvent(new Event("browser-character-change"));
}

async function syncBrowserCharacters(ownerId: string) {
  let issue = "";
  for (const entry of browserCharacters(ownerId)) {
    if (!entry.pending) continue;
    writeBrowserCharacter({ ...entry, ownerId });
    try {
      const { id } = z.object({ id: z.string() }).parse(
        await campaignRequest(
          "/api/characters",
          {
            character: entry.character,
            browserSource: entry.key,
            expectedViewer: ownerId,
          },
          AbortSignal.timeout(8000),
        ),
      );
      const current = readBrowserCharacter(entry.key);
      if (current && JSON.stringify(current.character) === JSON.stringify(entry.character)) {
        writeBrowserCharacter({ ...current, serverId: id, pending: false });
      }
    } catch (cause) {
      issue =
        cause instanceof ApiError && cause.status !== 401
          ? cause.message
          : "Browser characters will sync when the server is available.";
      if (!(cause instanceof ApiError) || cause.status === 401) break;
    }
  }
  return issue;
}

export function useCharacterLibrary(initialOwner?: string, activePath?: string) {
  const [ownerId, setOwnerId] = useState(initialOwner);
  const [account, setAccount] = useState<Account>();
  const [accountAvailable, setAccountAvailable] = useState<boolean>();
  const [sessionKnown, setSessionKnown] = useState(initialOwner !== undefined);
  const [library, setLibrary] = useState<LibraryCharacter[]>([]);
  const [browser, setBrowser] = useState<BrowserCharacter[]>([]);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const lifetime = new AbortController();
    const active = () => !lifetime.signal.aborted;
    let busy = false;
    let queued = false;
    let currentOwner = initialOwner;

    function readBrowser() {
      if (active()) setBrowser(browserCharacters(currentOwner));
    }

    async function refresh() {
      if (!active()) return;
      if (busy) {
        queued = true;
        return;
      }
      readBrowser();
      if (!navigator.onLine) return;
      busy = true;
      try {
        const session = sessionSchema.parse(
          await campaignRequest("/api/session.json", undefined, AbortSignal.timeout(5000)),
        );
        if (!active()) return;
        if (session.userId !== currentOwner) setLibrary([]);
        currentOwner = session.signedIn ? session.userId : undefined;
        if (initialOwner && currentOwner !== initialOwner) {
          window.location.replace("/");
          return;
        }
        setOwnerId(currentOwner);
        setAccount(session.user);
        setAccountAvailable(session.available);
        readBrowser();
        setSessionKnown(true);
        if (!currentOwner) {
          setMessage("");
          return;
        }
        const issue = await syncBrowserCharacters(currentOwner);
        const draftIssue = await syncOtherCharacterDrafts(currentOwner, activePath);
        const { characters, viewerId } = librarySchema
          .extend({ viewerId: z.string() })
          .parse(await campaignRequest("/api/characters", undefined, AbortSignal.timeout(5000)));
        if (viewerId !== currentOwner) {
          queued = true;
          return;
        }
        if (active()) {
          setLibrary(characters);
          setMessage(issue || draftIssue);
          readBrowser();
        }
      } catch (cause) {
        if (active() && currentOwner) {
          setMessage(cause instanceof Error ? cause.message : "Could not load characters.");
        }
      } finally {
        busy = false;
        if (queued) {
          queued = false;
          void refresh();
        }
      }
    }

    function browserChanged() {
      readBrowser();
      if (!busy) void refresh();
    }
    function update() {
      void refresh();
    }
    function retryPending() {
      if (
        currentOwner &&
        (browserCharacters(currentOwner).some((entry) => entry.pending) ||
          hasOtherCharacterDrafts(currentOwner, activePath))
      )
        update();
    }

    const events = [
      "online",
      "focus",
      "storage",
      "character-session-change",
      "character-library-change",
    ];
    for (const event of events) window.addEventListener(event, update);
    window.addEventListener("browser-character-change", browserChanged);
    const retry = window.setInterval(retryPending, 10000);
    update();
    return () => {
      lifetime.abort();
      for (const event of events) window.removeEventListener(event, update);
      window.removeEventListener("browser-character-change", browserChanged);
      window.clearInterval(retry);
    };
  }, [initialOwner, activePath]);

  return { ownerId, account, accountAvailable, sessionKnown, library, browser, message };
}

export function clearCachedCharacters(ownerId: string) {
  clearAccountDrafts(ownerId);
  const recent = "dnd-character-manager.current-browser-character";
  for (const entry of browserCharacters(ownerId)) {
    if (entry.ownerId !== ownerId) continue;
    if (localStorage.getItem(recent) === entry.key) {
      localStorage.removeItem(recent);
      localStorage.removeItem("dnd-character-manager.document.v1");
    }
    localStorage.removeItem(browserPrefix + entry.key);
  }
}
