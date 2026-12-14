// The site cannot read the package directory, so this lists the files that describe its sheet.
import catalog from "../creation/catalog.json" with { type: "json" };
import actions from "./actions.json" with { type: "json" };
import attacks from "./attacks.json" with { type: "json" };
import base from "./base.json" with { type: "json" };
import casting from "./casting.json" with { type: "json" };
import details from "./details.json" with { type: "json" };
import extraDamage from "./extra-damage.json" with { type: "json" };
import familiar from "./familiar.json" with { type: "json" };
import forms from "./forms.json" with { type: "json" };
import frame from "./frame.json" with { type: "json" };
import grapple from "./grapple.json" with { type: "json" };
import health from "./health.json" with { type: "json" };
import inventory from "./inventory.json" with { type: "json" };
import items from "./items.json" with { type: "json" };
import overview from "./overview.json" with { type: "json" };
import responses from "./responses.json" with { type: "json" };
import rest from "./rest.json" with { type: "json" };
import spells from "./spells.json" with { type: "json" };
import status from "./status.json" with { type: "json" };
import views from "./views.json" with { type: "json" };

export default {
  views,
  program: {
    ...frame,
    parts: [
      { definitions: catalog },
      base,
      overview,
      casting,
      details,
      forms,
      health,
      status,
      rest,
      actions,
      responses,
      extraDamage,
      attacks,
      grapple,
      spells,
      inventory,
      items,
      familiar,
    ],
  },
};
