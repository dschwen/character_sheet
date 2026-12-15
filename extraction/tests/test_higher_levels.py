from pathlib import Path
from typing import Any

import pytest

from srd_extract.higher_levels import (
    FEATURE_FIELDS,
    FEATURE_RECORDS,
    add_higher_level_fields,
    fiendish_resilience_choice,
    higher_level_records,
    mystic_arcanum_choices,
    relentless_rage_rules,
)


def test_fields_need_the_source_text() -> None:
    feature_id = "srd521.class-feature.ranger.tireless"
    phrases, fields = FEATURE_FIELDS[feature_id]
    entity: dict[str, Any] = {"id": feature_id, "body": {"text": " ".join(phrases)}}
    add_higher_level_fields([entity])
    assert entity["body"]["shortRestExhaustionReduction"] == fields["shortRestExhaustionReduction"]
    with pytest.raises(ValueError, match="source is missing"):
        add_higher_level_fields([{"id": feature_id, "body": {"text": "Something else."}}])


def test_fiendish_resilience_offers_every_type_except_force() -> None:
    choice, options = fiendish_resilience_choice(
        {"id": "srd521.subclass-feature.test", "level": 10, "source": []}, {}
    )
    types = [option["body"]["damageType"] for option in options]
    assert len(types) == 12
    assert "force" not in types
    assert choice["changeOn"] == ["short-rest", "long-rest"]


def test_mystic_arcanum_takes_its_levels_from_the_text() -> None:
    text = (
        "Choose one level 6 Warlock spell as this arcanum. You can cast your arcanum spell once "
        "without expending a spell slot, and you must finish a Long Rest before you can cast it "
        "in this way again. You gain another when you reach Warlock levels 13 (level 7 spell), "
        "15 (level 8 spell), and 17 (level 9 spell). Whenever you gain a Warlock level, you can "
        "replace one of your arcanum spells with another Warlock spell of the same level."
    )
    feature = {
        "id": "feature",
        "name": "Mystic Arcanum",
        "level": 11,
        "bodyNodes": [{"normalizedText": text}],
    }
    spells = [{"id": f"spell-{level}", "level": level} for level in range(10)]
    choices = mystic_arcanum_choices(feature, spells, "class")
    assert [(choice["level"], choice["options"]) for choice in choices.values()] == [
        (11, ["spell-6"]),
        (13, ["spell-7"]),
        (15, ["spell-8"]),
        (17, ["spell-9"]),
    ]


def test_relentless_rage_needs_its_source_text() -> None:
    with pytest.raises(ValueError, match="source is missing"):
        relentless_rage_rules("Relentless Rage", [{"normalizedText": "Something else."}])


def test_fields_read_text_split_into_paragraphs() -> None:
    feature_id = "srd521.class-feature.barbarian.improved-brutal-strike"
    phrases, _ = FEATURE_FIELDS[feature_id]
    nodes = [{"kind": "ParagraphNode", "text": phrase} for phrase in phrases]
    entity: dict[str, Any] = {"id": feature_id, "body": {"text": {"nodes": nodes}}}
    add_higher_level_fields([entity])
    [extra] = entity["body"]["attackRollOptionEffects"]
    assert extra["sourceId"] == "srd521.class-feature.barbarian.brutal-strike"
    assert [effect["id"] for effect in extra["effects"]] == ["staggering-blow", "sundering-blow"]
    nodes.pop()
    with pytest.raises(ValueError, match="source is missing"):
        add_higher_level_fields([{"id": feature_id, "body": {"text": {"nodes": nodes}}}])


def _feature(feature_id: str, text: str) -> dict[str, Any]:
    return {
        "id": feature_id,
        "kind": "class-feature",
        "name": {"en": "Feature"},
        "source": [{"page": 1}],
        "body": {"level": 14, "text": text},
    }


def test_records_need_the_source_text(tmp_path: Path) -> None:
    feature_id = "srd521.class-feature.ranger.nature-s-veil"
    phrases, filename, rules = FEATURE_RECORDS[feature_id]
    entities = [_feature(feature_id, " ".join(phrases))]
    add_higher_level_fields(entities, tmp_path)
    assert (tmp_path / "authoring-ir" / filename).exists()
    [record] = higher_level_records(entities).values()
    assert record["proposedRules"] == rules
    assert record["parentId"] == "srd521.class-feature.ranger"
    [status] = [entity for entity in entities if entity["kind"] == "status"]
    assert status["body"]["grantsConditions"] == ["srd521.condition.invisible"]
    assert status["source"] == [{"page": 1}]
    add_higher_level_fields(entities)
    assert len(entities) == 2
    with pytest.raises(ValueError, match="source is missing"):
        higher_level_records([_feature(feature_id, " ".join(phrases[:-1]))])
