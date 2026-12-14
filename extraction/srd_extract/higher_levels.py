"""Structured fields of class features above level 9, checked against their source text."""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from srd_extract.action_rolls import action_rule, at_least, literal, ref

MARTIAL_ARTS_DIE = {
    "kind": "tableLookup",
    "table": "srd521.table.monk.martial-arts-die",
    "key": ref("classLevel.monk"),
}
DIVINE_INTERVENTION_ID = "srd521.resource.cleric.divine-intervention"
TIRELESS_ID = "srd521.resource.ranger.tireless"
FIENDISH_RESILIENCE_CHOICE_ID = "srd521.choice.warlock.fiend.fiendish-resilience"
FIENDISH_RESILIENCE_TYPES = (
    "acid",
    "bludgeoning",
    "cold",
    "fire",
    "lightning",
    "necrotic",
    "piercing",
    "poison",
    "psychic",
    "radiant",
    "slashing",
    "thunder",
)
NATURES_WARD_RESISTANCES = {
    "arid": "fire",
    "polar": "cold",
    "temperate": "lightning",
    "tropical": "poison",
}

# Feature ID: (phrases that the source must contain, fields to add to the body).
FEATURE_FIELDS: dict[str, tuple[tuple[str, ...], dict[str, Any]]] = {
    "srd521.class-feature.cleric.divine-intervention": (
        (
            "choose any Cleric spell of level 5 or lower that doesn’t require a Reaction",
            "without expending a spell slot or needing Material components",
            "until you finish a Long Rest",
        ),
        {
            "spellListCasting": {
                "classId": "srd521.class.cleric",
                "resourceId": DIVINE_INTERVENTION_ID,
                "maximumSpellLevel": 5,
                "excludedCastingTimes": ["Reaction"],
                "withoutMaterials": True,
                "guidance": [
                    "Divine Intervention: you cast the spell as part of one Magic action, "
                    "whatever its normal casting time."
                ],
            },
            "automationLevel": "state-automated",
        },
    ),
    "srd521.subclass-feature.druid.circle-of-the-land.nature-s-ward": (
        ("immune to the Poisoned condition", "Resistance to a damage type associated with"),
        {
            "conditionImmunities": ["srd521.condition.poisoned"],
            "resistanceFromChoiceId": "srd521.choice.druid.circle-of-land",
            "automationLevel": "sheet-automated",
        },
    ),
    "srd521.subclass-feature.warlock.fiend.fiendish-resilience": (
        (
            "Choose one damage type, other than Force",
            "whenever you finish a Short or Long Rest",
            "You have Resistance to that damage type",
        ),
        {
            "resistanceFromChoiceId": FIENDISH_RESILIENCE_CHOICE_ID,
            "automationLevel": "sheet-automated",
        },
    ),
    "srd521.subclass-feature.sorcerer.draconic.elemental-affinity": (
        ("You have Resistance to that damage type", "add your Charisma modifier to one damage"),
        {
            "resistanceFromChoiceId": "srd521.choice.sorcerer.draconic.elemental-affinity",
            "spellDamageBonuses": [
                {
                    "ability": "charisma",
                    "damageTypeFromChoiceId": (
                        "srd521.choice.sorcerer.draconic.elemental-affinity"
                    ),
                }
            ],
            "automationLevel": "sheet-automated",
        },
    ),
    "srd521.subclass-feature.wizard.evoker.empowered-evocation": (
        (
            "cast a Wizard spell from the Evocation school",
            "add your Intelligence modifier to one damage roll",
        ),
        {
            "spellDamageBonuses": [
                {
                    "ability": "intelligence",
                    "school": "evocation",
                    "castingClassId": "srd521.class.wizard",
                }
            ],
            "automationLevel": "sheet-automated",
        },
    ),
    "srd521.class-feature.monk.heightened-focus": (
        (
            "make three Unarmed Strikes with it instead of two",
            "equal to two rolls of your Martial Arts die",
            "within 5 feet of yourself that is Large or smaller",
            "movement doesn’t provoke Opportunity Attacks",
        ),
        {
            "actionEnhancements": [
                {
                    "actionId": "action.flurry-of-blows",
                    "assistedInstructions": [
                        "Heightened Focus: make three Unarmed Strikes instead of two."
                    ],
                },
                {
                    "actionId": "action.patient-defense",
                    "temporaryHitPointDice": {"diceCount": 2, "diceSize": MARTIAL_ARTS_DIE},
                },
                {
                    "actionId": "action.step-of-the-wind",
                    "assistedInstructions": [
                        "Heightened Focus: you can choose a willing creature within 5 feet that "
                        "is Large or smaller. It moves with you until the end of your turn and "
                        "doesn't provoke Opportunity Attacks."
                    ],
                },
            ],
            "automationLevel": "roll-assisted",
        },
    ),
    "srd521.class-feature.ranger.tireless": (
        (
            "equal to 1d8 plus your Wisdom modifier (minimum of 1)",
            "equal to your Wisdom modifier (minimum of once)",
            "Whenever you finish a Short Rest, your Exhaustion level, if any, decreases by 1",
        ),
        {"shortRestExhaustionReduction": 1, "automationLevel": "state-automated"},
    ),
    "srd521.class-feature.monk.self-restoration": (
        (
            "one of the following conditions from yourself at the end of each of your turns: "
            "Charmed, Frightened, or Poisoned",
            "forgoing food and drink doesn’t give you levels of Exhaustion",
        ),
        {"automationLevel": "state-automated"},
    ),
}


