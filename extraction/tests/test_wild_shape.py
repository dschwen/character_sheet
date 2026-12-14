from typing import Any

import pytest

from srd_extract import wild_shape

SOURCE = (
    "As a Bonus Action, you shape-shift into a Beast form that you have learned. You stay in that "
    "form for a number of hours equal to half your Druid level or until you use Wild Shape again, "
    "have the Incapacitated condition, or die. You can also leave the form early as a Bonus "
    "Action. You know four Beast forms, chosen from among Beast stat blocks that have a maximum "
    "Challenge Rating of 1/4 and that lack a Fly Speed. The Rat, Riding Horse, Spider, and Wolf "
    "are recommended. Whenever you finish a Long Rest, you can replace one of your known forms. "
    "When choosing a new form, starting at level 8, you can adopt a form that has a Fly Speed. "
    "You gain a number of Temporary Hit Points equal to your Druid level. You retain your "
    "Intelligence, Wisdom, and Charisma scores; class features; languages; and feats. If a skill "
    "or saving throw modifier in the Beast’s stat block is higher than yours, use the one in the "
    "stat block. You can’t cast spells."
)


def feature(table: str = "2 4 1/4 No 4 6 1/2 No 8 8 1 Yes") -> dict[str, Any]:
    return {
        "name": "Wild Shape",
        "source": [],
        "bodyNodes": [
            {"kind": "ParagraphNode", "normalizedText": SOURCE},
            {"kind": "TableNode", "normalizedText": table},
        ],
    }


def creature(name: str, rating: float = 0, **body: Any) -> dict[str, Any]:
    return {
        "id": f"srd521.creature.{name.casefold().replace(' ', '-')}",
        "kind": "creature",
        "name": {"en": name},
        "body": {
            "creatureType": "beast",
            "isSwarm": False,
            "challengeRating": rating,
            "speeds": {"walking": 30},
            **body,
        },
    }


@pytest.mark.parametrize(
    ("entity", "level"),
    [
        (creature("Wolf", 0.25), 2),
        (creature("Ape", 0.5), 4),
        (creature("Lion", 1), 8),
        (creature("Owl", 0, speeds={"walking": 5, "fly": 60}), 8),
        (creature("Polar Bear", 2), None),
        (creature("Swarm of Rats", 0.25, isSwarm=True), None),
        (creature("Pegasus", 0.25, creatureType="celestial"), None),
    ],
)
def test_first_level_of_a_form(entity: dict[str, Any], level: int | None) -> None:
    assert wild_shape.minimum_level(entity) == level


def test_known_forms_grow_and_change_after_a_long_rest() -> None:
    names = ("Wolf", "Spider", "Riding Horse", "Rat", "Cat")
    choice = wild_shape.known_forms_choice(feature(), [creature(name) for name in names])
    assert [choice["countByLevel"][level] for level in ("2", "3", "4", "7", "8", "20")] == [
        4,
        4,
        6,
        6,
        8,
        8,
    ]
    assert choice["options"][0] == "srd521.creature.cat"
    assert choice["restChange"] == {"event": "long-rest", "replacementMaximum": 1}


def test_requires_the_animals_and_the_expected_table() -> None:
    with pytest.raises(ValueError, match="Generate the animals first"):
        wild_shape.known_forms_choice(feature(), [])
    with pytest.raises(ValueError, match="Beast Shapes table"):
        wild_shape.wild_shape_action(feature("2 4 1/2 No"))
