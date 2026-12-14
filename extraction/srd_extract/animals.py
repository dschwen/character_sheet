"""Extract the creature stat blocks in the Animals section of pinned SRD pages 344–364."""

from __future__ import annotations

import argparse
import re
from collections.abc import Sequence
from pathlib import Path
from typing import Any

from srd_extract.equipment import _slug, _source
from srd_extract.io import read_json, write_json

ANIMAL_COUNT = 95
ABILITIES = {
    "Str": "strength",
    "Dex": "dexterity",
    "Con": "constitution",
    "Int": "intelligence",
    "Wis": "wisdom",
    "Cha": "charisma",
}
CONDITIONS = {
    "Blinded",
    "Charmed",
    "Deafened",
    "Exhaustion",
    "Frightened",
    "Grappled",
    "Incapacitated",
    "Invisible",
    "Paralyzed",
    "Petrified",
    "Poisoned",
    "Prone",
    "Restrained",
    "Stunned",
    "Unconscious",
}
SECTIONS = {
    "Traits": "traits",
    "Actions": "actions",
    "Bonus Actions": "bonusActions",
    "Reactions": "reactions",
}
KIND = re.compile(
    r"(?P<size>Tiny|Small|Medium|Large|Huge|Gargantuan) "
    r"(?:(?P<swarm>Swarm) of Tiny )?(?P<type>[A-Z][a-z]+?)s?(?: \((?P<subtype>[^)]+)\))?, "
    r"(?P<alignment>[A-Z][A-Za-z ]+)"
)
COMBAT = re.compile(
    r"AC (?P<ac>\d+) Initiative (?P<initiative>[+-]\d+) \(\d+\) "
    r"HP (?P<average>\d+) \((?P<dice>[^)]+)\) Speed (?P<speed>.+)"
)
DICE = re.compile(r"(?P<count>\d+)d(?P<size>\d+)(?: (?P<sign>[+-]) (?P<bonus>\d+))?")
ABILITY = re.compile(r"(Str|Dex|Con|Int|Wis|Cha)\s+(\d+) ([+-]\d+) ([+-]\d+)")
DETAILS = re.compile(
    r"(?:Skills (?P<skills>.+?) )?"
    r"(?:Vulnerabilities (?P<vulnerabilities>.+?) )?"
    r"(?:Resistances (?P<resistances>.+?) )?"
    r"(?:Immunities (?P<immunities>.+?) )?"
    r"Senses (?:(?P<senses>.+?); )?Passive Perception (?P<passive>\d+) "
    r"Languages (?P<languages>.+?) "
    r"CR (?P<cr>[\d/]+) \(XP (?P<xp>[\d,]+); PB \+(?P<pb>\d+)\)"
)
ENTRY = re.compile(
    r"(?P<name>[A-Z][A-Za-z’-]*(?: (?:[A-Z][A-Za-z’-]*|of|the|and))*(?: \([^)]+\))?)\. (?P<text>.+)"
)
ATTACK = re.compile(
    r"(?P<type>Melee|Ranged|Melee or Ranged) Attack Roll: (?P<bonus>[+-]\d+)(?: \([^)]*\))?, "
    r"(?:reach (?P<reach>\d+) (?:ft\.|feet))?(?: or )?"
    r"(?:range (?P<normal>\d+)(?:/(?P<long>\d+))? (?:ft\.|feet))?"
)
DAMAGE = re.compile(r"(?P<flat>\d+)(?: \((?P<dice>[^)]+)\))? (?P<type>[A-Z][a-z]+) damage")
ALTERNATIVE = re.compile(r"(?:, |—)or (?P<damage>\d[^.—]*? damage) if (?P<condition>[^.—]+)—?")
CHARGE = re.compile(
    r"If (?P<condition>[^.]+?), the target takes an extra (?P<damage>\d[^.]*? damage)"
)
SAVE = re.compile(r"(?P<ability>[A-Z][a-z]+) Saving Throw: DC (?P<dc>\d+)")


def _plain(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"(?<!\d)[−–](?= ?\d)", "-", text)).strip()


def _dice(text: str) -> dict[str, int]:
    match = DICE.fullmatch(text)
    if match is None:
        raise ValueError(f"{text!r} is not a dice expression")
    bonus = int(match["bonus"] or 0) * (-1 if match["sign"] == "-" else 1)
    return {"diceCount": int(match["count"]), "diceSize": int(match["size"]), "bonus": bonus}


