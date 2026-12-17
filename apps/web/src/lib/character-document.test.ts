import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { characterDocumentShape } from "../../../../packages/system-workflows/character-document.mjs";
import { initPersonalCharacters } from "../../scripts/campaign-characters.mjs";
import { loadCampaignSystems, parseRulesCharacter } from "../../scripts/campaign-rules.mjs";
import { defaultBuild, makeDc20Character } from "../test/dc20-rules.mjs";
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
      [{ ...rook, build: { ...rook.build, level: 40 } }, "Choose a level 1 character."],
      [{ ...rook, state: { ...rook.state, action: 1.5 } }, "Action points is outside"],
      [{ ...rook, state: { ...rook.state, mana: [1] } }, "Mana points is outside"],
      [{ ...rook, state: { ...rook.state, extra: true } }, "Unknown character resource."],
      [{ ...rook, state: null }, "Supply the character’s resource values."],
      [{ ...rook, state: {} }, "Health is outside"],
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

  it("moves older timestamps into storage once without changing either server revision", () => {
    const db = new DatabaseSync(":memory:");
    try {
      const createdAt = "2026-01-02T01:02:03.000Z";
      const updatedAt = "2026-02-01T01:02:03.000Z";
      const tables = ["characters", "personal_characters"];
      for (const table of tables) {
        db.exec(`CREATE TABLE ${table}(id TEXT PRIMARY KEY, document TEXT, revision INTEGER)`);
        const insert = db.prepare(`INSERT INTO ${table} VALUES (?,?,?)`);
        insert.run(
          "old",
          JSON.stringify({ id: "old", metadata: { createdAt, updatedAt, revision: 99 } }),
          4,
        );
        insert.run("new", JSON.stringify(document), 2);
      }
      initPersonalCharacters(db);
      initPersonalCharacters(db);
      for (const table of tables) {
        const read = db.prepare(`SELECT * FROM ${table} WHERE id=?`);
        expect(read.get("old")).toMatchObject({
          created_at: createdAt,
          updated_at: updatedAt,
          revision: 4,
          document: '{"id":"old"}',
        });
        expect(read.get("new")).toMatchObject({
          revision: 2,
          document: JSON.stringify(document),
          created_at: expect.any(String) as unknown,
          updated_at: expect.any(String) as unknown,
        });
        db.exec(`UPDATE ${table} SET revision=revision+1 WHERE id='old'`);
        const updated = read.get("old");
        expect(updated).toMatchObject({ created_at: createdAt, revision: 5 });
        expect(updated?.updated_at).not.toBe(updatedAt);
      }
    } finally {
      db.close();
    }
  });
});
