"""Extract the ways to generate ability scores and the Class Overview table, pages 19 and 21."""

from __future__ import annotations

import argparse
import re
from collections.abc import Sequence
from pathlib import Path
from typing import Any

from srd_extract.equipment import _slug, _source
from srd_extract.io import read_json, write_json

OVERVIEW_PAGE = 19
SCORES_PAGE = 21
ABILITIES = ("strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma")
CLASSES = (
    "Barbarian",
    "Bard",
    "Cleric",
    "Druid",
    "Fighter",
    "Monk",
    "Paladin",
    "Ranger",
    "Rogue",
    "Sorcerer",
    "Warlock",
    "Wizard",
)
DICE = {"count": 4, "size": 6, "keepHighest": 3}


def _class_id(name: str) -> str:
    return f"srd521.class.{_slug(name)}"


def _rule(slug: str, name: str, source: list[dict[str, Any]], body: dict[str, Any]) -> Any:
    return {
        "id": f"srd521.rule.{slug}",
        "kind": "rule",
        "name": {"en": name},
        "tags": ["character-creation"],
        "source": source,
        "rules": [],
        "body": body,
        "review": {
            "status": "STRUCTURED",
            "extractionApproved": True,
            "semanticsApproved": False,
            "testsApproved": False,
        },
    }


def _between(raw_page: dict[str, Any], first: str, last: str) -> list[dict[str, Any]]:
    """The text blocks after the one that starts with `first` and before `last`."""
    blocks = raw_page["blocks"]
    starts = [
        next(i for i, block in enumerate(blocks) if block["text"].startswith(text))
        for text in (first, last)
    ]
    return list(blocks[starts[0] + 1 : starts[1]])


def _cells(blocks: Sequence[dict[str, Any]]) -> list[str]:
    return [line.strip() for block in blocks for line in block["text"].splitlines()]


def _evidence(blocks: Sequence[dict[str, Any]], page: int) -> list[dict[str, Any]]:
    return _source([block["block_id"] for block in blocks], page, " ".join(_cells(blocks)))


def parse_class_overview(raw_page: dict[str, Any]) -> dict[str, Any]:
    blocks = _between(raw_page, "Class Overview", "Write Your Level")
    text = " ".join(_cells(blocks))
    rows = re.split(rf"\b({'|'.join(CLASSES)})\b", text)
    ability = "|".join(name.title() for name in ABILITIES)
    classes: dict[str, Any] = {}
    for name, row in zip(rows[1::2], rows[2::2], strict=True):
        match = re.match(
            rf" (?P<likes>.+?) (?P<ability>(?:{ability})(?: (?:or|and) (?:{ability}))?)"
            r" (?P<complexity>Low|Average|High)\b",
            row,
        )
        if match is None:
            raise ValueError(f"The Class Overview row of {name} does not match: {row!r}")
        classes[_class_id(name)] = {
            "likes": match["likes"],
            "primaryAbility": match["ability"],
            "complexity": match["complexity"].casefold(),
        }
    if list(classes) != [_class_id(name) for name in CLASSES]:
        raise ValueError(f"Expected one Class Overview row per class, found {list(classes)}")
    return dict(
        _rule(
            "class-overview",
            "Class Overview",
            _evidence(blocks, OVERVIEW_PAGE),
            {"classes": classes},
        )
    )


def parse_ability_scores(document: dict[str, Any], raw_page: dict[str, Any]) -> dict[str, Any]:
    nodes = document["nodes"]
    heading = next(
        i for i, node in enumerate(nodes) if node["normalizedText"] == "Generate Your Scores"
    )
    node = nodes[heading + 1]
    text = node["normalizedText"]
    array = re.search(r"Standard Array\. .*? abilities: (?P<scores>\d+(?:, \d+){5})\.", text)
    dice = re.search(r"Random Generation\. Roll four d6s .*? highest three dice\.", text)
    points = re.search(r"Point Cost\. You have (?P<points>\d+) points to spend", text)
    if array is None or dice is None or points is None:
        raise ValueError("The ways to generate ability scores do not match the expected text")
    standard = [int(score) for score in array["scores"].split(", ")]

    cost_blocks = _between(raw_page, "Ability Score Point Costs", "Assign Ability Scores")
    numbers = [int(cell) for cell in _cells(cost_blocks) if cell.isdecimal()]
    costs = dict(sorted(zip(numbers[::2], numbers[1::2], strict=True)))
    if list(costs) != list(range(8, 16)):
        raise ValueError(f"The point costs need one entry for each score from 8 to 15: {costs}")

    class_blocks = _between(raw_page, "Standard Array by Class", "Adjust Ability Scores")[1:]
    by_class: dict[str, dict[str, int]] = {}
    for block in class_blocks:
        name, *scores = _cells([block])
        by_class[_class_id(name)] = dict(zip(ABILITIES, map(int, scores), strict=True))
    if list(by_class) != [_class_id(name) for name in CLASSES] or any(
        sorted(scores.values(), reverse=True) != standard for scores in by_class.values()
    ):
        raise ValueError("Every class needs one suggestion that uses each Standard Array score")
    return dict(
        _rule(
            "ability-scores",
            "Generate Your Scores",
            [
                *_source(node["sourceBlocks"], SCORES_PAGE, text),
                *_evidence(cost_blocks, SCORES_PAGE),
                *_evidence(class_blocks, SCORES_PAGE),
            ],
            {
                "text": text,
                "standardArray": {"scores": standard, "byClass": by_class},
                "pointCost": {
                    "points": int(points["points"]),
                    "costs": {str(score): cost for score, cost in costs.items()},
                },
                "randomGeneration": {
                    "dice": DICE,
                    "minimum": DICE["keepHighest"],
                    "maximum": DICE["keepHighest"] * DICE["size"],
                },
            },
        )
    )


def main(arguments: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--extraction", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    options = parser.parse_args(arguments)
    pages = options.extraction / "raw" / "pages"
    entities = [
        parse_class_overview(read_json(pages / f"{OVERVIEW_PAGE:04d}.json")),
        parse_ability_scores(
            read_json(options.extraction / "normalized" / "document.json"),
            read_json(pages / f"{SCORES_PAGE:04d}.json"),
        ),
    ]
    existing = read_json(options.output / "entities.json")
    ids = {entity["id"] for entity in entities}
    write_json(options.output / "entities" / "ability-scores.json", entities)
    write_json(
        options.output / "entities.json",
        [entity for entity in existing if entity["id"] not in ids] + entities,
    )
    print("Generated the ability score methods and the Class Overview")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
