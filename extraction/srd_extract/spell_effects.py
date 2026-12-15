"""Annotate what a lasting spell tracks while it runs, read from its pinned description.

Every spell whose duration is not instantaneous shows a card on the sheet while it lasts. The
entries here add what the card counts and rolls, such as the duplicates of Mirror Image.
"""

from __future__ import annotations

import argparse
from copy import deepcopy
from pathlib import Path
from typing import Any

from srd_extract.io import read_json, write_json

# Spell name: (phrases that the description must contain, the ongoing effect).
SPELL_EFFECTS: dict[str, tuple[tuple[str, ...], dict[str, Any]]] = {
    "mirror-image": (
        (
            "Three illusory duplicates of yourself appear in your space",
            "Each time a creature hits you with an attack roll during the spell’s duration, roll "
            "a d6 for each of your remaining duplicates",
            "If any of the d6s rolls a 3 or higher, one of the duplicates is hit instead of you, "
            "and the duplicate is destroyed",
            "The spell ends when all three duplicates are destroyed",
            "has the Blinded condition, Blindsight, or Truesight",
        ),
        {
            "counters": [{"id": "duplicates", "label": "Duplicates", "initial": 3}],
            "rolls": [
                {
                    "id": "attack-hits",
                    "label": "A creature hits you",
                    "diceSize": 6,
                    "diceCountFromCounter": "duplicates",
                    "successAtLeast": 3,
                    "onSuccess": {"decrement": "duplicates"},
                    "successText": "A duplicate is hit instead of you and is destroyed.",
                    "failureText": "The attack hits you.",
                }
            ],
            "endsWhenCounterIsZero": "duplicates",
            "notes": [
                "Attackers that are Blinded or have Blindsight or Truesight aren't fooled: "
                "don't roll for them."
            ],
        },
    ),
}


def ongoing_effect(name: str, description: str) -> dict[str, Any] | None:
    """The tracked effect of the spell, or None; stops when its description no longer matches."""
    found = SPELL_EFFECTS.get(name)
    if found is None:
        return None
    phrases, effect = found
    for phrase in phrases:
        if phrase not in description:
            raise ValueError(f"{name} description is missing: {phrase}")
    return deepcopy(effect)


def annotate_spell_effects(entities: list[dict[str, Any]]) -> list[dict[str, Any]]:
    result = deepcopy(entities)
    for entity in result:
        if entity["kind"] != "spell":
            continue
        body = entity["body"]
        effect = ongoing_effect(entity["id"].removeprefix("srd521.spell."), body["description"])
        if effect is not None:
            body["ongoingEffect"] = effect
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path)
    options = parser.parse_args()
    for path in [
        options.output / "entities.json",
        *sorted((options.output / "entities").glob("*.json")),
    ]:
        before = read_json(path)
        after = annotate_spell_effects(before)
        if after != before:
            write_json(path, after)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