def add_higher_level_fields(entities: Iterable[dict[str, Any]]) -> None:
    """Add the structured fields, and stop when a feature's text no longer supports them."""
    for entity in entities:
        found = FEATURE_FIELDS.get(entity["id"])
        if found is None:
            continue
        phrases, fields = found
        for phrase in phrases:
            if phrase not in entity["body"]["text"]:
                raise ValueError(f"{entity['id']} source is missing: {phrase}")
        entity["body"].update(fields)


def _long_rest_resource(rule_id: str, resource_id: str, maximum: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": rule_id,
        "type": "grant-resource",
        "target": resource_id,
        "expression": maximum,
        "parameters": {"recharge": [{"event": "long-rest", "amount": "all"}]},
        "automationLevel": "state-automated",
    }


def divine_intervention_rules() -> list[dict[str, Any]]:
    return [_long_rest_resource("divine-intervention-resource", DIVINE_INTERVENTION_ID, literal(1))]


def tireless_rules() -> list[dict[str, Any]]:
    wisdom = ref("ability.wisdom.modifier")
    return [
        _long_rest_resource("tireless-resource", TIRELESS_ID, at_least(1, wisdom)),
        action_rule(
            "tireless",
            "magic-action",
            resource_id=TIRELESS_ID,
            automation_level="state-automated",
            label="Tireless",
            temporaryHitPointDice={
                "diceCount": 1,
                "diceSize": literal(8),
                "bonus": wisdom,
                "minimum": 1,
            },
        ),
    ]


def self_restoration_rules() -> list[dict[str, Any]]:
    return [
        action_rule(
            "self-restoration",
            "end-of-turn",
            automation_level="state-automated",
            label="Self-Restoration",
            effectLabel="Condition to end",
            endsOneConditionOf=[
                "srd521.condition.charmed",
                "srd521.condition.frightened",
                "srd521.condition.poisoned",
            ],
            assistedInstructions=["Use this at the end of each of your turns."],
        )
    ]


def fiendish_resilience_choice(
    feature: dict[str, Any], review: dict[str, Any]
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """The damage type choice of the subclass, and its options."""
    prefix = "srd521.option.warlock.fiend.fiendish-resilience"
    options = [
        {
            "id": f"{prefix}.{damage_type}",
            "kind": "class-option",
            "name": {"en": f"{damage_type.title()} Resilience"},
            "tags": ["class-option", "warlock", "fiend-patron"],
            "source": feature["source"],
            "body": {
                "choiceId": FIENDISH_RESILIENCE_CHOICE_ID,
                "damageType": damage_type,
                "text": f"Resistance to {damage_type.title()} damage.",
            },
            "rules": [],
            "review": review,
        }
        for damage_type in FIENDISH_RESILIENCE_TYPES
    ]
    choice = {
        "id": FIENDISH_RESILIENCE_CHOICE_ID,
        "level": feature["level"],
        "minimum": 1,
        "maximum": 1,
        "changeOn": ["short-rest", "long-rest"],
        "optionSelection": {"sourceFeatureId": feature["id"]},
        "options": [option["id"] for option in options],
        "defaultOptionIds": [f"{prefix}.fire"],
    }
    return choice, options
