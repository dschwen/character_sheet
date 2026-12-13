"""Extract the language tables and every character's starting languages from SRD page 20."""

from __future__ import annotations

import argparse
import re
from collections.abc import Sequence
from pathlib import Path
from typing import Any

from srd_extract.equipment import _slug, _source
from srd_extract.io import read_json, write_json

PAGE = 20
STANDARD_COUNT = 10
RARE_COUNT = 9
RULE_ID = "srd521.rule.languages"
COMMON_ID = "srd521.language.common"
NUMBER_WORDS = {"one": 1, "two": 2, "three": 3}


def _review() -> dict[str, Any]:
    return {
        "status": "STRUCTURED",
        "extractionApproved": True,
        "semanticsApproved": False,
        "testsApproved": False,
    }


def _language_names(raw_page: dict[str, Any], block_ids: Sequence[str]) -> list[str]:
    """Read table cells, which the PDF keeps as separate lines."""
    blocks = {block["block_id"]: block["text"] for block in raw_page["blocks"]}
    cells = [cell.strip() for block_id in block_ids for cell in blocks[block_id].splitlines()]
    return [
        cell.rstrip("*")
        for cell in cells
        if cell and cell != "Language" and not re.fullmatch(r"1d12|—|\d+(?:–\d+)?", cell)
    ]


def parse_languages(document: dict[str, Any], raw_page: dict[str, Any]) -> list[dict[str, Any]]:
    nodes = document["nodes"]
    index = {node["normalizedText"]: position for position, node in enumerate(nodes)}
    entries: list[dict[str, Any]] = []
    for category, count in (("standard", STANDARD_COUNT), ("rare", RARE_COUNT)):
        table = nodes[index[f"{category.title()} Languages"] + 1]
        names = _language_names(raw_page, table["sourceBlocks"])
        if len(names) != count:
            raise ValueError(f"Expected {count} {category} languages, found {names}")
        source = _source(table["sourceBlocks"], PAGE, table["normalizedText"])
        entries.extend(
            {
                "id": f"srd521.language.{_slug(name)}",
                "kind": "language",
                "name": {"en": name},
                "tags": ["language", category],
                "source": source,
                "rules": [],
                "body": {"category": category},
                "review": _review(),
            }
            for name in names
        )
    if entries[0]["id"] != COMMON_ID or len({entry["id"] for entry in entries}) != len(entries):
        raise ValueError("The language tables need distinct languages that start with Common")

    rule = nodes[index["Choose Languages"] + 1]
    text = rule["normalizedText"]
    match = re.search(r"Common plus (?P<count>\w+) languages .*? Standard Languages table", text)
    if match is None:
        raise ValueError("The starting languages do not match the expected text")
    entries.append(
        {
            "id": RULE_ID,
            "kind": "rule",
            "name": {"en": "Languages"},
            "tags": ["language"],
            "source": _source(rule["sourceBlocks"], PAGE, text),
            "rules": [],
            "body": {
                "text": text,
                "languageGrant": {
                    "languageIds": [COMMON_ID],
                    "choice": {
                        "count": NUMBER_WORDS[match["count"]],
                        "categories": ["standard"],
                    },
                },
            },
            "review": _review(),
        }
    )
    return entries


def language_grant(text: str) -> dict[str, Any] | None:
    """Read the languages that a class feature grants."""
    fixed = re.search(r"You know (?P<name>Druidic|Thieves’ Cant)\b", text)
    chosen = re.search(
        r"(?:know|and) (?P<count>one|two) (?:other )?languages? of your choice"
        r".*? from the language tables",
        text,
    )
    if fixed is None and chosen is None:
        return None
    return {
        "languageIds": [f"srd521.language.{_slug(fixed['name'])}"] if fixed else [],
        **(
            {
                "choice": {
                    "count": NUMBER_WORDS[chosen["count"]],
                    "categories": ["standard", "rare"],
                }
            }
            if chosen
            else {}
        ),
    }


def main(arguments: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--extraction", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    options = parser.parse_args(arguments)
    entities = parse_languages(
        read_json(options.extraction / "normalized" / "document.json"),
        read_json(options.extraction / "raw" / "pages" / f"{PAGE:04d}.json"),
    )
    existing = read_json(options.output / "entities.json")
    ids = {entity["id"] for entity in entities}
    write_json(options.output / "entities" / "languages.json", entities)
    write_json(
        options.output / "entities.json",
        [entity for entity in existing if entity["id"] not in ids] + entities,
    )
    print(f"Generated {len(entities) - 1} source-linked languages and their rule")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
