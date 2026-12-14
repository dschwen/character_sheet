"""Give each repeatable Eldritch Invocation one option per target, and structure its effects."""

from __future__ import annotations

import argparse
import re
from collections.abc import Callable
from copy import deepcopy
from pathlib import Path
from typing import Any

from srd_extract.coverage import coverage_report
from srd_extract.io import read_json, write_json

Entity = dict[str, Any]

CLASS_ID = "srd521.class.warlock"
CHOICE_ID = "srd521.choice.warlock.eldritch-invocation"
PREFIX = "srd521.option.warlock.invocation."
ELDRITCH_BLAST = "srd521.spell.eldritch-blast"
TOME = f"{PREFIX}pact-of-the-tome"
NUMBER_WORDS = {"two": 2, "three": 3, "four": 4}


def _require(text: str, pattern: str, subject: str) -> re.Match[str]:
    match = re.search(pattern, text)
    if match is None:
        raise ValueError(f"{subject} source has changed: no match for {pattern!r}")
    return match


def annotate_eldritch_blast(spell: Entity) -> None:
    """Record one beam's damage and the number of beams by character level."""
    text = spell["body"]["description"]
    damage = _require(text, r"takes (\d+)d(\d+) (\w+) damage", "Eldritch Blast")
    beams = re.findall(r"(\w+) beams at level (\d+)", text)
    if [NUMBER_WORDS[count] for count, _ in beams] != [2, 3, 4]:
        raise ValueError("Eldritch Blast beam counts have changed")
    spell["body"]["damage"] = [
        {
            "diceCount": int(damage[1]),
            "diceSize": int(damage[2]),
            "type": damage[3].lower(),
        }
    ]
    spell["body"]["attacksByCharacterLevel"] = {
        "1": 1,
        **{level: NUMBER_WORDS[count] for count, level in beams},
    }


def deals_damage(spell: Entity) -> bool:
    """Find rolled damage or, for True Strike, the damage of the attack that it makes."""
    return bool(re.search(r"\d+d\d+ \w+ damage|attack deals damage", spell["body"]["description"]))


def has_attack_roll(spell: Entity) -> bool:
    body = spell["body"]
    return body["attackType"] is not None or "make one attack" in body["description"]


def has_range_of_ten_feet(spell: Entity) -> bool:
    match = re.fullmatch(r"(\d+) feet", spell["body"]["range"])
    return match is not None and int(match[1]) >= 10


def _agonizing_blast(spell: Entity) -> Entity:
    note = "Agonizing Blast: add your Charisma modifier to this spell's damage rolls."
    return {
        "cantripDamageBonuses": [
            {"ability": "charisma", "castingClassId": CLASS_ID, "spellIds": [spell["id"]]}
        ],
        # The sheet rolls no damage for this spell, so the bonus is stated instead.
        **({} if spell["body"]["damage"] else {"spellNotes": {spell["id"]: note}}),
    }


def _eldritch_spear(spell: Entity) -> Entity:
    return {"spellRangeBonuses": {spell["id"]: {"classId": CLASS_ID, "feetPerLevel": 30}}}


def _repelling_blast(spell: Entity) -> Entity:
    return {
        "spellNotes": {
            spell["id"]: "Repelling Blast: on a hit, you can push a Large or smaller creature "
            "up to 10 feet straight away from you."
        }
    }


CANTRIP_INVOCATIONS: dict[str, tuple[str, Callable[[Entity], bool], Callable[[Entity], Entity]]] = {
    "agonizing-blast": (
        r"cantrips that deals damage\. You can add your Charisma modifier",
        deals_damage,
        _agonizing_blast,
    ),
    "eldritch-spear": (
        r"deals damage and has a range of 10\+ feet\. .* 30 times your Warlock level",
        lambda spell: deals_damage(spell) and has_range_of_ten_feet(spell),
        _eldritch_spear,
    ),
    "repelling-blast": (
        r"requires an attack roll\. .* Large or smaller creature .* up to 10 feet",
        lambda spell: deals_damage(spell) and has_attack_roll(spell),
        _repelling_blast,
    ),
}


def _targeted(base: Entity, target: Entity, fields: Entity) -> Entity:
    option = deepcopy(base)
    option["id"] = f"{base['id']}.{target['id'].split('.', 2)[2].removeprefix('origin.')}"
    option["name"] = {"en": f"{base['name']['en']}: {target['name']['en']}"}
    # Each target can be chosen once, which is how the invocation repeats.
    option["body"]["repeatable"] = False
    option["body"].update(fields)
    return option


def spell_ids_by_name(entities: list[Entity]) -> dict[str, str]:
    return {entity["name"]["en"]: entity["id"] for entity in entities if entity["kind"] == "spell"}


