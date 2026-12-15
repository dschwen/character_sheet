"""Structured fields of class features above level 9, checked against their source text."""

from __future__ import annotations

import re
from collections.abc import Iterable
from pathlib import Path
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
from srd_extract.io import write_json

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


def add_higher_level_fields(entities: list[dict[str, Any]], output: Path | None = None) -> None:
    """Add the structured fields, statuses and authoring records of the features in the list.

    Stops when a feature's text no longer supports them. Records are written under `output`.
    """
    statuses = []
    for entity in entities:
        status = FEATURE_STATUSES.get(entity["id"])
        if status is not None:
            statuses.append(
                {
                    **status,
                    "source": entity["source"],
                    "review": {
                        "extractionApproved": True,
                        "notes": f"Status started by {entity['name']['en']}.",
                        "semanticsApproved": False,
                        "status": "STRUCTURED",
                        "testsApproved": False,
                    },
                }
            )
    listed = {entity["id"]: index for index, entity in enumerate(entities)}
    for status in statuses:
        if status["id"] in listed:
            entities[listed[status["id"]]] = status
        else:
            entities.append(status)
    if output is not None:
        for filename, record in higher_level_records(entities).items():
            write_json(output / "authoring-ir" / filename, record)
    for entity in entities:
        found = FEATURE_FIELDS.get(entity["id"])
        if found is None:
            continue
        phrases, fields = found
        text = _entity_text(entity)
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


# Level 14 and later: rules for the authoring records, and the statuses that actions start.
RAGE_ID = "srd521.resource.barbarian.rage"
BARDIC_INSPIRATION_ID = "srd521.resource.bard.bardic-inspiration"
FOCUS_POINTS_ID = "srd521.resource.monk.focus-points"
WILD_SHAPE_ID = "srd521.resource.druid.wild-shape"
LAY_ON_HANDS_ID = "srd521.resource.paladin.lay-on-hands"
SORCERY_POINTS_ID = "srd521.resource.sorcerer.sorcery-points"
INTIMIDATING_PRESENCE_ID = "srd521.resource.barbarian.intimidating-presence"
NATURES_VEIL_ID = "srd521.resource.ranger.nature-s-veil"
DRAGON_WINGS_ID = "srd521.resource.sorcerer.dragon-wings"
HURL_THROUGH_HELL_ID = "srd521.resource.warlock.hurl-through-hell"
OVERCHANNEL_ID = "srd521.resource.wizard.overchannel"
NATURES_VEIL_STATUS_ID = "srd521.status.feature.nature-s-veil"
DRAGON_WINGS_STATUS_ID = "srd521.status.feature.dragon-wings"
DIVINE_STRIKE_ID = "srd521.option.cleric.blessed-strikes.divine-strike"
POTENT_SPELLCASTING_ID = "srd521.option.cleric.blessed-strikes.potent-spellcasting"
ABILITIES = ("strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma")

FEATURE_FIELDS.update(
    {
        "srd521.class-feature.monk.disciplined-survivor": (
            ("proficiency in all saving throws",),
            {"savingThrowProficiencies": list(ABILITIES), "automationLevel": "sheet-automated"},
        ),
        "srd521.class-feature.cleric.improved-blessed-strikes": (
            ("The extra damage of your Divine Strike increases to 2d8",),
            {
                "attackDamageRiderDice": [{"sourceId": DIVINE_STRIKE_ID, "diceCount": 2}],
                "automationLevel": "roll-assisted",
            },
        ),
        "srd521.class-feature.paladin.restoring-touch": (
            (
                "Blinded, Charmed, Deafened, Frightened, Paralyzed, or Stunned",
                "expend 5 Hit Points from the healing pool of Lay On Hands for each",
            ),
            {
                "actionEnhancements": [
                    {
                        "actionId": "action.lay-on-hands",
                        "assistedInstructions": [
                            "Restoring Touch: you can also remove Blinded, Charmed, Deafened, "
                            "Frightened, Paralyzed, or Stunned from the creature. Each condition "
                            "costs 5 points of the pool that don't restore Hit Points; use "
                            "Restoring Touch to spend them."
                        ],
                    }
                ],
                "automationLevel": "roll-assisted",
            },
        ),
    }
)


