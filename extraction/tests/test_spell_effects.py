import pytest

from srd_extract.spell_effects import SPELL_EFFECTS, annotate_spell_effects, ongoing_effect


def _spell(name: str, description: str) -> dict[str, object]:
    return {"id": f"srd521.spell.{name}", "kind": "spell", "body": {"description": description}}


def test_mirror_image_counts_three_duplicates() -> None:
    phrases, _ = SPELL_EFFECTS["mirror-image"]
    [spell] = annotate_spell_effects([_spell("mirror-image", " ".join(phrases))])
    effect = spell["body"]["ongoingEffect"]  # type: ignore[index]
    assert effect["counters"] == [{"id": "duplicates", "label": "Duplicates", "initial": 3}]
    [roll] = effect["rolls"]
    assert (roll["diceSize"], roll["successAtLeast"], roll["diceCountFromCounter"]) == (
        6,
        3,
        "duplicates",
    )
    assert effect["endsWhenCounterIsZero"] == "duplicates"


def test_other_spells_are_unchanged() -> None:
    spell = _spell("fly", "You touch a willing creature.")
    assert annotate_spell_effects([spell]) == [spell]


def test_effects_need_their_description() -> None:
    with pytest.raises(ValueError, match="description is missing"):
        ongoing_effect(
            "mirror-image", "Three illusory duplicates of yourself appear in your space."
        )
