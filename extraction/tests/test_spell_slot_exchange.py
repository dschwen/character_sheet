import pytest

from srd_extract.sorcerer import _slot_creation_costs
from srd_extract.spell_slot_exchange import resource_for_slot_rule, slot_for_resource_rule


def _feature(text: str) -> dict[str, object]:
    return {"bodyNodes": [{"normalizedText": text}]}


def test_slot_creation_costs_come_from_the_source_table() -> None:
    table = "Spell Slot Sorcery Point Min. Sorcerer Level Cost Level 1 2 2 2 3 3 3 5 5 4 6 7 5 7 9"
    assert _slot_creation_costs(_feature(table)) == [
        (1, 2, 2),
        (2, 3, 3),
        (3, 5, 5),
        (4, 6, 7),
        (5, 7, 9),
    ]
    with pytest.raises(ValueError, match="incomplete"):
        _slot_creation_costs(_feature(table.removesuffix(" 9")))


def test_a_slot_gives_a_fixed_amount_or_an_amount_per_level() -> None:
    rule = slot_for_resource_rule("exchange", "Exchange", "srd521.resource.x", per_slot_level=1)
    assert rule["parameters"]["restoresResource"] == {
        "resourceId": "srd521.resource.x",
        "perSlotLevel": 1,
    }
    with pytest.raises(ValueError, match="fixed amount"):
        slot_for_resource_rule("exchange", "Exchange", "srd521.resource.x")


def test_creating_a_slot_needs_the_lowest_cost_and_its_own_limit() -> None:
    rule = resource_for_slot_rule(
        "create",
        "Create",
        "srd521.resource.x",
        "srd521.class.y",
        [(1, 2, 2), (2, 3, 3)],
        action_economy="no-action",
        limit_id="srd521.resource.limit",
    )
    assert [arg.get("minimum") for arg in rule["when"]["args"]] == [2, None]
    assert rule["parameters"]["alsoSpends"] == {"resourceId": "srd521.resource.limit", "amount": 1}