def targeted_options(entities: list[Entity]) -> dict[str, list[Entity]]:
    """Expand each repeatable invocation into one option per eligible target."""
    by_id = {entity["id"]: entity for entity in entities}
    spells = [by_id[spell_id] for spell_id in by_id[CLASS_ID]["body"]["spellList"]]
    cantrips = [spell for spell in spells if spell["body"]["level"] == 0]
    feats = [
        entity
        for entity in entities
        if entity["kind"] == "feat" and entity["body"].get("category") == "origin"
    ]
    result: dict[str, list[Entity]] = {}
    for slug, (pattern, is_eligible, fields) in CANTRIP_INVOCATIONS.items():
        base = by_id.get(PREFIX + slug)
        if base is None:
            continue
        _require(base["body"]["text"], pattern, base["name"]["en"])
        result[base["id"]] = [
            _targeted(base, spell, {"requiredSpellId": spell["id"], **fields(spell)})
            for spell in cantrips
            if is_eligible(spell)
        ]
    lessons = by_id.get(f"{PREFIX}lessons-of-the-first-ones")
    if lessons is not None:
        _require(lessons["body"]["text"], "choose a different Origin feat", "Lessons")
        result[lessons["id"]] = [
            _targeted(lessons, feat, {"grantedFeatId": feat["id"]}) for feat in feats
        ]
    return result


def annotate_tome(option: Entity) -> None:
    text = option["body"]["text"]
    _require(text, "at the end of a Short or Long Rest", "Pact of the Tome")
    counts = _require(
        text,
        r"choose (\w+) cantrips, and choose (\w+) level 1 spells that have the Ritual tag",
        "Pact of the Tome",
    )
    common = {"classId": CLASS_ID, "changeOn": ["short-rest", "long-rest"]}
    option["body"]["spellGrants"] = [
        {
            "id": f"{TOME}.choice.cantrips",
            "label": "Book of Shadows cantrips",
            "count": NUMBER_WORDS[counts[1]],
            "spellLevel": 0,
            "ritual": False,
            **common,
        },
        {
            "id": f"{TOME}.choice.rituals",
            "label": "Book of Shadows rituals",
            "count": NUMBER_WORDS[counts[2]],
            "spellLevel": 1,
            "ritual": True,
            **common,
        },
    ]


def annotate_granted_casting(option: Entity, spell_ids: dict[str, str]) -> None:
    """Record the spell that an invocation lets a Warlock cast without a spell slot."""
    option["body"].pop("grantedCastings", None)
    if "freeSpellCasting" in option["body"]:
        return
    text = option["body"]["text"]
    match = re.search(
        r"can (?:also )?cast ([A-Z][\w’ ]*?)( on yourself)?( once)? without expending a spell slot",
        text,
    )
    if match is None:
        return
    casting: Entity = {
        "spellId": spell_ids[match[1]],
        "classId": CLASS_ID,
        "guidance": [re.sub(r"^Prerequisite: .*? Warlock(?=[A-Z ])", "", text).strip()],
    }
    if match[3]:
        _require(text, r"regain the ability to cast it in this way .* Long Rest", option["id"])
        casting["recharge"] = "long-rest"
    option["body"]["grantedCastings"] = [casting]


def _replace_ids(ids: list[str], targets: dict[str, list[Entity]]) -> list[str]:
    return [
        option_id
        for base_id in ids
        for option_id in (
            [option["id"] for option in targets[base_id]] if base_id in targets else [base_id]
        )
    ]


def apply_targets(
    entities: list[Entity],
    targets: dict[str, list[Entity]],
    spell_ids: dict[str, str],
) -> list[Entity]:
    """Put the targeted options in place of the invocations that they come from."""
    result: list[Entity] = []
    placed: set[str] = set()
    for entity in deepcopy(entities):
        # An earlier run leaves targeted options, which the new ones replace.
        base_id = next(
            (base for base in targets if f"{entity['id']}.".startswith(f"{base}.")), None
        )
        if base_id is not None:
            if base_id not in placed:
                placed.add(base_id)
                result.extend(deepcopy(targets[base_id]))
            continue
        if entity["id"] == ELDRITCH_BLAST:
            annotate_eldritch_blast(entity)
        elif entity["id"] == TOME:
            annotate_tome(entity)
        elif entity["id"].startswith(PREFIX):
            annotate_granted_casting(entity, spell_ids)
        elif entity["id"] == CLASS_ID:
            for value in entity["body"].values():
                if isinstance(value, dict) and value.get("id") == CHOICE_ID:
                    value["options"] = _replace_ids(value["options"], targets)
        result.append(entity)
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path)
    output = parser.parse_args().output
    entities = read_json(output / "entities.json")
    for entity in entities:
        if entity["id"] == ELDRITCH_BLAST:
            annotate_eldritch_blast(entity)
    targets = targeted_options(entities)
    spell_ids = spell_ids_by_name(entities)
    # entities/spells.json stays the unannotated spell catalog.
    for path in [output / "entities.json", output / "entities" / "warlock.json"]:
        before = read_json(path)
        after = apply_targets(before, targets, spell_ids)
        if after != before:
            write_json(path, after)
    authoring_ir = [read_json(path) for path in sorted((output / "authoring-ir").glob("*.json"))]
    write_json(
        output / "coverage.json", coverage_report(read_json(output / "entities.json"), authoring_ir)
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
