"""Annotate the damage that a spell deals when it is cast, read from its pinned description."""

from __future__ import annotations

import argparse
import re
from copy import deepcopy
from pathlib import Path
from typing import Any

from srd_extract.io import read_json, write_json

# Reviewed lists: a description alone does not say which of its rolls belong to the casting.
ATTACK_SPELLS = [
    "acid-arrow",
    "arcane-hand",
    "arcane-sword",
    "chill-touch",
    "chromatic-orb",
    "conjure-fey",
    "eldritch-blast",
    "fire-bolt",
    "flame-blade",
    "guiding-bolt",
    "ice-knife",
    "poison-spray",
    "produce-flame",
    "ray-of-frost",
    "ray-of-sickness",
    "scorching-ray",
    "shocking-grasp",
    "sorcerous-burst",
    "spiritual-weapon",
    "starry-wisp",
    "vampiric-touch",
]
SAVE_SPELLS = [
    "acid-splash",
    "befuddlement",
    "black-tentacles",
    "blade-barrier",
    "blight",
    "burning-hands",
    "call-lightning",
    "chain-lightning",
    "circle-of-death",
    "cloudkill",
    "cone-of-cold",
    "contagion",
    "disintegrate",
    "dissonant-whispers",
    "finger-of-death",
    "fire-storm",
    "fireball",
    "flame-strike",
    "freezing-sphere",
    "harm",
    "hellish-rebuke",
    "ice-knife",
    "ice-storm",
    "incendiary-cloud",
    "inflict-wounds",
    "insect-plague",
    "lightning-bolt",
    "meteor-swarm",
    "mind-spike",
    "moonbeam",
    "phantasmal-killer",
    "sacred-flame",
    "shatter",
    "sunbeam",
    "sunburst",
    "thunderwave",
    "tsunami",
    "vicious-mockery",
    "vitriolic-sphere",
    "wall-of-fire",
    "wall-of-ice",
    "wall-of-thorns",
    "weird",
    "wind-wall",
]
AUTOMATIC_SPELLS = ("heat-metal", "magic-missile")
# The dice are part of a weapon hit, so a Critical Hit of that weapon doubles them.
WEAPON_HIT_SPELLS = ("divine-smite", "searing-smite", "shining-smite")
# Nothing is rolled at the casting itself.
LATER_SPELLS = [
    "dragon-s-breath",
    "ensnaring-strike",
    "flaming-sphere",
    "hunter-s-mark",
    "spike-growth",
    "spirit-guardians",
    "web",
]
# Separate rolls of one casting: the sentence that counts them, and the one that adds more.
NUMBERS = {"one": 1, "three": 3}
ROLLS = {
    "magic-missile": (
        "Dart",
        r"You create (three) glowing darts",
        r"(one) more dart for each spell slot",
    ),
    "scorching-ray": (
        "Ray",
        r"You hurl (three) fiery rays",
        r"(one) additional ray for each spell slot",
    ),
}
NOTES = {
    "chromatic-orb": r"If you roll the same number .*?make a new damage roll\.",
    "sorcerous-burst": r"If you roll an 8 .*?spellcasting ability modifier\.",
}
ABILITY = r"(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw"
TAIL = re.compile(r"Using a Higher-Level Spell Slot\.|Cantrip Upgrade\.")
DAMAGE = re.compile(
    r"(?P<count>\d+)d(?P<size>\d+)(?: \+ (?P<flat>\d+))? "
    r"(?:(?P<type>[A-Z][a-z]+) damage|damage of (?P<choice>the chosen type|a type you choose))"
    r"|(?P<type2>[A-Z][a-z]+) damage equal to (?P<count2>\d+)d(?P<size2>\d+) "
    r"plus your spellcasting ability modifier"
)
INCREASE = re.compile(
    r"(?P<what>[^.]*?) increases? by (?P<count>\d+)d(?P<size>\d+) "
    r"(?:and the damage of the Grasping Hand increases by \d+d\d+ )?"
    r"for (?:each|every) (?:spell )?slot level above (?P<level>\d+)"
)
UPGRADE = re.compile(
    r"increases by 1d(\d+) when you reach levels 5 \(2d\1\), 11 \(3d\1\), and 17 \(4d\1\)"
)


def _types(name: str, base: str) -> list[str]:
    match = re.search(r"[Cc]hoose:? ((?:[A-Z][a-z]+, )+or [A-Z][a-z]+)", base)
    if match is None:
        raise ValueError(f"{name} does not list its damage types")
    return [entry.casefold() for entry in re.split(r", (?:or )?", match[1])]


def _entry(name: str, match: re.Match[str], base: str) -> dict[str, Any]:
    types = _types(name, base) if match["choice"] else None
    return {
        "diceCount": int(match["count"] or match["count2"]),
        "diceSize": int(match["size"] or match["size2"]),
        "type": types[0] if types else (match["type"] or match["type2"]).casefold(),
        **({"types": types} if types else {}),
        **({"flatBonus": int(match["flat"])} if match["flat"] else {}),
        **({"addSpellcastingModifier": True} if match["count2"] else {}),
    }


