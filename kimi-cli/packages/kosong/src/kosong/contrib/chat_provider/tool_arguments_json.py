"""Normalize OpenAI ``function.arguments`` payloads for strict JSON gateways (DashScope Coding, etc.)."""

from __future__ import annotations

import json
from typing import Any


def coerce_openai_tool_function_arguments_json(arguments: Any) -> str:
    """Return a compact JSON string for ``function.arguments`` acceptable to strict gateways (e.g. DashScope Coding).

    OpenAI-compatible APIs specify ``arguments`` as JSON text. Python's ``json.dumps`` defaults to
    ``allow_nan=True``, which can emit invalid RFC JSON ``NaN``/``Infinity`` and trigger
    ``function.arguments … must be in JSON format`` on some providers.

    Intended for outbound requests only; preserves JSON shape (object/array) when parseable.
    """

    def _json_dumps_strict(value: Any) -> str:
        try:
            return json.dumps(
                value, ensure_ascii=False, separators=(",", ":"), allow_nan=False
            )
        except (TypeError, ValueError):
            return "{}"

    def _finalize_arguments_wire(s: str) -> str:
        try:
            parsed = json.loads(s)
        except json.JSONDecodeError:
            return "{}"
        return _json_dumps_strict(parsed)

    def _coerce_args_string(s: str) -> str:
        cur = s.strip()
        if not cur:
            return "{}"
        # Peel JSON strings that wrap another JSON literal (double-encoding from some clients).
        for _ in range(8):
            try:
                parsed = json.loads(cur)
            except json.JSONDecodeError:
                break
            if isinstance(parsed, str):
                inner = parsed.strip()
                if inner.startswith(("{", "[", '"')) or inner in ("null", "true", "false"):
                    cur = inner
                    continue
                return "{}"
            if parsed is None:
                return "{}"
            if isinstance(parsed, (dict, list)):
                return _json_dumps_strict(parsed)
            return _json_dumps_strict({"value": parsed})
        if cur.startswith("```"):
            cur = (
                cur.removeprefix("```json")
                .removeprefix("```JSON")
                .removeprefix("```")
                .removesuffix("```")
                .strip()
            )
        try:
            parsed2 = json.loads(cur)
        except json.JSONDecodeError:
            return "{}"
        if isinstance(parsed2, dict):
            return _json_dumps_strict(parsed2)
        if isinstance(parsed2, list):
            return _json_dumps_strict(parsed2)
        if parsed2 is None:
            return "{}"
        if isinstance(parsed2, str):
            try:
                parsed3 = json.loads(parsed2.strip())
                if isinstance(parsed3, dict):
                    return _json_dumps_strict(parsed3)
            except json.JSONDecodeError:
                pass
            return "{}"
        return _json_dumps_strict({"value": parsed2})

    if arguments is None:
        return "{}"
    if isinstance(arguments, dict):
        return _json_dumps_strict(arguments)
    if isinstance(arguments, list):
        return _json_dumps_strict(arguments)
    if not isinstance(arguments, str):
        return _json_dumps_strict(arguments)
    return _finalize_arguments_wire(_coerce_args_string(arguments))


__all__ = ["coerce_openai_tool_function_arguments_json"]
