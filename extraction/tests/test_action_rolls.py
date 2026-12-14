import pytest

from srd_extract.action_rolls import (
    action_rule,
    by_level,
    literal,
    on_hit_damage_rule,
    ref,
    require_phrases,
)


def test_by_level_tests_the_highest_step_first() -> None:
    expression = by_level("classLevel.x", 1, [(7, 2), (13, 3)])
    assert expression["condition"]["right"] == literal(13)
    assert expression["then"] == literal(3)
    assert expression["else"]["condition"]["right"] == literal(7)
    assert expression["else"]["else"] == literal(1)


def test_an_action_spends_a_use_only_with_a_resource() -> None:
    free = action_rule("free", "reaction", rolls=[])
    assert free["when"] == {"kind": "all", "args": []}
    assert "spends" not in free["parameters"]
    paid = action_rule("paid", "reaction", resource_id="srd521.resource.x")
    assert paid["parameters"]["spends"] == 1
    assert paid["when"]["resourceId"] == "srd521.resource.x"


def test_on_hit_damage_has_its_dice_count_as_the_rule_expression() -> None:
    rule = on_hit_damage_rule("extra", ref("classLevel.x"), 6, ["first-hit"])
    assert rule["expression"] == ref("classLevel.x")
    assert rule["parameters"]["requirements"] == ["first-hit"]


def test_a_changed_source_stops_the_generator() -> None:
    nodes = [{"normalizedText": "Roll 1d8."}]
    require_phrases("Feature", nodes, ["1d8"])
    with pytest.raises(ValueError, match="Feature source is missing: 2d8"):
        require_phrases("Feature", nodes, ["2d8"])
