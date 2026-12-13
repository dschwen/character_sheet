// The site cannot read the package directory, so this lists the files that describe its rules.
import familiarStatBlocks from "../familiar-stat-blocks.json" with { type: "json" };
import actions from "./actions.json" with { type: "json" };
import base from "./base.json" with { type: "json" };
import inventory from "./inventory.json" with { type: "json" };
import items from "./items.json" with { type: "json" };
import playState from "./play-state.json" with { type: "json" };
import rest from "./rest.json" with { type: "json" };
import spells from "./spells.json" with { type: "json" };

export default {
  parts: [
    { definitions: { familiarStatBlocks } },
    base,
    actions,
    inventory,
    items,
    playState,
    rest,
    spells,
  ],
};
