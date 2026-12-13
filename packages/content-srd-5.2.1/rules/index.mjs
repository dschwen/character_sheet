// The site cannot read the package directory, so this lists the files that describe its rules.
import actions from "./actions.json" with { type: "json" };
import base from "./base.json" with { type: "json" };
import playState from "./play-state.json" with { type: "json" };
import rest from "./rest.json" with { type: "json" };

export default { parts: [base, actions, playState, rest] };
