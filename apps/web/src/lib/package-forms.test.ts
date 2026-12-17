import { describe, expect, it } from "vitest";
import {
  clericId,
  characterBuilderCatalog,
  defaultBuilderDraft,
  wizardId,
} from "../test/dnd-forms";
import { packageForms } from "./package-forms";
import { loadDndData } from "../test/dnd-test-data";

const { rulesPackage } = loadDndData();
const form = packageForms(rulesPackage).form("create");
const catalog = characterBuilderCatalog(rulesPackage);

describe("D&D creation form", () => {
  it("keeps a Cleric's prepared spells when a cantrip changes", () => {
    const draft = defaultBuilderDraft(clericId, catalog, 3, "Keeper");
    expect(draft.preparedSpellIds.length).toBeGreaterThan(0);
    const cantrips = draft.learnedSpellIds.slice(1);
    const next = form.act({ ...draft }, "chooseLearnedSpells", {
      value: cantrips,
      args: ["cantrips"],
    });
    expect(next.learnedSpellIds).toEqual(cantrips);
    expect(next.preparedSpellIds).toEqual(draft.preparedSpellIds);
  });

  it("unprepares a spell that leaves a Wizard's spellbook", () => {
    const draft = defaultBuilderDraft(wizardId, catalog, 3, "Scribe");
    const [removed] = draft.preparedSpellIds;
    const cantrips = new Set(
      catalog.classes[wizardId].spellcasting?.spells.flatMap(({ id, level }) =>
        level === 0 ? [id] : [],
      ),
    );
    const book = draft.learnedSpellIds.filter((id) => id !== removed && !cantrips.has(id));
    const next = form.act({ ...draft }, "chooseLearnedSpells", {
      value: book,
      args: ["spellbook"],
    });
    expect(next.preparedSpellIds).toEqual(draft.preparedSpellIds.slice(1));
  });
});