def _once_per_long_rest(rule_id: str, resource_id: str) -> dict[str, Any]:
    return _long_rest_resource(rule_id, resource_id, literal(1))


def _restore_use(action: str, label: str, resource_id: str, cost: dict[str, Any]) -> dict[str, Any]:
    """Regain an expended use of a feature by paying another cost, without an action."""
    rule = action_rule(
        action,
        "no-action",
        automation_level="state-automated",
        label=label,
        restoresResource={"amount": 1, "resourceId": resource_id},
        **cost,
    )
    spent = cost.get("resourceId")
    expended = {
        "kind": "compare",
        "op": "lt",
        "left": ref(f"{resource_id}.current"),
        "right": ref(f"{resource_id}.maximum"),
    }
    rule["when"] = {
        "kind": "all",
        "args": [expended]
        + (
            []
            if spent is None
            else [
                {
                    "kind": "resourceAvailable",
                    "resourceId": spent,
                    "minimum": cost.get("spends", 1),
                }
            ]
        ),
    }
    return rule


def _intimidating_presence() -> list[dict[str, Any]]:
    return [
        _once_per_long_rest("intimidating-presence-resource", INTIMIDATING_PRESENCE_ID),
        action_rule(
            "intimidating-presence",
            "bonus-action",
            resource_id=INTIMIDATING_PRESENCE_ID,
            savingThrow={
                "ability": "wisdom",
                "difficultyClassFact": "classFeature.barbarian.saveDifficultyClass",
            },
            assistedInstructions=[
                "Each creature you choose in a 30-foot Emanation makes the save. On a failure it "
                "has the Frightened condition for 1 minute and repeats the save at the end of "
                "each of its turns, ending the effect on a success."
            ],
        ),
        _restore_use(
            "intimidating-presence-restore",
            "Intimidating Presence: restore with a Rage",
            INTIMIDATING_PRESENCE_ID,
            {"resourceId": RAGE_ID, "spends": 1},
        ),
    ]


def _peerless_skill() -> list[dict[str, Any]]:
    rule = action_rule(
        "peerless-skill",
        "failed-ability-check-trigger",
        resource_id=BARDIC_INSPIRATION_ID,
        checkBonus={
            "afterRoll": True,
            "appliesTo": ["ability-check"],
            "diceCount": 1,
            "diceSizeFromExpression": True,
            "mode": "add",
        },
        refundIfCheckStillFails=True,
        assistedInstructions=[
            "Use this on an ability check or attack roll that failed. Bardic Inspiration keeps "
            "its use if the roll still fails. For an attack roll, add the die yourself."
        ],
    )
    rule["expression"] = {
        "kind": "tableLookup",
        "table": "srd521.table.bard.bardic-inspiration-die",
        "key": ref("classLevel.bard"),
    }
    return [rule]


def _potent_spellcasting() -> list[dict[str, Any]]:
    rule = action_rule(
        "potent-spellcasting",
        "no-action",
        automation_level="state-automated",
        label="Potent Spellcasting",
        temporaryHitPoints={
            "kind": "multiply",
            "args": [literal(2), ref("ability.wisdom.modifier")],
        },
        assistedInstructions=[
            "Use this when a Cleric cantrip of yours deals damage to a creature. You or another "
            "creature within 60 feet gains the Temporary Hit Points."
        ],
    )
    rule["when"] = {"kind": "hasEntity", "entityId": POTENT_SPELLCASTING_ID}
    return [rule]


def _natures_sanctuary() -> list[dict[str, Any]]:
    return [
        action_rule(
            "nature-s-sanctuary",
            "magic-action",
            resource_id=WILD_SHAPE_ID,
            label="Nature's Sanctuary",
            assistedInstructions=[
                "Spectral trees fill a 15-foot Cube on the ground within 120 feet for 1 minute. "
                "You and your allies have Half Cover there, and your allies gain your Nature's "
                "Ward Resistance. As a Bonus Action, move the Cube up to 60 feet."
            ],
        )
    ]


