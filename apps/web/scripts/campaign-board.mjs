import { randomUUID } from "node:crypto";
import { z } from "zod";
import { loadProgram } from "../../../packages/system-workflows/program.mjs";
import {
  rosterDefinition,
  rosterPanels,
  boardEntry,
  boardSnapshot,
} from "../../../packages/system-workflows/roster.mjs";
import { rulesEngineOf } from "../src/lib/system-packages.mjs";
import { RequestError } from "./campaign-errors.mjs";

// Only the presentation model leaves the server. A roster never includes board drafts.
export function loadRosterPanels(source, rulesPackage) {
  if (!source) return;
  const { coverage, board } = rosterDefinition.parse(source);
  const program =
    coverage &&
    loadProgram({
      definitions: coverage.definitions,
      inputs: ["characters"],
      functions: {
        rules: {
          read: (key, args = [], character) =>
            rulesEngineOf(rulesPackage).read(key, args, { character, packages: [rulesPackage] }),
        },
      },
    });
  return {
    board,
    render(db, campaignId) {
      if (!program) return { board };
      const characters = db
        .prepare("SELECT document FROM characters WHERE campaign_id=? ORDER BY name,id")
        .all(campaignId)
        .map((row) => JSON.parse(row.document));
      const items = program.read(program.bind({ characters }), "items");
      return rosterPanels.parse({ board, coverage: { ...coverage, items } });
    },
  };
}

const edit = z.discriminatedUnion("action", [
  boardEntry.omit({ id: true }).extend({ action: z.literal("save"), id: z.uuid().optional() }),
  z.object({ action: z.literal("delete"), id: z.uuid() }).strict(),
]);
const change = z
  .object({ expectedViewer: z.uuid(), revision: z.int().nonnegative(), edit })
  .strict();

function current(db, id) {
  return (
    db
      .prepare(
        "SELECT revision,public_revision AS shared,entries FROM campaign_boards WHERE campaign_id=?",
      )
      .get(id) ?? { revision: 0, shared: 0, entries: "[]" }
  );
}

export function readBoard(db, id, role) {
  const { revision, shared, entries } = current(db, id);
  const all = JSON.parse(entries);
  // Private edits do not even advance the players' revision counter.
  return boardSnapshot.parse(
    role === "gm"
      ? { revision, entries: all }
      : { revision: shared, entries: all.filter((entry) => entry.published) },
  );
}

// Called within the campaign transaction after active membership and viewer checks.
export function updateBoard(db, id, role, body) {
  if (role !== "gm") throw new RequestError(403, "Only the GM can change this board.");
  const parsed = change.safeParse(body);
  if (!parsed.success) throw new RequestError(400, "Check the entry title, text and visibility.");
  const before = current(db, id);
  if (parsed.data.revision !== before.revision)
    throw new RequestError(409, "The board changed. Review the latest entries before saving.");
  const entries = JSON.parse(before.entries);
  const input = parsed.data.edit;
  const index = entries.findIndex((entry) => entry.id === input.id);
  if (input.id && index === -1) throw new RequestError(404, "Entry not found.");
  const wasShared = entries[index]?.published === true;
  if (input.action === "delete") entries.splice(index, 1);
  else {
    const entry = {
      id: input.id ?? randomUUID(),
      title: input.title,
      text: input.text,
      published: input.published,
    };
    if (index === -1) entries.unshift(entry);
    else entries[index] = entry;
  }
  if (entries.length > 100) throw new RequestError(409, "This board already has 100 entries.");
  const publishedChange = wasShared || input.published === true;
  const revision = before.revision + 1;
  db.prepare(
    `INSERT INTO campaign_boards(campaign_id,revision,public_revision,entries) VALUES(?,?,?,?)
    ON CONFLICT(campaign_id) DO UPDATE SET revision=excluded.revision,
    public_revision=excluded.public_revision,entries=excluded.entries`,
  ).run(id, revision, before.shared + Number(publishedChange), JSON.stringify(entries));
  return { publishedChange, snapshot: { revision, entries } };
}
