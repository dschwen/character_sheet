import json
from pathlib import Path
from typing import Any

from srd_extract.invocation_targets import (
    PREFIX,
    apply_targets,
    spell_ids_by_name,
    targeted_options,
)

ENTITIES = Path(__file__).parents[2] / "packages/content-srd-5.2.1/generated/entities.json"


def _base(slug: str, text: str) -> dict[str, Any]:
    return {
        "id": PREFIX + slug,
        "kind": "class-option",
        "name": {"en": slug.title()},
        "body": {"repeatable": True, "text": text},
    }


def test_targets_replace_the_invocation_and_an_earlier_run() -> None:
    entities = json.loads(ENTITIES.read_text())
    lessons = _base(
        "lessons-of-the-first-ones", "Each time you do so, choose a different Origin feat."
    )
    stale = {**lessons, "id": f"{lessons['id']}.removed-feat"}
    targets = targeted_options([*entities, lessons])
    options = targets[lessons["id"]]
    assert len(options) == 6
    assert all(not option["body"]["repeatable"] for option in options)

    result = apply_targets([*entities, stale, lessons], targets, spell_ids_by_name(entities))
    ids = [entity["id"] for entity in result]
    assert lessons["id"] not in ids
    assert stale["id"] not in ids
    assert ids == [entity["id"] for entity in entities]


def test_cantrip_targets_follow_the_source_conditions() -> None:
    entities = json.loads(ENTITIES.read_text())
    ids = {entity["id"].removeprefix(PREFIX) for entity in entities}
    assert {"agonizing-blast.eldritch-blast", "repelling-blast.true-strike"} <= ids
    # Chill Touch has a range of Touch, and Prestidigitation deals no damage.
    assert not {"eldritch-spear.chill-touch", "agonizing-blast.prestidigitation"} & ids


def test_invocations_grant_castings_without_a_spell_slot() -> None:
    entities = json.loads(ENTITIES.read_text())
    castings = {
        entity["id"].removeprefix(PREFIX): entity["body"]["grantedCastings"][0]
        for entity in entities
        if entity["id"].startswith(PREFIX) and "grantedCastings" in entity["body"]
    }
    spells = {slug: casting["spellId"].split(".")[-1] for slug, casting in castings.items()}
    assert spells == {
        "armor-of-shadows": "mage-armor",
        "ascendant-step": "levitate",
        "fiendish-vigor": "false-life",
        "gift-of-the-depths": "water-breathing",
        "mask-of-many-faces": "disguise-self",
        "master-of-myriad-forms": "alter-self",
        "misty-visions": "silent-image",
        "one-with-shadows": "invisibility",
        "otherworldly-leap": "jump",
        "whispers-of-the-grave": "speak-with-dead",
    }
    limited = {slug: casting.get("recharge") for slug, casting in castings.items()}
    assert {slug for slug, recharge in limited.items() if recharge} == {"gift-of-the-depths"}
    assert castings["gift-of-the-depths"]["recharge"] == "long-rest"
    assert castings["mask-of-many-faces"]["guidance"] == [
        "You can cast Disguise Self without expending a spell slot."
    ]
