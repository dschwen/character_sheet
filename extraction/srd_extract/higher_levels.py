"""Structured fields of class features above level 9, checked against their source text."""

from __future__ import annotations

import re
from collections.abc import Iterable
from typing import Any

from srd_extract.action_rolls import (
    action_roll,
    action_rule,
    at_least,
    by_level,
    literal,
    ref,
    require_phrases,
    total,
)

MARTIAL_ARTS_DIE = {
    "kind": "tableLookup",
    "table": "srd521.table.monk.martial-arts-die",
    "key": ref("classLevel.monk"),
}
DIVINE_INTERVENTION_ID = "srd521.resource.cleric.divine-intervention"
TIRELESS_ID = "srd521.resource.ranger.tireless"
RAGE_EFFECT_ID = "srd521.effect.barbarian.rage"
RELENTLESS_RAGE_ID = "srd521.resource.barbarian.relentless-rage"
MYSTIC_ARCANUM_ID = "srd521.resource.warlock.mystic-arcanum"
HUNTERS_MARK_ID = "srd521.spell.hunter-s-mark"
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
    "srd521.subclass-feature.monk.warrior-of-the-open-hand.fleet-step": (
        ("Bonus Action other than Step of the Wind", "immediately after that Bonus Action"),
        {
            "actionEnhancements": [
                {
                    "actionId": "action.step-of-the-wind",
                    "assistedInstructions": [
                        "Fleet Step: when you take another Bonus Action, you can also use "
                        "Step of the Wind immediately after it."
                    ],
                }
            ],
            "automationLevel": "roll-assisted",
        },
    ),
    "srd521.class-feature.paladin.radiant-strikes": (
        (
            "hit a target with an attack roll using a Melee weapon or an Unarmed Strike",
            "an extra 1d8 Radiant damage",
        ),
        {
            "attackHitDamage": [
                {
                    "diceCount": 1,
                    "diceSize": 8,
                    "type": "radiant",
                    "weaponAttackTypes": ["melee"],
                    "unarmedStrike": True,
                }
            ],
            "automationLevel": "roll-assisted",
        },
    ),
    "srd521.class-feature.barbarian.improved-brutal-strike": (
        (
            "The following effects are now among your Brutal Strike options",
            "Disadvantage on the next saving throw it makes",
            "can’t make Opportunity Attacks until the start of your next turn",
            "gains a +5 bonus to the roll",
            "An attack roll can gain only one Sundering Blow bonus",
        ),
        {
            "attackRollOptionEffects": [
                {
                    "sourceId": "srd521.class-feature.barbarian.brutal-strike",
                    "effects": [
                        {
                            "id": "staggering-blow",
                            "name": "Staggering Blow",
                            "instructions": (
                                "The target has Disadvantage on its next saving throw and can't "
                                "make Opportunity Attacks until the start of your next turn."
                            ),
                        },
                        {
                            "id": "sundering-blow",
                            "name": "Sundering Blow",
                            "instructions": (
                                "Before the start of your next turn, the next attack roll by "
                                "another creature against the target gains +5. An attack roll "
                                "gains only one Sundering Blow bonus."
                            ),
                        },
                    ],
                }
            ],
            "automationLevel": "roll-assisted",
        },
    ),
    "srd521.class-feature.fighter.studied-attacks": (
        ("make an attack roll against a creature and miss", "Advantage on your next attack roll"),
        {
            "attackNotes": [
                "Studied Attacks: after you miss a creature, you have Advantage on your next "
                "attack roll against it before the end of your next turn."
            ],
            "automationLevel": "roll-assisted",
        },
    ),
    "srd521.class-feature.monk.deflect-energy": (
        ("use your Deflect Attacks feature against attacks that deal any damage type",),
        {
            "actionEnhancements": [
                {
                    "actionId": "action.deflect-attacks",
                    "assistedInstructions": [
                        "Deflect Energy: an attack of any damage type qualifies, not only "
                        "Bludgeoning, Piercing, or Slashing."
                    ],
                }
            ],
            "automationLevel": "roll-assisted",
        },
    ),
    "srd521.class-feature.ranger.relentless-hunter": (
        ("Taking damage can’t break your Concentration on Hunter’s Mark",),
        {"concentrationKeptOnDamage": [HUNTERS_MARK_ID], "automationLevel": "state-automated"},
    ),
    "srd521.subclass-feature.rogue.thief.use-magic-device": (
        (
            "You can attune to up to four magic items at once",
            "roll 1d6. On a roll of 6, you use the property without expending the charges",
            "DC 10 plus the spell’s level",
        ),
        {"attunementLimit": 4, "automationLevel": "roll-assisted"},
    ),
    "srd521.class-feature.rogue.improved-cunning-strike": (
        ("up to two Cunning Strike effects", "paying the die cost for each effect"),
        {
            "actionEnhancements": [{"actionId": "action.sneak-attack", "maximumDamageOptions": 2}],
            "automationLevel": "roll-assisted",
        },
    ),
}


def add_higher_level_fields(entities: Iterable[dict[str, Any]]) -> None:
    """Add the structured fields, and stop when a feature's text no longer supports them."""
    for entity in entities:
        found = FEATURE_FIELDS.get(entity["id"])
        if found is None:
            continue
        phrases, fields = found
        body = entity["body"]
        text = body["text"]
        if not isinstance(text, str):
            text = " ".join(node["text"] for node in text["nodes"])
        for phrase in phrases:
            if phrase not in text:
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


def _equals(path: str, value: bool | int | str) -> dict[str, Any]:
    return {"kind": "equals", "left": ref(path), "right": {"kind": "literal", "value": value}}


