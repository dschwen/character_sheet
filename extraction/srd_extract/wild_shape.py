"""Known Beast forms, the assumed form, and the action of the Druid's Wild Shape."""

from __future__ import annotations

import re
from typing import Any

from srd_extract.action_rolls import action_rule, ref, require_phrases

CLASS_ID = "srd521.class.druid"
FEATURE_ID = "srd521.class-feature.druid.wild-shape"
RESOURCE_ID = "srd521.resource.druid.wild-shape"
CHOICE_ID = "srd521.choice.druid.known-forms"
STATUS_ID = "srd521.status.feature.wild-shape"
# The Beast Shapes table: Druid level, known forms, maximum Challenge Rating, Fly Speed allowed.
BEAST_SHAPES = ((2, 4, 0.25, False), (4, 6, 0.5, False), (8, 8, 1.0, True))
RECOMMENDED = ("Rat", "Riding Horse", "Spider", "Wolf")
MAXIMUM_LEVEL = 20


def _require_source(feature: dict[str, Any]) -> None:
    require_phrases(
        feature["name"],
        feature["bodyNodes"],
        [
            "As a Bonus Action, you shape-shift into a Beast form",
            "a number of hours equal to half your Druid level or until you use Wild Shape again, "
            "have the Incapacitated condition, or die",
            "leave the form early as a Bonus Action",
            "You know four Beast forms",
            "maximum Challenge Rating of 1/4 and that lack a Fly Speed",
            "The Rat, Riding Horse, Spider, and Wolf are recommended",
            "Whenever you finish a Long Rest, you can replace one of your known forms",
            "starting at level 8, you can adopt a form that has a Fly Speed",
            "a number of Temporary Hit Points equal to your Druid level",
            "Intelligence, Wisdom, and Charisma scores; class features; languages; and feats",
            "If a skill or saving throw modifier in the Beast’s stat block is higher than yours, "
            "use the one in the stat block",
            "You can’t cast spells",
        ],
    )
    table = " ".join(
        node["normalizedText"] for node in feature["bodyNodes"] if node["kind"] == "TableNode"
    )
    rows = re.findall(r"(\d+) (\d+) (1/4|1/2|1) (No|Yes)", table)
    expected = [
        (
            str(level),
            str(count),
            {0.25: "1/4", 0.5: "1/2", 1.0: "1"}[rating],
            "Yes" if fly else "No",
        )
        for level, count, rating, fly in BEAST_SHAPES
    ]
    if rows != expected:
        raise ValueError(f"The Beast Shapes table does not match: {table!r}")


def minimum_level(creature: dict[str, Any]) -> int | None:
    """The first Druid level that can assume a creature, or None for a creature that is no Beast."""
    body = creature["body"]
    if body["creatureType"] != "beast" or body["isSwarm"]:
        return None
    for level, _, rating, may_fly in BEAST_SHAPES:
        if body["challengeRating"] <= rating and (may_fly or "fly" not in body["speeds"]):
            return level
    return None


def known_forms_choice(feature: dict[str, Any], entities: list[dict[str, Any]]) -> dict[str, Any]:
    """The choice of known forms, which grows with the Druid and changes after a Long Rest."""
    _require_source(feature)
    levels = {
        entity["id"]: level
        for entity in sorted(
            (entity for entity in entities if entity["kind"] == "creature"),
            key=lambda entity: str(entity["name"]["en"]),
        )
        if (level := minimum_level(entity)) is not None
    }
    names = {entity["name"]["en"]: entity["id"] for entity in entities if entity["id"] in levels}
    if any(name not in names for name in RECOMMENDED):
        raise ValueError("Generate the animals first: a recommended form is missing")
    counts = {
        str(level): next(count for start, count, _, _ in reversed(BEAST_SHAPES) if level >= start)
        for level in range(BEAST_SHAPES[0][0], MAXIMUM_LEVEL + 1)
    }
    return {
        "id": CHOICE_ID,
        "level": BEAST_SHAPES[0][0],
        "minimum": BEAST_SHAPES[0][1],
        "maximum": BEAST_SHAPES[-1][1],
        "countByLevel": counts,
        "changeOn": ["level-up"],
        "replacementMaximum": 0,
        "restChange": {"event": "long-rest", "replacementMaximum": 1},
        "defaultOptionIds": [names[name] for name in RECOMMENDED],
        "optionMinimumLevels": levels,
        "options": list(levels),
    }


def wild_shape_status(feature: dict[str, Any], review: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": STATUS_ID,
        "kind": "status",
        "name": {"en": "Wild Shape"},
        "tags": ["status", "druid"],
        "source": feature["source"],
        "body": {
            "concentration": False,
            "description": (
                "You have the form of a Beast that you know. The form lasts for a number of hours "
                "equal to half your Druid level, or until you use Wild Shape again, have the "
                "Incapacitated condition, or die. You can leave it early as a Bonus Action."
            ),
            "duration": "Half your Druid level in hours",
            "assumesFormFrom": CHOICE_ID,
            "keepsAbilities": ["intelligence", "wisdom", "charisma"],
            "endsWithConditionIds": ["srd521.condition.incapacitated"],
            "endsOnLongRest": True,
            "preventsSpellcasting": True,
        },
        "rules": [],
        "review": review,
    }


def wild_shape_action(feature: dict[str, Any]) -> dict[str, Any]:
    """Assume a known form: spend a use, gain Temporary Hit Points, and start the status."""
    _require_source(feature)
    return action_rule(
        "wild-shape",
        "bonus-action",
        resource_id=RESOURCE_ID,
        automation_level="state-automated",
        activatesEffectId=STATUS_ID,
        effectSelectionFrom=CHOICE_ID,
        effectLabel="Form",
        temporaryHitPoints=ref("classLevel.druid"),
        amount={
            "label": "Hours in the form",
            "value": {
                "kind": "floor",
                "value": {
                    "kind": "multiply",
                    "args": [ref("classLevel.druid"), {"kind": "literal", "value": 0.5}],
                },
            },
        },
    )
