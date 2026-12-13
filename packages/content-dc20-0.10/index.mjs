// The static site cannot read the package directory, so this lists every file a release names.
import releases from "./releases.json" with { type: "json" };
import presentation from "./presentation.json" with { type: "json" };
import creation from "./creation.json" with { type: "json" };
import spells from "./spells.json" with { type: "json" };
import sheet from "./sheet.json" with { type: "json" };
import campaign from "./campaign.json" with { type: "json" };

export default {
  releases,
  presentation,
  files: {
    "creation.json": creation,
    "spells.json": spells,
    "sheet.json": sheet,
    "campaign.json": campaign,
  },
};
