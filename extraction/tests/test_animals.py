from typing import Any

import pytest

from srd_extract.animals import parse_animal


def node(text: str, kind: str = "ParagraphNode") -> dict[str, Any]:
    return {
        "kind": kind,
        "normalizedText": text,
        "parentId": "page-0363",
        "sourceBlocks": [f"p0363-{abs(hash(text)) % 1000:03d}"],
    }


def stat_block(*entries: str, dexterity: str = "Dex 15 +2 +2") -> list[dict[str, Any]]:
    return [
        node("Test Wolf", "HeadingNode"),
        node("Medium Beast, Unaligned"),
        node("AC 12 Initiative +2 (12) HP 11 (2d8 + 2) Speed 40 ft., Climb 20 ft."),
        node(
            f"MOD SAVE MOD SAVE MOD SAVE Str 14 +2 +2 {dexterity} Con 12 +1 +1 "
            "Int 3 −4 −4 Wis 12 +1 +1 Cha 6 −2 −2",
            "TableNode",
        ),
        node(
            "Skills Perception +5, Stealth +4 Senses Darkvision 60 ft.; Passive Perception 15 "
            "Languages None CR 1/4 (XP 50; PB +2)"
        ),
        node("Actions", "HeadingNode"),
        *(node(entry) for entry in entries),
    ]


BITE = "Bite. Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Piercing damage"


def test_reads_the_statistics_of_an_animal() -> None:
    entity = parse_animal(stat_block(f"{BITE}."))
    assert entity["id"] == "srd521.creature.test-wolf"
    body = entity["body"]
    assert body["speeds"] == {"walking": 40, "climb": 20}
    assert body["hitPoints"] == {"average": 11, "diceCount": 2, "diceSize": 8, "bonus": 2}
    assert body["abilityScores"]["intelligence"] == 3
    assert body["savingThrows"]["intelligence"] == -4
    assert body["skills"] == {"perception": 5, "stealth": 4}
    assert body["senses"] == {"darkvision": 60}
    assert (body["challengeRating"], body["challengeRatingLabel"]) == (0.25, "1/4")
    assert body["actions"][0]["attack"] == {
        "attackType": "melee",
        "attackBonus": 4,
        "reach": 5,
        "damages": [{"diceCount": 1, "diceSize": 6, "bonus": 2, "type": "piercing"}],
    }


def test_reads_added_damage_and_negative_bonuses() -> None:
    damages = parse_animal(
        stat_block(
            "Bite. Melee Attack Roll: +4, reach 5 ft. "
            "Hit: 2 (1d4 – 1) Piercing damage plus 7 (2d6) Poison damage."
        )
    )["body"]["actions"][0]["attack"]["damages"]
    assert [(entry["bonus"], entry["type"]) for entry in damages] == [
        (-1, "piercing"),
        (0, "poison"),
    ]


def test_rejects_a_modifier_that_does_not_fit_its_score() -> None:
    with pytest.raises(ValueError, match="does not fit its score"):
        parse_animal(stat_block(f"{BITE}.", dexterity="Dex 15 +3 +3"))


def test_rejects_an_animal_without_actions() -> None:
    with pytest.raises(ValueError, match="has no actions"):
        parse_animal(stat_block())
