import pytest

from srd_extract import passive_features as passive


def invocation(slug: str, text: str) -> dict[str, object]:
    return {
        "id": f"{passive.PREFIX}{slug}",
        "name": slug,
        "text": text,
        "source": [],
        "minimumWarlockLevel": 1,
    }


def test_notes_belong_to_the_pact_weapon() -> None:
    text = passive.INVOCATION_PHRASES["thirsting-blade"][0]
    [note] = passive.invocation_fields(invocation("thirsting-blade", text))["enhancedWeaponNotes"]
    assert note["statusId"] == passive.PACT_WEAPON_ID
    assert "attack twice" in note["text"]
    assert passive.invocation_fields(invocation("devil-s-sight", "Anything.")) == {}


@pytest.mark.parametrize("slug", sorted(passive.INVOCATION_PHRASES))
def test_a_changed_invocation_stops_the_extraction(slug: str) -> None:
    with pytest.raises(ValueError, match="source is missing"):
        passive.invocation_fields(invocation(slug, "Different rules."))


def test_changed_features_stop_the_extraction() -> None:
    for fields in (passive.primal_knowledge_fields, passive.potent_cantrip_fields):
        with pytest.raises(ValueError, match="source is missing"):
            fields("Different rules.")
    with pytest.raises(ValueError, match="Sacred Weapon source is missing"):
        passive.sacred_weapon_status({"body": {"text": "Different rules."}}, {})


def test_rules_name_the_invocation_that_grants_them() -> None:
    rules = passive.invocation_rules()
    assert set(rules) <= set(passive.INVOCATION_PHRASES)
    record = passive.invocation_ir(invocation("eldritch-mind", "Text"), rules["eldritch-mind"])
    assert record["id"] == f"{passive.PREFIX}eldritch-mind"
    assert record["proposedRules"][0]["target"] == passive.CONCENTRATION_SAVE
