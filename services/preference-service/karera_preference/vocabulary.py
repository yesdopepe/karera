"""The closed list of job facts that preferences are learned over."""

import json
from importlib.resources import files
from typing import Any, Final

_source: dict[str, Any] = json.loads(files(__package__).joinpath("vocabulary.json").read_text(encoding="utf-8"))

VOCABULARY_VERSION: Final[str] = _source["version"]
VALUES: Final[dict[str, tuple[str, ...]]] = {name: tuple(entry["values"]) for name, entry in _source["dimensions"].items()}
FEATURES: Final[tuple[tuple[str, str], ...]] = tuple((name, value) for name, values in VALUES.items() for value in values)
FEATURE_INDEX: Final[dict[tuple[str, str], int]] = {feature: index for index, feature in enumerate(FEATURES)}
