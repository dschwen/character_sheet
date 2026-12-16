// The site cannot read the package directory, so this lists what the package installs.
import releases from "./releases.json" with { type: "json" };
import presentation from "./presentation.json" with { type: "json" };
import sheetDefinition from "./sheet.json" with { type: "json" };
import targetedActions from "./targeted-actions.json" with { type: "json" };
import campaign from "./campaign.json" with { type: "json" };
import creation from "./creation/index.mjs";
import rules from "./rules/index.mjs";
import sheet from "./sheet/index.mjs";

export default {
  releases,
  presentation,
  rules,
  sheet,
  sheetDefinition,
  creation,
  targetedActions,
  campaign,
  // Characters are stored as `{system, edition, schemaVersion, id, name, build, state}`.
  document: { schemaVersion: "0.1.0" },
};
