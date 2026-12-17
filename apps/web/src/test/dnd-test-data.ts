import type { CharacterDocument } from "../../../../packages/rules-core/src/test/dnd/character.js";
import type { LoadedRulesPackage } from "@dnd/rules-api";
import { loadWebData, type FixtureOption } from "../lib/server-data";

let data: ReturnType<typeof loadWebData> | undefined;
export function loadDndData(): {
  rulesPackage: LoadedRulesPackage;
  fixtures: (Omit<FixtureOption, "character"> & { character: CharacterDocument })[];
} {
  data ??= loadWebData();
  const { rulesPackages, fixtures } = data;
  const rulesPackage = rulesPackages.dnd5e;
  if (!rulesPackage) throw new Error("The D&D package is not installed.");
  return {
    rulesPackage: structuredClone(rulesPackage),
    fixtures: structuredClone(
      fixtures.filter(({ character }) => character.system === "dnd5e"),
    ) as (FixtureOption & { character: CharacterDocument })[],
  };
}
