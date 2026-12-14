"""Authoring rules for actions that roll dice or grant an amount outside the character."""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from typing import Any

Expression = dict[str, Any]


def require_phrases(name: str, nodes: Iterable[dict[str, Any]], phrases: Iterable[str]) -> None:
    """Stop when the source no longer says what the authored rule states."""
    text = " ".join(node["normalizedText"] for node in nodes)
    for phrase in phrases:
        if phrase not in text:
            raise ValueError(f"{name} source is missing: {phrase}")


def literal(value: int) -> Expression:
    return {"kind": "literal", "value": value}


def ref(path: str) -> Expression:
    return {"kind": "ref", "path": path}


def total(*parts: Expression) -> Expression:
    return {"kind": "add", "args": list(parts)}


def at_least(minimum: int, value: Expression) -> Expression:
    return {"kind": "max", "args": [literal(minimum), value]}


def by_level(path: str, base: int, steps: Sequence[tuple[int, int]]) -> Expression:
    """The value of the highest (level, value) step reached, or the base before the first."""
    result = literal(base)
    for level, value in sorted(steps):
        result = {
            "kind": "if",
            "condition": {
                "kind": "compare",
                "op": "gte",
                "left": ref(path),
                "right": literal(level),
            },
            "then": literal(value),
            "else": result,
        }
    return result


def action_roll(
    roll_id: str,
    label: str,
    dice_count: Expression,
    dice_size: Expression,
    *,
    bonus: Expression | None = None,
    saving_throw: tuple[str, str, str] | None = None,
    when: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Describe dice to roll. A saving throw is (ability, DC fact, "half" or "none" on success)."""
    roll: dict[str, Any] = {
        "id": roll_id,
        "label": label,
        "diceCount": dice_count,
        "diceSize": dice_size,
    }
    if bonus is not None:
        roll["bonus"] = bonus
    if saving_throw is not None:
        ability, fact, on_success = saving_throw
        roll["savingThrow"] = {
            "ability": ability,
            "difficultyClassFact": fact,
            "onSuccess": on_success,
        }
    if when is not None:
        roll["when"] = when
    return roll


def action_rule(
    action: str,
    action_economy: str,
    *,
    resource_id: str | None = None,
    automation_level: str = "roll-assisted",
    **parameters: Any,
) -> dict[str, Any]:
    """Describe an action that spends one use of a resource, or nothing."""
    given: dict[str, Any] = {"actionEconomy": action_economy, **parameters}
    when: dict[str, Any] = {"kind": "all", "args": []}
    if resource_id is not None:
        given.update(spends=1, resourceId=resource_id)
        when = {"kind": "resourceAvailable", "resourceId": resource_id}
    return {
        "id": f"use-{action}",
        "type": "grant-action",
        "target": f"action.{action}",
        "when": when,
        "parameters": given,
        "automationLevel": automation_level,
    }


def on_hit_damage_rule(
    action: str,
    dice_count: Expression,
    dice_size: int,
    requirements: list[str],
    *,
    when: dict[str, Any] | None = None,
    weapon_eligibility: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Describe extra damage of the weapon's type, once per turn on a hit."""
    damage: dict[str, Any] = {
        "diceSize": dice_size,
        "type": "weapon-damage-type",
        "frequency": "once-per-turn",
    }
    if weapon_eligibility is not None:
        damage["weaponEligibility"] = weapon_eligibility
    rule = action_rule(action, "on-hit", extraDamage=damage, requirements=requirements)
    rule["expression"] = dice_count
    if when is not None:
        rule["when"] = when
    return rule
