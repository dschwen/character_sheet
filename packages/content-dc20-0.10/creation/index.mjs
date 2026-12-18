// The site cannot read the package directory, so this lists the files that describe its forms.
import fields from "./fields.json" with { type: "json" };
import actions from "./actions.json" with { type: "json" };
import create from "./create.json" with { type: "json" };
import advance from "./advance.json" with { type: "json" };
import edit from "./edit.json" with { type: "json" };

export default { definitions: fields, actions, forms: { create, edit, advance } };
