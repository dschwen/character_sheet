import pytest

from srd_extract.spell_damage import annotate_spell_damage, spell_damage

HIGHER = "Using a Higher-Level Spell Slot."


def test_attack_damage_scales_with_the_slot() -> None:
    text = (
        "Make a ranged spell attack. On a hit, it takes 4d6 Radiant damage. "
        f"{HIGHER} The damage increases by 1d6 for each spell slot level above 1."
    )
    assert spell_damage("guiding-bolt", 1, text)["damage"] == [
        {
            "diceCount": 4,
            "diceSize": 6,
            "type": "radiant",
            "trigger": "hit",
            "dicePerSlotLevel": 1,
        }
    ]
    with pytest.raises(ValueError, match="scaling has changed"):
        spell_damage("guiding-bolt", 1, text.replace("by 1d6", "by 1d8"))


def test_ice_knife_separates_the_hit_from_the_explosion() -> None:
    text = (
        "Make a ranged spell attack. On a hit, the target takes 1d10 Piercing damage. Hit or miss, "
        "the shard then explodes. Each creature must succeed on a Dexterity saving throw or take "
        f"2d6 Cold damage. {HIGHER} The Cold damage increases by 1d6 for each spell slot level "
        "above 1."
    )
    hit, burst = spell_damage("ice-knife", 1, text)["damage"]
    assert hit["trigger"] == "hit" and "dicePerSlotLevel" not in hit
    assert burst["savingThrow"] == {"ability": "dexterity", "onSuccess": "none"}
    assert burst["dicePerSlotLevel"] == 1


def test_scorching_ray_adds_rays_instead_of_dice() -> None:
    text = (
        "You hurl three fiery rays. Make a ranged spell attack for each ray. On a hit, the target "
        f"takes 2d6 Fire damage. {HIGHER} You create one additional ray for each spell slot level "
        "above 2."
    )
    result = spell_damage("scorching-ray", 2, text)
    assert result["rollsPerCast"] == {"label": "Ray", "count": 3, "perSlotLevel": 1}
    assert "dicePerSlotLevel" not in result["damage"][0]


def test_unreadable_damage_stops_the_annotation() -> None:
    with pytest.raises(ValueError, match="no damage"):
        spell_damage("fireball", 3, "Each creature makes a Dexterity saving throw.")
    with pytest.raises(ValueError, match="cantrip upgrade"):
        spell_damage("fire-bolt", 0, "On a hit, the target takes 1d10 Fire damage.")


def test_other_spells_keep_their_data() -> None:
    entity = {"id": "srd521.spell.light", "kind": "spell", "body": {"damage": []}}
    assert annotate_spell_damage([entity]) == [entity]