def _sentence(name: str, base: str, start: str = "") -> list[dict[str, Any]]:
    """The damage of the first sentence that deals any, after the phrase that introduces it."""
    position = base.find(start)
    if position < 0:
        raise ValueError(f"{name} source has changed: no {start!r}")
    for sentence in re.split(r"(?<=\.) ", base[position:]):
        if matches := list(DAMAGE.finditer(sentence)):
            entries = [_entry(name, match, base) for match in matches]
            for entry, match in zip(entries[1:], matches[1:], strict=True):
                if sentence[match.end() :].startswith(" at the end of its next turn"):
                    entry["timing"] = "at the end of its next turn"
            return entries
    raise ValueError(f"{name} source has changed: no damage")


def _scale(name: str, level: int, tail: str, entries: list[dict[str, Any]]) -> None:
    if level == 0:
        sizes = {str(entry["diceSize"]) for entry in entries}
        upgrade = UPGRADE.search(tail)
        if name != "eldritch-blast" and (upgrade is None or {upgrade[1]} != sizes):
            raise ValueError(f"{name} cantrip upgrade has changed")
        return
    scaled = False
    for match in INCREASE.finditer(tail):
        if "healing" in match["what"].casefold():
            continue
        named = [entry for entry in entries if f"{entry['type'].title()} damage" in match["what"]]
        chosen = entries[:1] if "initial damage" in match["what"] else named or entries
        for entry in chosen:
            if int(match["size"]) != entry["diceSize"] or int(match["level"]) != level:
                raise ValueError(f"{name} damage scaling has changed")
            entry["dicePerSlotLevel"] = int(match["count"])
        scaled = True
    if not scaled and name not in ROLLS and re.search(r"damage[^.]* increase", tail):
        raise ValueError(f"{name} has damage scaling that cannot be read")


def spell_damage(name: str, level: int, description: str) -> dict[str, Any]:
    """What a casting rolls: its damage entries and, when there are several, the separate rolls."""
    tail = TAIL.search(description)
    base, higher = (
        (description[: tail.start()], description[tail.end() :]) if tail else (description, "")
    )
    entries: list[dict[str, Any]] = []
    if name in ATTACK_SPELLS:
        found = _sentence(name, base, "On a hit, ")
        for entry in found:
            entry["trigger"] = "hit"
        if "On a miss, " in base:
            if "half as much of the initial damage only" not in base:
                raise ValueError(f"{name} damage on a miss has changed")
            found[0]["onMiss"] = "half"
        entries += found
    if name in SAVE_SPELLS:
        start = "Hit or miss, " if name in ATTACK_SPELLS else ""
        part = base[base.find(start) :]
        ability = re.search(ABILITY, part)
        if ability is None:
            raise ValueError(f"{name} source has changed: no saving throw")
        success = (
            "half" if re.search(r"half as much damage|half the initial damage", part) else "none"
        )
        for entry in _sentence(name, part):
            later = "timing" in entry
            entry["trigger"] = "save"
            entry["savingThrow"] = {
                "ability": ability[1].casefold(),
                "onSuccess": "none" if later else success,
            }
            entries.append(entry)
    for names, trigger in (
        (AUTOMATIC_SPELLS, "automatic"),
        (WEAPON_HIT_SPELLS, "weapon-hit"),
        (LATER_SPELLS, "later"),
    ):
        if name in names:
            found = _sentence(name, base)
            if trigger == "weapon-hit" and "from the attack" not in base:
                raise ValueError(f"{name} no longer adds to the attack")
            entries += [{**entry, "trigger": trigger} for entry in found]
    _scale(name, level, higher, entries)
    result: dict[str, Any] = {"damage": entries}
    if name in NOTES:
        note = re.search(NOTES[name], base)
        if note is None:
            raise ValueError(f"{name} note has changed")
        result["damageNote"] = note[0]
    if name in ROLLS:
        label, count, more = ROLLS[name]
        first, added = re.search(count, base), re.search(more, higher)
        if first is None or added is None:
            raise ValueError(f"{name} number of rolls has changed")
        result["rollsPerCast"] = {
            "label": label,
            "count": NUMBERS[first[1]],
            "perSlotLevel": NUMBERS[added[1]],
        }
    return result


SPELLS = {
    *ATTACK_SPELLS,
    *SAVE_SPELLS,
    *AUTOMATIC_SPELLS,
    *WEAPON_HIT_SPELLS,
    *LATER_SPELLS,
}


def annotate_spell_damage(entities: list[dict[str, Any]]) -> list[dict[str, Any]]:
    result = deepcopy(entities)
    for entity in result:
        name = entity["id"].removeprefix("srd521.spell.")
        if entity["kind"] == "spell" and name in SPELLS:
            body = entity["body"]
            body.update(spell_damage(name, body["level"], body["description"]))
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path)
    options = parser.parse_args()
    for path in [
        options.output / "entities.json",
        *sorted((options.output / "entities").glob("*.json")),
    ]:
        before = read_json(path)
        after = annotate_spell_damage(before)
        if after != before:
            write_json(path, after)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
