"""Tests for DashScope/strict OpenAI-compat tool ``function.arguments`` coercion."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import pytest

# Load implementation without importing ``kosong`` package (avoids full dependency graph).
_MOD = Path(__file__).resolve().parents[1] / "src/kosong/contrib/chat_provider/tool_arguments_json.py"
_spec = importlib.util.spec_from_file_location("tool_arguments_json", _MOD)
assert _spec and _spec.loader
_tools = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_tools)
coerce_openai_tool_function_arguments_json = _tools.coerce_openai_tool_function_arguments_json


@pytest.mark.parametrize(
    ("raw", "expect_parsed"),
    [
        (None, {}),
        ("", {}),
        ("  ", {}),
        ('{"a":1}', {"a": 1}),
        ("[]", []),
    ],
)
def test_coerce_produces_valid_strict_json(raw: object, expect_parsed: object) -> None:
    out = coerce_openai_tool_function_arguments_json(raw)
    parsed = json.loads(out)
    assert parsed == expect_parsed


def test_coerce_dict_rejects_nan_for_strict_json_wire() -> None:
    out = coerce_openai_tool_function_arguments_json({"x": float("nan")})
    assert out == "{}"


def test_coerce_string_strips_nonstandard_json_emitted_by_python() -> None:
    # json.dumps with allow_nan=True (default) would produce {"a":NaN} which is invalid RFC JSON.
    nasty = json.dumps({"a": float("nan")})
    assert "NaN" in nasty
    out = coerce_openai_tool_function_arguments_json(nasty)
    assert out == "{}"