def _times(factor: int, value: dict[str, Any]) -> dict[str, Any]:
    return {"kind": "multiply", "args": [literal(factor), value]}


def relentless_rage_rules(name: str, nodes: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    """A Constitution save at 0 Hit Points whose DC grows with each use until a rest."""
    require_phrases(
        name,
        nodes,
        [
            "If you drop to 0 Hit Points while your Rage is active and don’t die outright",
            "you can make a DC 10 Constitution saving throw",
            "change to a number equal to twice your Barbarian level",
            "Each time you use this feature after the first, the DC increases by 5",
            "When you finish a Short or Long Rest, the DC resets to 10",
        ],
    )
    rule = action_rule(
        "relentless-rage",
        "no-action",
        automation_level="state-automated",
        label="Relentless Rage",
        recoverySave={
            "ability": "constitution",
            "difficultyClass": total(literal(10), _times(5, ref(f"{RELENTLESS_RAGE_ID}.used"))),
            "hitPoints": _times(2, ref("classLevel.barbarian")),
            "countsUseOf": RELENTLESS_RAGE_ID,
            "failureEndsEffectId": RAGE_EFFECT_ID,
        },
        assistedInstructions=[
            "Use this at once when damage drops you to 0 Hit Points while you rage."
        ],
    )
    rule["when"] = {
        "kind": "all",
        "args": [
            _equals("state.rage.active", True),
            _equals("hitPoints.current", 0),
            _equals("deathSave.dead", False),
        ],
    }
    return [
        {
            "id": "relentless-rage-uses",
            "type": "count-uses",
            "target": RELENTLESS_RAGE_ID,
            "parameters": {
                "recharge": [
                    {"event": "short-rest", "amount": "all"},
                    {"event": "long-rest", "amount": "all"},
                ]
            },
            "automationLevel": "state-automated",
        },
        rule,
    ]


def superior_hunters_prey_rules(
    feature: dict[str, Any], mark: dict[str, Any]
) -> list[dict[str, Any]]:
    """The extra damage of Hunter's Mark, dealt to a second creature."""
    require_phrases(
        feature["name"],
        feature["bodyNodes"],
        [
            "Once per turn when you deal damage to a creature marked by your Hunter’s Mark",
            "that spell’s extra damage to a different creature",
            "within 30 feet of the first creature",
        ],
    )
    (damage,) = mark["body"]["damage"]
    rule = action_rule(
        "superior-hunters-prey",
        "no-action",
        label=feature["name"],
        rolls=[
            action_roll(
                "damage",
                f"{damage['type'].title()} damage",
                literal(damage["diceCount"]),
                literal(damage["diceSize"]),
            )
        ],
        assistedInstructions=[
            "Once per turn, when you deal damage to the creature marked by your Hunter's Mark, "
            "a different creature that you can see within 30 feet of it takes this damage."
        ],
    )
    rule["when"] = _equals("state.concentrationSpell", HUNTERS_MARK_ID)
    return [rule]


def _arcanum_ids(spell_level: int) -> tuple[str, str]:
    return (
        f"srd521.choice.warlock.mystic-arcanum-level-{spell_level}",
        f"{MYSTIC_ARCANUM_ID}-level-{spell_level}",
    )


def mystic_arcanum_levels(feature: dict[str, Any]) -> dict[int, int]:
    """Each spell level of the feature and the Warlock level that grants it."""
    text = " ".join(node["normalizedText"] for node in feature["bodyNodes"])
    require_phrases(
        feature["name"],
        feature["bodyNodes"],
        [
            "Choose one level 6 Warlock spell as this arcanum",
            "cast your arcanum spell once without expending a spell slot",
            "must finish a Long Rest before you can cast it in this way again",
            "Whenever you gain a Warlock level, you can replace one of your arcanum spells",
        ],
    )
    later = re.findall(r"(\d+) \(level (\d) spell\)", text)
    if [spell for _, spell in later] != ["7", "8", "9"]:
        raise ValueError("Mystic Arcanum source is missing its later spell levels")
    return {6: feature["level"], **{int(spell): int(level) for level, spell in later}}


def mystic_arcanum_choices(
    feature: dict[str, Any], spell_list: Iterable[dict[str, Any]], class_id: str
) -> dict[str, Any]:
    """One spell choice for each arcanum, as fields of the class."""
    spells = list(spell_list)
    return {
        f"mysticArcanumChoice{spell_level}": {
            "id": _arcanum_ids(spell_level)[0],
            "level": class_level,
            "minimum": 1,
            "maximum": 1,
            "options": sorted(spell["id"] for spell in spells if spell["level"] == spell_level),
            "changeOn": ["level-up"],
            "replacementMaximum": 1,
            "spellSelection": {
                "sourceFeatureId": feature["id"],
                "castingClassId": class_id,
                "sourceClassIds": [class_id],
                "alwaysPrepared": False,
                "allowCantrips": False,
                "maximumSpellLevel": spell_level,
                "castingResourceId": _arcanum_ids(spell_level)[1],
            },
        }
        for spell_level, class_level in mystic_arcanum_levels(feature).items()
    }


def mystic_arcanum_rules(feature: dict[str, Any], class_fact: str) -> list[dict[str, Any]]:
    """One use of each arcanum per Long Rest, from the level that grants it."""
    rules = []
    for spell_level, class_level in mystic_arcanum_levels(feature).items():
        uses = literal(1) if spell_level == 6 else by_level(class_fact, 0, [(class_level, 1)])
        rules.append(
            _long_rest_resource(
                f"mystic-arcanum-level-{spell_level}", _arcanum_ids(spell_level)[1], uses
            )
        )
    return rules
