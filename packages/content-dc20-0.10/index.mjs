// The static site cannot read the package directory, so this lists every file a release names.
import releases from "./releases.json" with { type: "json" };
import presentation from "./presentation.json" with { type: "json" };
import creation from "./creation.json" with { type: "json" };
import sheet from "./sheet.json" with { type: "json" };
import classProfiles from "./class-profiles.json" with { type: "json" };
import encounter from "./encounter.json" with { type: "json" };
import initiativeBenefits from "./initiative-benefits.json" with { type: "json" };
import delayedInitiative from "./delayed-initiative.json" with { type: "json" };
import targetedActions from "./targeted-actions.json" with { type: "json" };
import massHeal from "./mass-heal.json" with { type: "json" };
import spellLoadouts from "./spell-loadouts.json" with { type: "json" };
import startingEquipment from "./starting-equipment.json" with { type: "json" };
import clericOrder from "./cleric-order.json" with { type: "json" };
import spellTags from "./spell-tags.json" with { type: "json" };
import corrections from "./corrections.json" with { type: "json" };

export default {
  releases,
  presentation,
  files: {
    "creation.json": creation,
    "sheet.json": sheet,
    "class-profiles.json": classProfiles,
    "encounter.json": encounter,
    "initiative-benefits.json": initiativeBenefits,
    "delayed-initiative.json": delayedInitiative,
    "targeted-actions.json": targetedActions,
    "mass-heal.json": massHeal,
    "spell-loadouts.json": spellLoadouts,
    "starting-equipment.json": startingEquipment,
    "cleric-order.json": clericOrder,
    "spell-tags.json": spellTags,
    "corrections.json": corrections,
  },
};
