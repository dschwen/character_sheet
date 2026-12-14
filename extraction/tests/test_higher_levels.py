from typing import Any

import pytest

from srd_extract.higher_levels import (
    FEATURE_FIELDS,
    add_higher_level_fields,
    fiendish_resilience_choice,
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
