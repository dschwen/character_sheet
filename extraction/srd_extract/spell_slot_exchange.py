"""Rules for features that trade spell slots and uses of a resource for each other."""

from __future__ import annotations

from typing import Any


def slot_for_resource_rule(
    rule_id: str,
    label: str,
    resource_id: str,
    *,
    amount: int | None = None,
    per_slot_level: int | None = None,
    when: dict[str, Any] | None = None,
    instructions: list[str] | None = None,
) -> dict[str, Any]:
    """Spend any spell slot to regain uses, a fixed number or one for each slot level."""
    if (amount is None) == (per_slot_level is None):
        raise ValueError("A slot exchange gives a fixed amount or an amount per slot level")
    gain = {"amount": amount} if per_slot_level is None else {"perSlotLevel": per_slot_level}
    return {
        "id": rule_id,
        "type": "grant-action",
        "target": f"action.{rule_id}",
        "when": when
        or {
            "kind": "compare",
            "op": "lt",
            "left": {"kind": "ref", "path": f"{resource_id}.current"},
            "right": {"kind": "ref", "path": f"{resource_id}.maximum"},
        },
        "parameters": {
            "label": label,
            "actionEconomy": "no-action",
            "spendsSpellSlot": True,
            "restoresResource": {"resourceId": resource_id, **gain},
            **({"assistedInstructions": instructions} if instructions else {}),
        },
        "automationLevel": "state-automated",
    }


def resource_for_slot_rule(
    rule_id: str,
    label: str,
    resource_id: str,
    class_id: str,
    costs: list[tuple[int, int, int]],
    *,
    action_economy: str,
    limit_id: str | None = None,
) -> dict[str, Any]:
    """Spend uses to gain a slot. Each cost is (slot level, uses, minimum class level)."""
    available: dict[str, Any] = {
        "kind": "resourceAvailable",
        "resourceId": resource_id,
        "minimum": min(cost for _, cost, _ in costs),
    }
    if limit_id is not None:
        available = {
            "kind": "all",
            "args": [available, {"kind": "resourceAvailable", "resourceId": limit_id}],
        }
    return {
        "id": rule_id,
        "type": "grant-action",
        "target": f"action.{rule_id}",
        "when": available,
        "parameters": {
            "label": label,
            "actionEconomy": action_economy,
            "resourceId": resource_id,
            "createsSpellSlot": {
                "classId": class_id,
                "options": [
                    {"slotLevel": level, "cost": cost, "minimumClassLevel": minimum}
                    for level, cost, minimum in costs
                ],
            },
            **({} if limit_id is None else {"alsoSpends": {"resourceId": limit_id, "amount": 1}}),
        },
        "automationLevel": "state-automated",
    }
