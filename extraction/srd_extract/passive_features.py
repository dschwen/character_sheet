"""Authored effects of passive features: bonded weapons, alternative abilities and saves."""

from __future__ import annotations

from typing import Any

from srd_extract.action_rolls import action_rule, ref

PREFIX = "srd521.option.warlock.invocation."
WARLOCK_ID = "srd521.class.warlock"
PACT_WEAPON_ID = "srd521.status.feature.pact-weapon"
SACRED_WEAPON_ID = "srd521.status.feature.sacred-weapon"
CONCENTRATION_SAVE = "savingThrow.constitution.concentration"


def _require(name: str, text: str, phrases: list[str]) -> None:
    for phrase in phrases:
        if phrase not in text:
            raise ValueError(f"{name} source is missing: {phrase}")


def primal_knowledge_fields(text: str) -> dict[str, Any]:
    _require(
        "Primal Knowledge",
        text,
        [
            "while your Rage is active",
            "you can make it as a Strength check even if it normally uses a different ability: "
            "Acrobatics, Intimidation, Perception, Stealth, or Survival",
        ],
    )
    return {
        "skillAbilityOptions": [
            {
                "ability": "strength",
                "skills": ["acrobatics", "intimidation", "perception", "stealth", "survival"],
                "whileFact": "state.rage.active",
            }
        ]
    }


def potent_cantrip_fields(text: str) -> dict[str, Any]:
    _require(
        "Potent Cantrip",
        text,
        [
            "you miss with the attack roll or the target succeeds on a saving throw",
            "the target takes half the cantrip’s damage (if any) but suffers no additional effect",
        ],
    )
    return {
        "avoidedCantripDamage": {
            "damage": "half",
            "note": "Potent Cantrip: half damage on a miss or a successful save, "
            "without additional effects.",
        }
    }


INVOCATION_PHRASES = {
    "pact-of-the-blade": [
        "a Simple or Martial Melee weapon of your choice with which you bond",
        "you have proficiency with the weapon, and you can use it as a Spellcasting Focus",
        "you can use your Charisma modifier for the attack and damage rolls instead of using "
        "Strength or Dexterity",
        "deal Necrotic, Psychic, or Radiant damage or its normal damage type",
        "Your bond with the weapon ends if you use this feature’s Bonus Action again",
    ],
    "eldritch-mind": [
        "Advantage on Constitution saving throws that you make to maintain Concentration"
    ],
    "gift-of-the-depths": ["you gain a Swim Speed equal to your Speed"],
    "thirsting-blade": ["you can attack twice with the weapon instead of once"],
    "eldritch-smite": [
        "Once per turn when you hit a creature with your pact weapon, you can expend a Pact Magic "
        "spell slot to deal an extra 1d8 Force damage to the target, plus another 1d8 per level"
    ],
}
PACT_WEAPON_NOTES = {
    "thirsting-blade": "Thirsting Blade: attack twice with this weapon, instead of once, when you "
    "take the Attack action on your turn.",
    "eldritch-smite": "Eldritch Smite: once per turn on a hit, expend a Pact Magic slot for 1d8 "
    "Force damage plus 1d8 per slot level. You can knock a Huge or smaller target Prone.",
}


def invocation_fields(invocation: dict[str, Any]) -> dict[str, Any]:
    """Body fields of an invocation that changes something on the sheet without an action."""
    slug = invocation["id"].removeprefix(PREFIX)
    _require(invocation["name"], invocation["text"], INVOCATION_PHRASES.get(slug, []))
    if slug not in PACT_WEAPON_NOTES:
        return {}
    return {"enhancedWeaponNotes": [{"statusId": PACT_WEAPON_ID, "text": PACT_WEAPON_NOTES[slug]}]}