def _disciplined_survivor() -> list[dict[str, Any]]:
    return [
        action_rule(
            "disciplined-survivor",
            "no-action",
            resource_id=FOCUS_POINTS_ID,
            failedSaveReroll={},
            assistedInstructions=["Reroll a failed saving throw. You must use the new roll."],
        )
    ]


def _restoring_touch() -> list[dict[str, Any]]:
    rule = action_rule(
        "restoring-touch",
        "no-action",
        resource_id=LAY_ON_HANDS_ID,
        automation_level="state-automated",
        label="Restoring Touch",
        variableSpend={"minimum": 5},
        assistedInstructions=[
            "Spend 5 points for each condition you remove with Lay On Hands: Blinded, "
            "Charmed, Deafened, Frightened, Paralyzed, or Stunned."
        ],
    )
    del rule["parameters"]["spends"]
    return [rule]


def _natures_veil() -> list[dict[str, Any]]:
    wisdom = ref("ability.wisdom.modifier")
    return [
        _long_rest_resource("nature-s-veil-resource", NATURES_VEIL_ID, at_least(1, wisdom)),
        action_rule(
            "nature-s-veil",
            "bonus-action",
            resource_id=NATURES_VEIL_ID,
            automation_level="state-automated",
            activatesEffectId=NATURES_VEIL_STATUS_ID,
        ),
    ]


def _devious_strike(name: str, cost: int, ability: str, instructions: str) -> dict[str, Any]:
    return action_rule(
        f"cunning-strike.{name}",
        "on-sneak-attack",
        sneakAttackDiceCost=cost,
        savingThrow={
            "ability": ability,
            "difficultyClassFact": "classFeature.rogue.saveDifficultyClass",
        },
        assistedInstructions=[instructions],
    ) | {"id": f"cunning-strike-{name}"}


def _devious_strikes() -> list[dict[str, Any]]:
    return [
        _devious_strike(
            "daze",
            2,
            "constitution",
            "On a failed save, on its next turn the target can only move, take an action, or "
            "take a Bonus Action.",
        ),
        _devious_strike(
            "knock-out",
            6,
            "constitution",
            "On a failed save, set Unconscious on the target's sheet for 1 minute or until it "
            "takes damage. It repeats the save at the end of each of its turns.",
        ),
        _devious_strike(
            "obscure",
            3,
            "dexterity",
            "On a failed save, set Blinded on the target's sheet until the end of its next turn.",
        ),
    ]


def _dragon_wings() -> list[dict[str, Any]]:
    return [
        _once_per_long_rest("dragon-wings-resource", DRAGON_WINGS_ID),
        action_rule(
            "dragon-wings",
            "bonus-action",
            resource_id=DRAGON_WINGS_ID,
            automation_level="state-automated",
            activatesEffectId=DRAGON_WINGS_STATUS_ID,
        ),
        _restore_use(
            "dragon-wings-restore",
            "Dragon Wings: restore with 3 Sorcery Points",
            DRAGON_WINGS_ID,
            {"resourceId": SORCERY_POINTS_ID, "spends": 3},
        ),
    ]


def _hurl_through_hell() -> list[dict[str, Any]]:
    return [
        _once_per_long_rest("hurl-through-hell-resource", HURL_THROUGH_HELL_ID),
        action_rule(
            "hurl-through-hell",
            "on-hit",
            resource_id=HURL_THROUGH_HELL_ID,
            savingThrow={
                "ability": "charisma",
                "difficultyClassFact": "spellcasting.warlock.saveDifficultyClass",
            },
            rolls=[
                action_roll(
                    "damage",
                    "Psychic damage on a failed save (not a Fiend)",
                    literal(8),
                    literal(10),
                )
            ],
            assistedInstructions=[
                "Once per turn when you hit a creature with an attack roll. On a failed save it "
                "has the Incapacitated condition until the end of your next turn."
            ],
        ),
        _restore_use(
            "hurl-through-hell-restore",
            "Hurl Through Hell: restore with a Pact Magic slot",
            HURL_THROUGH_HELL_ID,
            {"spendsSpellSlot": True},
        ),
    ]


