// The site cannot read the package directory, so this lists what the package installs.
import releases from "./releases.json" with { type: "json" };
import presentation from "./presentation.json" with { type: "json" };
import creation from "./creation.json" with { type: "json" };
import spells from "./spells.json" with { type: "json" };
import sheetFile from "./sheet.json" with { type: "json" };
import campaign from "./campaign.json" with { type: "json" };
import rules from "./rules/index.mjs";
import sheet from "./sheet/index.mjs";
import forms from "./creation/index.mjs";

// The former engine still reads these files for campaign play and server checks.
const files = {
  "creation.json": creation,
  "spells.json": spells,
  "sheet.json": sheetFile,
  "campaign.json": campaign,
};
// The sheet program draws every panel; this frame only gives the line under the name.
const sheetDefinition = {
  schemaVersion: 1,
  facts: {},
  resources: {},
  actions: {},
  summary: { ...sheetFile.sheet.summary, readouts: [] },
  panels: [
    { id: "identity", title: "Character", blocks: [{ type: "text", text: "{build.className}" }] },
  ],
};

export default {
  releases,
  presentation,
  rules,
  sheet,
  creation: forms,
  sheetDefinition,
  campaign,
  files,
};
