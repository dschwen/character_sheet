// The site cannot read the package directory, so this lists the files that describe its forms.
import multiclassing from "../multiclassing.json" with { type: "json" };
import catalog from "./catalog.json" with { type: "json" };
import rules from "./rules.json" with { type: "json" };
import fields from "./fields.json" with { type: "json" };
import actions from "./actions.json" with { type: "json" };
import create from "./create.json" with { type: "json" };
import advance from "./advance.json" with { type: "json" };
import prepare from "./prepare.json" with { type: "json" };
import tools from "./tools.json" with { type: "json" };

export default {
  definitions: {
    multiclassing,
    ...catalog,
    ...rules,
    ...fields,
    ...advance.definitions,
    ...tools.definitions,
    ...prepare.definitions,
  },
  actions: { ...actions, ...tools.actions, ...prepare.actions },
  forms: { create, advance: advance.form, recordTools: tools.form, prepareSpells: prepare.form },
};
