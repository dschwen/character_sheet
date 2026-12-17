import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("installed packages", () => {
  it("keeps data-defined systems out of shared code", () => {
    const named = ["packages/system-workflows", "apps/web/scripts", "apps/web/src"].flatMap(
      (directory) => {
        const root = new URL(`../../../../${directory}/`, import.meta.url);
        return (
          readdirSync(root, { recursive: true, encoding: "utf8" })
            // Tests and their helpers may name the systems they test.
            .filter((file) => /\.(mjs|tsx?)$/.test(file) && !file.endsWith(".test.ts"))
            .filter((file) => !file.startsWith("test/"))
            .filter((file) => /dc20/i.test(file + readFileSync(new URL(file, root), "utf8")))
            .map((file) => `${directory}/${file}`)
            .sort()
        );
      },
    );
    expect(named).toEqual([
      // The old address of the sheet page.
      "apps/web/src/app/dc20-sheet/page.tsx",
      // The list of installed packages.
      "apps/web/src/lib/system-packages.mjs",
    ]);
  });
});
