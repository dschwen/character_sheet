import { useCallback, useState } from "react";
import type { z } from "zod";
import { boardSnapshot, type rosterPanels } from "../../../../packages/system-workflows/roster.mjs";
import { campaignRequest } from "../lib/campaign-api";
import { useCampaignUpdates } from "../lib/campaign-updates";
import { ActionIcon } from "./action-icon";

type Panels = z.infer<typeof rosterPanels>;
type Snapshot = z.infer<typeof boardSnapshot>;
type Entry = Snapshot["entries"][number];
interface Draft {
  revision: number;
  id?: string;
  title: string;
  text: string;
  published: boolean;
}

export function PartyCoverage({
  definition,
  characters,
}: {
  definition: NonNullable<Panels["coverage"]>;
  characters: { name: string; id: string }[];
}) {
  const [gaps, setGaps] = useState(false);
  const names = new Map(characters.map((c) => [c.id, c.name]));
  const { items } = definition;
  const covered = items.filter((item) => item.members.length > 0).length;
  const groups = Map.groupBy(
    items.filter((item) => !gaps || !item.members.length),
    (item) => item.group,
  );
  return (
    <details className="party-coverage">
      <summary>
        {definition.title}{" "}
        <span>
          {covered} / {items.length} covered
        </span>
      </summary>
      <p>{definition.help}</p>
      <label>
        <input
          type="checkbox"
          checked={gaps}
          onChange={(event) => {
            setGaps(event.target.checked);
          }}
        />
        Show gaps only
      </label>
      {groups.size === 0 && <p>All covered.</p>}
      {Array.from(groups, ([group, rows]) => (
        <section key={group}>
          <h4>{group}</h4>
          <dl>
            {rows.map((row) => (
              <div key={row.label} className={row.members.length ? "" : "missing"}>
                <dt>{row.label}</dt>
                <dd>
                  {row.members.length
                    ? row.members.map((id) => names.get(id)).join(", ")
                    : "Uncovered"}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </details>
  );
}

export function CampaignBoard({
  definition,
  campaignId,
  role,
  userId,
}: {
  definition: NonNullable<Panels["board"]>;
  campaignId: string;
  role: "gm" | "player";
  userId: string;
}) {
  const path = `/api/campaigns/${campaignId}/board/${role}`;
  const load = useCallback(
    async (signal: AbortSignal) =>
      boardSnapshot.parse(await campaignRequest(path, undefined, signal)),
    [path],
  );
  const { latest, connection } = useCampaignUpdates(path, -1, load);
  const [saved, setSaved] = useState<Snapshot>();
  const [draft, setDraft] = useState<Draft>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const board = saved && (!latest || latest.revision < saved.revision) ? saved : latest;
  const gm = role === "gm";
  const canEdit = gm && !!board && !busy && connection !== "offline";
  async function submit(revision: number, edit: object) {
    setBusy(true);
    setError("");
    try {
      setSaved(
        boardSnapshot.parse(
          await campaignRequest(path, { expectedViewer: userId, revision, edit }),
        ),
      );
      setDraft(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save. Check your connection.");
    } finally {
      setBusy(false);
    }
  }
  function begin(revision: number, entry?: Entry) {
    setError("");
    setDraft({ revision, title: "", text: "", published: false, ...entry });
  }
  if (connection === "unavailable") return <p role="status">Access changed. Refresh the roster.</p>;
  return (
    <section className="campaign-board" aria-label={definition.title}>
      <header>
        <h3>{definition.title}</h3>
        {gm && board && !draft && (
          <button
            type="button"
            className="button secondary compact"
            disabled={!canEdit}
            onClick={() => {
              begin(board.revision);
            }}
          >
            <ActionIcon name="plus" />
            {definition.add}
          </button>
        )}
      </header>
      {connection === "offline" && (
        <p role="status">Offline · Changes will appear after reconnecting.</p>
      )}
      {!board && connection !== "offline" && <p role="status">Loading…</p>}
      {error && <p role="alert">{error}</p>}
      {draft && gm && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const { revision, ...entry } = draft;
            void submit(revision, { action: "save", ...entry });
          }}
        >
          <label>
            {definition.entry} title
            <input
              required
              maxLength={100}
              disabled={busy}
              value={draft.title}
              onChange={(e) => {
                setDraft({ ...draft, title: e.target.value });
              }}
            />
          </label>
          <label>
            {definition.entry} details
            <textarea
              rows={4}
              required
              maxLength={2000}
              disabled={busy}
              value={draft.text}
              onChange={(e) => {
                setDraft({ ...draft, text: e.target.value });
              }}
            />
          </label>
          <label className="board-publish">
            <input
              type="checkbox"
              checked={draft.published}
              disabled={busy}
              onChange={(e) => {
                setDraft({ ...draft, published: e.target.checked });
              }}
            />
            Share with players
          </label>
          <small>
            {draft.published
              ? "All campaign members can read this entry."
              : "Only the current GM can read this entry. It stays with the campaign if the GM changes."}
          </small>
          <div className="character-row-actions">
            <button
              className="button primary compact"
              disabled={
                !canEdit ||
                !draft.title.trim() ||
                !draft.text.trim() ||
                draft.revision !== board.revision
              }
            >
              {draft.published ? "Save and share" : "Save for GM"}
            </button>
            <button
              type="button"
              className="button secondary compact"
              disabled={busy}
              onClick={() => {
                setDraft(undefined);
                setError("");
              }}
            >
              Cancel
            </button>
          </div>
          {draft.revision !== board?.revision && (
            <p role="alert">
              The board changed. Copy your text and reopen the editor to use the latest version.
            </p>
          )}
        </form>
      )}
      {board?.entries.length === 0 && !draft && <p>{definition.empty}</p>}
      {board?.entries.map((entry) => (
        <article key={entry.id}>
          <header>
            <h4>{entry.title}</h4>
            {gm && (
              <>
                <small>{entry.published ? "Shared" : "GM only"}</small>
                <div className="character-row-actions">
                  <button
                    type="button"
                    className="button secondary icon-button"
                    aria-label={`Edit ${entry.title}`}
                    title="Edit"
                    disabled={!canEdit || !!draft}
                    onClick={() => {
                      begin(board.revision, entry);
                    }}
                  >
                    <ActionIcon name="edit" />
                  </button>
                  <button
                    type="button"
                    className="button danger icon-button"
                    aria-label={`Delete ${entry.title}`}
                    title="Delete"
                    disabled={!canEdit || !!draft}
                    onClick={() => {
                      if (window.confirm(`Delete “${entry.title}”?`))
                        void submit(board.revision, { action: "delete", id: entry.id });
                    }}
                  >
                    <ActionIcon name="delete" />
                  </button>
                </div>
              </>
            )}
          </header>
          <p>{entry.text}</p>
        </article>
      ))}
    </section>
  );
}
