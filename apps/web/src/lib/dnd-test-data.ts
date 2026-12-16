// The D&D package and fixtures, for tests that exercise D&D through the web app's modules.
import type { LoadedRulesPackage } from "@dnd/rules-api";
import { loadWebData, type FixtureOption } from "./server-data";

export function loadDndData(): { rulesPackage: LoadedRulesPackage; fixtures: FixtureOption[] } {
  const { rulesPackages, fixtures } = loadWebData();
  const rulesPackage = rulesPackages.dnd5e;
  if (!rulesPackage) throw new Error("The D&D package is not installed.");
  return { rulesPackage, fixtures };
}
