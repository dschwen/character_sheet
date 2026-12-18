// The site cannot read the package directory, so this lists the files that describe its sheet.
import base from "./base.json" with { type: "json" };
import recovery from "./recovery.json" with { type: "json" };
import conditions from "./conditions.json" with { type: "json" };
import frame from "./frame.json" with { type: "json" };
import inventory from "./inventory.json" with { type: "json" };
import equipment from "./equipment.json" with { type: "json" };
import overview from "./overview.json" with { type: "json" };
import views from "./views.json" with { type: "json" };

export default {
  views,
  program: { ...frame, parts: [base, overview, equipment, inventory, conditions, recovery] },
};
