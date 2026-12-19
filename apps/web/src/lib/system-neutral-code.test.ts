import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("installed packages", () => {
  it("keeps data-defined systems out of shared code", () => {
    const named = [
      "apps/cli/src",
      "packages/rules-api/src",
      "packages/rules-core/src",
      "packages/system-workflows",
      "apps/web/scripts",
      "apps/web/src",
    ].flatMap((directory) => {
      const root = new URL(`../../../../${directory}/`, import.meta.url);
      return (
        readdirSync(root, { recursive: true, encoding: "utf8" })
          // Tests and their helpers may name the systems they test.
          .filter((file) => /\.(mjs|tsx?)$/.test(file) && !file.endsWith(".test.ts"))
          .filter((file) => !file.startsWith("test/"))
          .filter((file) =>
            /gumshoe|dc20|dnd5e|srd521|@dnd\/character-model|requireDnd|isSystemCharacter|\bloadout\b|\babilityScores\b|\bpreparedSpells\b|\bcurrentHitPoints\b|\bactiveEffectIds\b|\bclassId\b|\blearnedSpells\b|\bcharacter\.(?:build|state)(?:\.|\[)|\.\.\.character\.state\b/i.test(
              file + " " + readFileSync(new URL(file, root), "utf8"),
            ),
          )
          .map((file) => `${directory}/${file}`)
          .sort()
      );
    });
    expect(named).toEqual([
      // The list of installed packages.
      "apps/web/src/lib/installed-packages.mjs",
    ]);
  });
});