def _speeds(text: str) -> dict[str, Any]:
    text, _, note = text.partition(" (")
    speeds: dict[str, Any] = {}
    for part in text.split(", "):
        match = re.fullmatch(
            r"(?:(?P<modes>[A-Z][a-z]+(?: or [A-Z][a-z]+)?) )?(?P<feet>\d+) ft\.", part
        )
        if match is None:
            raise ValueError(f"{part!r} is not a speed")
        for mode in (match["modes"] or "walking").casefold().split(" or "):
            speeds[mode] = int(match["feet"])
    return {"speeds": speeds, **({"speedNote": note.removesuffix(")")} if note else {})}


def _details(name: str, text: str) -> dict[str, Any]:
    match = DETAILS.fullmatch(text)
    if match is None:
        raise ValueError(f"{name} has an unreadable detail block: {text!r}")
    immunities = [entry for entry in re.split(r"[,;] ", match["immunities"] or "") if entry]
    numerator, _, denominator = match["cr"].partition("/")
    senses = {}
    for sense in re.split(r", |; ", match["senses"] or ""):
        if sense:
            kind, feet = re.fullmatch(r"([A-Z][a-z]+) (\d+) ft\.", sense).groups()  # type: ignore[union-attr]
            senses[kind.casefold()] = int(feet)
    return {
        "skills": {
            _slug(skill): int(bonus)
            for skill, bonus in re.findall(r"([A-Z][A-Za-z ]+?) ([+-]\d+)", match["skills"] or "")
        },
        "damageVulnerabilities": (match["vulnerabilities"] or "").casefold().split(", ")
        if match["vulnerabilities"]
        else [],
        "damageResistances": match["resistances"].casefold().split(", ")
        if match["resistances"]
        else [],
        "damageImmunities": [entry.casefold() for entry in immunities if entry not in CONDITIONS],
        "conditionImmunities": [
            f"srd521.condition.{entry.casefold()}" for entry in immunities if entry in CONDITIONS
        ],
        "senses": senses,
        "passivePerception": int(match["passive"]),
        "languages": match["languages"],
        "challengeRating": int(numerator) / int(denominator or 1),
        "challengeRatingLabel": match["cr"],
        "experiencePoints": int(match["xp"].replace(",", "")),
        "proficiencyBonus": int(match["pb"]),
    }


def _damage(text: str, **details: Any) -> dict[str, Any]:
    match = DAMAGE.fullmatch(text)
    if match is None:
        raise ValueError(f"{text!r} is not a damage roll")
    dice = _dice(match["dice"]) if match["dice"] else {"flat": int(match["flat"]), "bonus": 0}
    return {**dice, "type": match["type"].casefold(), **details}


def _damages(text: str) -> list[dict[str, Any]]:
    """The damage at the start of a hit, then what can be added to it or used in its place."""
    first = DAMAGE.match(text)
    if first is None:
        return []
    damages = [_damage(first[0])]
    rest = text[first.end() :]
    if alternative := ALTERNATIVE.match(rest):
        damages.append(
            _damage(
                alternative["damage"],
                replacesFirst=True,
                condition=alternative["condition"].strip(),
            )
        )
        rest = rest[alternative.end() :]
    if rest.lstrip().startswith("plus "):
        added = DAMAGE.match(rest.lstrip().removeprefix("plus "))
        if added is None:
            raise ValueError(f"{text!r} adds damage that cannot be read")
        damages.append(_damage(added[0]))
    if charge := CHARGE.search(text):
        damages.append(_damage(charge["damage"], condition=charge["condition"]))
    return damages


def _attack(name: str, text: str) -> dict[str, Any]:
    """The rolls of an attack; everything else stays in the text of the action."""
    match = ATTACK.match(text)
    if match is None:
        return {}
    if match["reach"] is None and match["normal"] is None:
        raise ValueError(f"{name} has no reach or range")
    damages = _damages(text.partition("Hit: ")[2])
    if not damages:
        raise ValueError(f"{name} has unreadable damage")
    normal = int(match["normal"] or 0)
    return {
        "attack": {
            "attackType": "melee" if match["reach"] else "ranged",
            "attackBonus": int(match["bonus"]),
            **({"reach": int(match["reach"])} if match["reach"] else {}),
            **(
                {"range": {"normal": normal, "long": int(match["long"] or normal)}}
                if normal
                else {}
            ),
            "damages": damages,
        }
    }


def _saving_throw(text: str) -> dict[str, Any]:
    match = SAVE.search(text)
    if match is None:
        return {}
    damages = _damages(text.partition("Failure: ")[2])
    return {
        "savingThrow": {
            "ability": match["ability"].casefold(),
            "difficultyClass": int(match["dc"]),
            "onSuccess": "half" if "Success: Half damage" in text else "none",
            "damages": damages,
        }
    }


