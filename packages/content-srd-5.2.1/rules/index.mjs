// The site cannot read the package directory, so this lists the files that describe its rules.
import familiarStatBlocks from "../familiar-stat-blocks.json" with { type: "json" };
import multiclassing from "../multiclassing.json" with { type: "json" };
import actions from "./actions.json" with { type: "json" };
import attacks from "./attacks.json" with { type: "json" };
import base from "./base.json" with { type: "json" };
import character from "./character.json" with { type: "json" };
import choices from "./choices.json" with { type: "json" };
import effects from "./effects.json" with { type: "json" };
import equipment from "./equipment.json" with { type: "json" };
import evaluation from "./evaluation.json" with { type: "json" };
import features from "./features.json" with { type: "json" };
import forms from "./forms.json" with { type: "json" };
import grappling from "./grappling.json" with { type: "json" };
import inventory from "./inventory.json" with { type: "json" };
import items from "./items.json" with { type: "json" };
import movement from "./movement.json" with { type: "json" };
import origins from "./origins.json" with { type: "json" };
import playState from "./play-state.json" with { type: "json" };
import preparation from "./preparation.json" with { type: "json" };
import progression from "./progression.json" with { type: "json" };
import records from "./records.json" with { type: "json" };
import rest from "./rest.json" with { type: "json" };
import rolls from "./rolls.json" with { type: "json" };
import species from "./species.json" with { type: "json" };
import spellcasting from "./spellcasting.json" with { type: "json" };
import spells from "./spells.json" with { type: "json" };
import weapons from "./weapons.json" with { type: "json" };

export default {
  parts: [
    { definitions: { familiarStatBlocks, multiclassing } },
    base,
    actions,
    attacks,
    character,
    choices,
    effects,
    equipment,
    evaluation,
    features,
    forms,
    grappling,
    inventory,
    items,
    movement,
    origins,
    playState,
    preparation,
    progression,
    records,
    rest,
    rolls,
    species,
    spellcasting,
    spells,
    weapons,
  ],
};
