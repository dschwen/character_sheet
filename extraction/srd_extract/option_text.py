"""Read the paragraph of one option from the feature that offers it."""

from collections.abc import Sequence
from typing import Any


def option_text(feature: dict[str, Any], name: str, names: Sequence[str]) -> str:
    """Each option starts with its name and a period and ends where the next one starts."""
    text = " ".join(node["normalizedText"] for node in feature["bodyNodes"])
    starts = {option: text.find(f"{option}. ") for option in names}
    start = starts.get(name, -1)
    if start < 0:
        raise ValueError(f"The feature text does not describe the option {name!r}")
    end = min((other for other in starts.values() if other > start), default=len(text))
    return text[start + len(name) + 2 : end].strip()