def _entries(name: str, nodes: list[dict[str, Any]]) -> dict[str, list[dict[str, Any]]]:
    sections: dict[str, list[dict[str, Any]]] = {}
    entries: list[dict[str, Any]] = []
    for node in nodes:
        text = _plain(node["normalizedText"])
        if text in SECTIONS:
            entries = sections.setdefault(SECTIONS[text], [])
            continue
        match = ENTRY.fullmatch(text)
        if match is not None:
            entries.append({"name": match["name"], "text": match["text"]})
        elif entries:
            entries[-1]["text"] += f" {text}"
        else:
            raise ValueError(f"{name} has text outside its sections: {text!r}")
    for entry in [entry for group in sections.values() for entry in group]:
        text = entry["text"]
        if len(ATTACK.findall(text)) > 1:
            raise ValueError(f"{name} has two attacks in {entry['name']!r}")
        entry.update(_attack(f"{name}: {entry['name']}", text))
        entry.update(_saving_throw(text))
    if not sections.get("actions"):
        raise ValueError(f"{name} has no actions")
    return sections


def parse_animal(nodes: list[dict[str, Any]]) -> dict[str, Any]:
    name = nodes[0]["normalizedText"]
    texts = [_plain(node["normalizedText"]) for node in nodes]
    kind = KIND.fullmatch(texts[1])
    combat = COMBAT.fullmatch(texts[2])
    table = next((text for text in texts if text.startswith("MOD SAVE")), "")
    abilities = ABILITY.findall(table)
    if kind is None or combat is None or [entry[0] for entry in abilities] != list(ABILITIES):
        raise ValueError(f"{name} has an incomplete stat block")
    if any(int(modifier) != (int(score) - 10) // 2 for _, score, modifier, _ in abilities):
        raise ValueError(f"{name} has an ability modifier that does not fit its score")
    rest = [node for node in nodes[3:] if node["kind"] != "TableNode"]
    first = next(
        index for index, node in enumerate(rest) if _plain(node["normalizedText"]) in SECTIONS
    )
    details = _details(name, " ".join(_plain(node["normalizedText"]) for node in rest[:first]))
    sources = []
    for page in sorted({int(node["parentId"][-4:]) for node in nodes}):
        own = [node for node in nodes if int(node["parentId"][-4:]) == page]
        blocks = list(dict.fromkeys(block for node in own for block in node["sourceBlocks"]))
        sources.extend(_source(blocks, page, " ".join(node["normalizedText"] for node in own)))
    dice = _dice(combat["dice"])
    return {
        "id": f"srd521.creature.{_slug(name)}",
        "kind": "creature",
        "name": {"en": name},
        "tags": ["creature", kind["type"].casefold()],
        "source": sources,
        "rules": [],
        "body": {
            "creatureType": kind["type"].casefold(),
            **({"subtype": kind["subtype"].casefold()} if kind["subtype"] else {}),
            "isSwarm": kind["swarm"] is not None,
            "size": kind["size"],
            "alignment": kind["alignment"],
            "armorClass": int(combat["ac"]),
            "initiative": int(combat["initiative"]),
            "hitPoints": {"average": int(combat["average"]), **dice},
            **_speeds(combat["speed"]),
            "abilityScores": {ABILITIES[key]: int(score) for key, score, _, _ in abilities},
            "savingThrows": {ABILITIES[key]: int(save) for key, _, _, save in abilities},
            **details,
            **_entries(name, rest[first:]),
        },
        "review": {
            "status": "STRUCTURED",
            "extractionApproved": True,
            "semanticsApproved": False,
            "testsApproved": False,
        },
    }


def parse_animals(document: dict[str, Any], expected: int = ANIMAL_COUNT) -> list[dict[str, Any]]:
    nodes = [node for node in document["nodes"] if node["kind"] != "MetadataNode"]
    start = next(i for i, node in enumerate(nodes) if node["normalizedText"] == "Animals") + 1
    starts = [
        index
        for index in range(start, len(nodes) - 1)
        if KIND.fullmatch(_plain(nodes[index + 1]["normalizedText"]))
    ]
    entities = [
        parse_animal(nodes[first:last])
        for first, last in zip(starts, [*starts[1:], len(nodes)], strict=True)
    ]
    if len({entity["id"] for entity in entities}) != expected or len(entities) != expected:
        raise ValueError(f"Expected {expected} distinct animals, found {len(entities)}")
    return entities


def main(arguments: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--extraction", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    options = parser.parse_args(arguments)
    entities = parse_animals(read_json(options.extraction / "normalized" / "document.json"))
    existing = read_json(options.output / "entities.json")
    ids = {entity["id"] for entity in entities}
    write_json(options.output / "entities" / "animals.json", entities)
    write_json(
        options.output / "entities.json",
        [entity for entity in existing if entity["id"] not in ids] + entities,
    )
    print(f"Generated {len(entities)} source-linked creature stat blocks")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
