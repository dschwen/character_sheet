// The site cannot read the package directory, so this lists the files that describe its sheet.
import catalog from "../creation/catalog.json" with { type: "json" };
import base from "./base.json" with { type: "json" };
import details from "./details.json" with { type: "json" };
import frame from "./frame.json" with { type: "json" };
import overview from "./overview.json" with { type: "json" };
import views from "./views.json" with { type: "json" };

export default {
  views,
  program: { ...frame, parts: [{ definitions: catalog }, base, overview, details] },
};
