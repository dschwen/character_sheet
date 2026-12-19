import roster from "./roster.json" with { type: "json" };
import releases from "./releases.json" with { type: "json" };
import document from "./document.json" with { type: "json" };
import presentation from "./presentation.json" with { type: "json" };
import campaign from "./campaign.json" with { type: "json" };
import rules_catalog from "./rules/catalog.json" with { type: "json" };
import rules_character from "./rules/character.json" with { type: "json" };
import rules_play from "./rules/play.json" with { type: "json" };
import creation_fields from "./creation/fields.json" with { type: "json" };
import creation_actions from "./creation/actions.json" with { type: "json" };
import creation_forms from "./creation/forms.json" with { type: "json" };
import sheet_frame from "./sheet/frame.json" with { type: "json" };
import sheet_views from "./sheet/views.json" with { type: "json" };
import sheet_play from "./sheet/play.json" with { type: "json" };

export default {
  releases,
  roster,
  document,
  presentation,
  campaign,
  targetedActions: [],
  rules: { parts: [rules_catalog, rules_character, rules_play] },
  creation: { definitions: creation_fields, actions: creation_actions, forms: creation_forms },
  sheet: { views: sheet_views, program: { ...sheet_frame, parts: [sheet_play] } },
};
