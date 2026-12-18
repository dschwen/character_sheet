import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { characterDocumentShape } from "../../../../packages/system-workflows/character-document.mjs";
import { initPersonalCharacters } from "../../scripts/campaign-characters.mjs";
import { loadCampaignSystems, parseRulesCharacter } from "../../scripts/campaign-rules.mjs";
import { defaultBuild, makeDc20Character } from "../test/dc20-rules.mjs";
import fighter from "../../../../packages/test-fixtures/characters/fighter-1.json";
import wizard from "../../../../packages/test-fixtures/characters/wizard-5.json";
import { loadRulesPackages } from "./server-data";
import { readStoredCharacter, storedCharacterSchema } from "./stored-character";

describe("shared character documents", () => {
  const shape = characterDocumentShape({ systemId: "example", edition: "one", schemaVersion: "1" });
  const document = {
    id: "sample",
    name: "Sample",
    system: "example",
    edition: "one",
    schemaVersion: "1",
    build: ["a", { enabled: true, modifier: 1.5 }],
    state: { effects: [{ id: "glow", turns: null }], slots: [1, 2] },
  };

  it("leaves the structure of JSON build and state values to the installed package", () => {
    expect(shape.parse(document)).toEqual(document);
    for (const value of [true, null, "ready", 1.5, [], {}]) {
      const input = { ...document, build: value, state: value };
      expect(shape.parse(input)).toEqual(input);
    }
    for (const invalid of [undefined, Infinity, BigInt(4), { nested: [undefined] }])
      expect(shape.safeParse({ ...document, state: invalid }).success).toBe(false);
    expect(shape.safeParse({ ...document, metadata: { revision: 1 } }).success).toBe(false);
    expect(shape.safeParse({ ...document, edition: "other" }).success).toBe(false);
  });

  it("uses the same package checks for a local import and a server save", () => {
    const packages = loadRulesPackages();
    const rules = loadCampaignSystems().dc20;
    const rook = makeDc20Character("Rook", defaultBuild);
    expect(readStoredCharacter(rook, packages)).toEqual(rook);
    for (const [input, message] of [
      [{ ...rook, build: { ...rook.build, level: 40 } }, "Choose a level 1 or 2 character."],
      [{ ...rook, state: { ...rook.state, action: 1.5 } }, "Action points is outside"],
      [{ ...rook, state: { ...rook.state, mana: [1] } }, "Mana points is outside"],
      [{ ...rook, state: { ...rook.state, extra: true } }, "Unknown character resource."],
      [{ ...rook, state: null }, "Supply the character’s resource values."],
      [{ ...rook, state: {} }, "Check inventory"],
      [{ ...rook, state: { loadout: rook.state.loadout } }, "Health is outside"],
      [
        {
          ...rook,
          state: {
            ...rook.state,
            loadout: { ...rook.state.loadout, held: ["longbow", "buckler"] },
          },
        },
        "Check inventory",
      ],
      [{ ...rook, build: [] }, "Choose a supported class."],
    ] as const) {
      expect(storedCharacterSchema.safeParse(input).success).toBe(true);
      expect(() => readStoredCharacter(input, packages)).toThrow(message);
      expect(() => parseRulesCharacter(rules, input)).toThrow(message);
      expect(() => parseRulesCharacter(rules, input)).toThrow(
        expect.objectContaining({ status: 422 }),
      );
    }
  });

  it("checks D&D shapes and cross-field rules on both import and save", () => {
    const packages = loadRulesPackages();
    const rules = loadCampaignSystems().dnd5e;
    expect(readStoredCharacter(fighter, packages)).toEqual(fighter);
    const { build, state } = fighter;
    const { loadout } = state;
    for (const input of [
      { ...fighter, loadout },
      { ...fighter, metadata: { revision: 1 } },
      { ...fighter, build: { ...build, abilityScores: { ...build.abilityScores, strength: 40 } } },
      { ...fighter, state: { ...state, exhaustion: -1 } },
      { ...fighter, state: { ...state, loadout: undefined } },
    ]) {
      expect(() => readStoredCharacter(input, packages)).toThrow();
      expect(() => parseRulesCharacter(rules, input)).toThrow(
        expect.objectContaining({ status: 400 }),
      );
    }
    for (const [input, message] of [
      [
        { ...fighter, build: { ...build, levels: [{ ...build.levels[0], characterLevel: 2 }] } },
        "contiguous",
      ],
      [
        {
          ...fighter,
          build: { ...build, levels: [{ ...build.levels[0], hitPointChoice: "rolled" }] },
        },
        "requires a roll",
      ],
      [
        {
          ...fighter,
          state: {
            ...state,
            loadout: { ...loadout, inventory: [...loadout.inventory, ...loadout.inventory] },
          },
        },
        "Inventory item IDs must be unique",
      ],
      [
        { ...fighter, state: { ...state, loadout: { ...loadout, equippedItemIds: ["unknown"] } } },
        "reference inventory",
      ],
      [
        {
          ...fighter,
          state: {
            ...state,
            loadout: {
              ...loadout,
              selectedWeaponMasteryIds: [
                ...loadout.selectedWeaponMasteryIds,
                ...loadout.selectedWeaponMasteryIds,
              ],
            },
          },
        },
        "Mastery IDs must be unique",
      ],
    ] as const) {
      expect(() => readStoredCharacter(input, packages)).toThrow(message);
      expect(() => parseRulesCharacter(rules, input)).toThrow(message);
      expect(() => parseRulesCharacter(rules, input)).toThrow(
        expect.objectContaining({ status: 422 }),
      );
    }
  });

  it("allows a short, correctable preparation list while rejecting extra selections", () => {
    const rules = loadCampaignSystems().dnd5e;
    const character = structuredClone(wizard);
    const prepared = character.state.loadout.preparedSpells["srd521.class.wizard"];
    const last = prepared.pop();
    expect(parseRulesCharacter(rules, character).evaluation.validations).toContainEqual(
      expect.objectContaining({ code: "PREPARED_SPELL_COUNT", severity: "warning" }),
    );
    const extra = character.build.learnedSpells["srd521.class.wizard"].find(
      (id) => !prepared.includes(id) && id !== last,
    );
    if (!last || !extra) throw new Error("Missing fixture spells");
    prepared.push(last, extra);
    expect(() => parseRulesCharacter(rules, character)).toThrow("requires 9 prepared spells");
  });

  it("records timestamps independently of the character document and revision", () => {
    const db = new DatabaseSync(":memory:");
    try {
      const tables = ["characters", "personal_characters"];
      for (const table of tables) {
        db.exec(`CREATE TABLE ${table}(id TEXT PRIMARY KEY, document TEXT, revision INTEGER)`);
        const insert = db.prepare(`INSERT INTO ${table} VALUES (?,?,?)`);
        insert.run("new", JSON.stringify(document), 2);
      }
      initPersonalCharacters(db);
      initPersonalCharacters(db);
      for (const table of tables) {
        const read = db.prepare(`SELECT * FROM ${table} WHERE id=?`);
        expect(read.get("new")).toMatchObject({
          revision: 2,
          document: JSON.stringify(document),
          created_at: expect.any(String) as unknown,
          updated_at: expect.any(String) as unknown,
        });
        const created = read.get("new")?.created_at;
        db.exec(`UPDATE ${table} SET updated_at='old' WHERE id='new'`);
        db.exec(`UPDATE ${table} SET revision=revision+1 WHERE id='new'`);
        const updated = read.get("new");
        expect(updated).toMatchObject({ created_at: created, revision: 3 });
        expect(updated?.updated_at).not.toBe("old");
      }
    } finally {
      db.close();
    }
  });
});