def _overchannel() -> list[dict[str, Any]]:
    used = ref(f"{OVERCHANNEL_ID}.used")
    rolls = [
        action_roll(
            f"level-{level}",
            f"Necrotic damage to you for a level {level} spell",
            {"kind": "multiply", "args": [literal(level), total(used, literal(1))]},
            literal(12),
            when={"kind": "compare", "op": "gte", "left": used, "right": literal(1)},
        )
        for level in range(1, 6)
    ]
    return [
        {
            "id": "overchannel-uses",
            "type": "count-uses",
            "target": OVERCHANNEL_ID,
            "parameters": {"recharge": [{"event": "long-rest", "amount": "all"}]},
            "automationLevel": "state-automated",
        },
        action_rule(
            "overchannel",
            "no-action",
            label="Overchannel",
            countsUseOf=OVERCHANNEL_ID,
            chooseRoll=True,
            rolls=rolls,
            assistedInstructions=[
                "Use this when you cast a Wizard spell of levels 1–5 that deals damage: it deals "
                "maximum damage on this turn. The first use after a Long Rest is free; later "
                "uses deal Necrotic damage to you that ignores Resistance and Immunity."
            ],
        ),
    ]


# Feature ID: (phrases that the source must contain, authoring record file, its rules).
FEATURE_RECORDS: dict[str, tuple[tuple[str, ...], str, list[dict[str, Any]]]] = {
    "srd521.subclass-feature.barbarian.path-of-the-berserker.intimidating-presence": (
        (
            "As a Bonus Action",
            "30-foot Emanation",
            "Wisdom saving throw (DC 8 plus your Strength modifier and Proficiency Bonus)",
            "Frightened condition for 1 minute",
            "unless you expend a use of your Rage (no action required) to restore your use of it",
        ),
        "berserker.intimidating-presence.json",
        _intimidating_presence(),
    ),
    "srd521.subclass-feature.bard.lore.peerless-skill": (
        (
            "make an ability check or attack roll and fail",
            "roll the Bardic Inspiration die, and add the number rolled to the d20",
            "On a failure, the Bardic Inspiration isn’t expended",
        ),
        "lore.peerless-skill.json",
        _peerless_skill(),
    ),
    "srd521.class-feature.cleric.improved-blessed-strikes": (
        (
            "granting a number of Temporary Hit Points equal to twice your Wisdom modifier",
            "within 60 feet of yourself",
        ),
        "cleric.improved-blessed-strikes.json",
        _potent_spellcasting(),
    ),
    "srd521.subclass-feature.druid.circle-of-the-land.nature-s-sanctuary": (
        (
            "As a Magic action, you can expend a use of your Wild Shape",
            "15-foot Cube",
            "Half Cover",
        ),
        "land.nature-s-sanctuary.json",
        _natures_sanctuary(),
    ),
    "srd521.class-feature.monk.disciplined-survivor": (
        (
            "whenever you make a saving throw and fail, you can expend 1 Focus Point to reroll it",
            "you must use the new roll",
        ),
        "monk.disciplined-survivor.json",
        _disciplined_survivor(),
    ),
    "srd521.class-feature.paladin.restoring-touch": (
        ("When you use Lay On Hands on a creature",),
        "paladin.restoring-touch.json",
        _restoring_touch(),
    ),
    "srd521.class-feature.ranger.nature-s-veil": (
        (
            "As a Bonus Action, you can give yourself the Invisible condition until the end of "
            "your next turn",
            "equal to your Wisdom modifier (minimum of once)",
            "regain all expended uses when you finish a Long Rest",
        ),
        "ranger.nature-s-veil.json",
        _natures_veil(),
    ),
    "srd521.class-feature.rogue.devious-strikes": (
        (
            "Daze (Cost: 2d6)",
            "Knock Out (Cost: 6d6)",
            "Obscure (Cost: 3d6)",
            "must succeed on a Constitution saving throw",
            "must succeed on a Dexterity saving throw",
        ),
        "rogue.devious-strikes.json",
        _devious_strikes(),
    ),
    "srd521.subclass-feature.sorcerer.draconic.dragon-wings": (
        (
            "As a Bonus Action, you can cause draconic wings to appear",
            "Fly Speed of 60 feet",
            "unless you spend 3 Sorcery Points (no action required) to restore your use of it",
        ),
        "draconic.dragon-wings.json",
        _dragon_wings(),
    ),
    "srd521.subclass-feature.warlock.fiend.hurl-through-hell": (
        (
            "Once per turn when you hit a creature with an attack roll",
            "Charisma saving throw against your spell save DC",
            "8d10 Psychic damage if it isn’t a Fiend",
            "unless you expend a Pact Magic spell slot (no action required) to restore your use",
        ),
        "fiend.hurl-through-hell.json",
        _hurl_through_hell(),
    ),
    "srd521.subclass-feature.wizard.evoker.overchannel": (
        (
            "cast a Wizard spell with a spell slot of levels 1–5 that deals damage",
            "The first time you do so, you suffer no adverse effect",
            "2d12 Necrotic damage for each level of the spell slot",
            "the Necrotic damage per spell level increases by 1d12",
        ),
        "evoker.overchannel.json",
        _overchannel(),
    ),
}


