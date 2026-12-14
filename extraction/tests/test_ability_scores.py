import pytest

from srd_extract.ability_scores import parse_class_overview
from srd_extract.option_text import option_text

ROWS = (
    "Barbarian Battle\nStrength\nAverage",
    "Bard\nPerforming\nCharisma\nHigh",
    "Cleric\nGods\nWisdom\nAverage",
    "Druid\nNature\nWisdom\nHigh",
    "Fighter\nWeapons\nStrength \nor Dexterity\nLow",
    "Monk\nUnarmed \ncombat",
    "Dexterity \nand Wisdom",
    "High",
    "Paladin\nDefense\nStrength \nand Charisma\nAverage",
    "Ranger\nSurvival\nDexterity \nand Wisdom\nAverage",
    "Class\nLikes ...\nPrimary \nAbility\nComplexity",
    "Rogue\nStealth\nDexterity\nLow",
    "Sorcerer\nPower\nCharisma\nHigh",
    "Warlock\nOccult lore\nCharisma\nHigh",
    "Wizard\nSpellbooks\nIntelligence\nAverage",
)


def page(rows: tuple[str, ...]) -> dict[str, object]:
    texts = ("Class Overview", *rows, "Write Your Level\nText")
    return {"blocks": [{"block_id": f"b{i}", "text": text} for i, text in enumerate(texts)]}


def test_class_overview_reads_rows_that_span_blocks() -> None:
    classes = parse_class_overview(page(ROWS))["body"]["classes"]
    assert len(classes) == 12
    assert classes["srd521.class.monk"] == {
        "likes": "Unarmed combat",
        "primaryAbility": "Dexterity and Wisdom",
        "complexity": "high",
    }
    assert classes["srd521.class.fighter"]["primaryAbility"] == "Strength or Dexterity"


def test_class_overview_needs_every_class() -> None:
    with pytest.raises(ValueError, match="one Class Overview row per class"):
        parse_class_overview(page(ROWS[:-1]))


def test_option_text_ends_where_the_next_option_starts() -> None:
    feature = {
        "bodyNodes": [
            {"normalizedText": "Choose one. Protector. You gain armor."},
            {"normalizedText": "Thaumaturge. You know a cantrip."},
        ]
    }
    names = ("Protector", "Thaumaturge")
    assert option_text(feature, "Protector", names) == "You gain armor."
    assert option_text(feature, "Thaumaturge", names) == "You know a cantrip."
    with pytest.raises(ValueError, match="does not describe"):
        option_text(feature, "Warden", ("Warden",))