def invocation_rules() -> dict[str, list[dict[str, Any]]]:
    """Proposed rules by invocation."""
    return {
        "pact-of-the-blade": [
            action_rule(
                "pact-weapon",
                "bonus-action",
                automation_level="state-automated",
                label="Bond a pact weapon",
                effectLabel="Weapon",
                activatesEffectId=PACT_WEAPON_ID,
                assistedInstructions=[
                    "To conjure a weapon, add a Simple or Martial Melee weapon to your inventory "
                    "first. It disappears when the bond ends.",
                    "You can’t bond with a magic weapon that someone else is attuned to or that "
                    "another Warlock is bonded with.",
                ],
            )
        ],
        "eldritch-mind": [
            {
                "id": "eldritch-mind-concentration",
                "type": "grant-advantage",
                "target": CONCENTRATION_SAVE,
                "parameters": {},
                "automationLevel": "sheet-automated",
            }
        ],
        "gift-of-the-depths": [
            {
                "id": "gift-of-the-depths-swim-speed",
                "type": "add-candidate-calculation",
                "target": "speed.swim",
                "expression": ref("speed.walking"),
                "parameters": {},
                "automationLevel": "sheet-automated",
            }
        ],
    }


def invocation_ir(invocation: dict[str, Any], rules: list[dict[str, Any]]) -> dict[str, Any]:
    return {
        "schemaVersion": "0.1.0",
        "id": invocation["id"],
        "kind": "class-feature",
        "parentId": WARLOCK_ID,
        "level": invocation["minimumWarlockLevel"],
        "source": invocation["source"],
        "text": {
            "title": invocation["name"],
            "nodes": [{"kind": "ParagraphNode", "text": invocation["text"]}],
        },
        "proposedRules": rules,
        "review": {
            "extraction": "approved",
            "semantics": "needs-review",
            "tests": "draft",
            "notes": ["The invocation is applied only while it is chosen."],
        },
    }


def _weapon_status(
    status_id: str,
    name: str,
    feature: dict[str, Any],
    review: dict[str, Any],
    **body: Any,
) -> dict[str, Any]:
    return {
        "id": status_id,
        "kind": "status",
        "name": {"en": name},
        "tags": ["status", "weapon"],
        "source": feature["source"],
        "body": {"concentration": False, "sourceFeatureId": feature["id"], **body},
        "rules": [],
        "review": review,
    }


def pact_weapon_status(invocation: dict[str, Any], review: dict[str, Any]) -> dict[str, Any]:
    return _weapon_status(
        PACT_WEAPON_ID,
        "Pact weapon",
        invocation,
        review,
        description="You are bonded with this weapon. The bond ends if you bond with another "
        "weapon, if the weapon is more than 5 feet away from you for 1 minute or more, or if "
        "you die.",
        duration="Until the bond ends",
        weaponEnhancement={
            "attackType": "melee",
            "categories": ["simple", "martial"],
            "requiresEquipped": False,
            "grantsProficiency": True,
            "abilityOptions": ["charisma"],
            "damageTypes": ["necrotic", "psychic", "radiant"],
            "note": "You can use this weapon as a Spellcasting Focus.",
        },
    )


SACRED_WEAPON_PHRASES = [
    "When you take the Attack action, you can expend one use of your Channel Divinity to imbue one "
    "Melee weapon that you are holding",
    "For 10 minutes or until you use this feature again",
    "you add your Charisma modifier to attack rolls you make with that weapon (minimum bonus of "
    "+1)",
    "its normal damage type or Radiant damage",
    "Bright Light in a 20-foot radius and Dim Light 20 feet beyond that",
    "This effect also ends if you aren’t carrying the weapon",
]


def sacred_weapon_status(feature: dict[str, Any], review: dict[str, Any]) -> dict[str, Any]:
    _require("Sacred Weapon", feature["body"]["text"], SACRED_WEAPON_PHRASES)
    return _weapon_status(
        SACRED_WEAPON_ID,
        "Sacred Weapon",
        feature,
        review,
        description="The weapon is imbued with positive energy for 10 minutes or until you use "
        "this feature again. You can end it early (no action required). It also ends if you "
        "aren’t carrying the weapon.",
        duration="10 minutes",
        endsOnRest=True,
        weaponEnhancement={
            "attackType": "melee",
            "requiresEquipped": True,
            "attackBonus": {"ability": "charisma", "minimum": 1},
            "damageTypes": ["radiant"],
            "note": "The weapon emits Bright Light in a 20-foot radius and Dim Light 20 feet "
            "beyond that.",
        },
    )


def sacred_weapon_parameters() -> dict[str, Any]:
    return {"activatesEffectId": SACRED_WEAPON_ID, "effectLabel": "Weapon"}