def _status(
    status_id: str, name: str, feature_id: str, body: dict[str, Any]
) -> tuple[str, dict[str, Any]]:
    return feature_id, {
        "id": status_id,
        "kind": "status",
        "name": {"en": name},
        "tags": ["status", "feature"],
        "body": {"sourceFeatureId": feature_id, "concentration": False, **body},
        "rules": [],
    }


FEATURE_STATUSES = dict(
    [
        _status(
            NATURES_VEIL_STATUS_ID,
            "Nature's Veil",
            "srd521.class-feature.ranger.nature-s-veil",
            {
                "description": "You have the Invisible condition until the end of your next turn.",
                "duration": "Until the end of your next turn",
                "endsOnRest": True,
                "grantsConditions": ["srd521.condition.invisible"],
                "assistedInstructions": ["End Nature's Veil at the end of your next turn."],
            },
        ),
        _status(
            DRAGON_WINGS_STATUS_ID,
            "Dragon Wings",
            "srd521.subclass-feature.sorcerer.draconic.dragon-wings",
            {
                "description": (
                    "Draconic wings give you a Fly Speed of 60 feet for 1 hour or until you "
                    "dismiss them (no action required)."
                ),
                "duration": "1 hour",
                "endsOnRest": True,
                "speedOverrides": {"speed.fly": 60},
                "assistedInstructions": ["End Dragon Wings after 1 hour or when you dismiss them."],
            },
        ),
    ]
)


def _entity_text(entity: dict[str, Any]) -> str:
    text = entity["body"]["text"]
    return text if isinstance(text, str) else " ".join(node["text"] for node in text["nodes"])


def higher_level_records(entities: Iterable[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Authoring records for the features above, by file name, checked against their text."""
    records = {}
    for entity in entities:
        found = FEATURE_RECORDS.get(entity["id"])
        if found is None:
            continue
        phrases, filename, rules = found
        text = _entity_text(entity)
        for phrase in phrases:
            if phrase not in text:
                raise ValueError(f"{entity['id']} source is missing: {phrase}")
        records[filename] = {
            "schemaVersion": "0.1.0",
            "id": entity["id"],
            "kind": entity["kind"],
            "parentId": entity["body"].get("parentId", entity["id"].rsplit(".", 1)[0]),
            "level": entity["body"]["level"],
            "source": entity["source"],
            "text": {
                "title": entity["name"]["en"],
                "nodes": [{"kind": "ParagraphNode", "text": text}],
            },
            "proposedRules": rules,
            "review": {
                "extraction": "approved",
                "semantics": "needs-review",
                "tests": "draft",
                "notes": ["Targets, areas and durations remain with the player."],
            },
        }
    return records
