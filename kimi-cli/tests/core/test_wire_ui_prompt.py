from kimi_cli.soul.wire_ui_prompt import (
    WIRE_UI_MARKER,
    ensure_wire_ui_system_prompt,
)


def test_wire_ui_supplement_once() -> None:
    base = "Hello"
    once = ensure_wire_ui_system_prompt(base)
    twice = ensure_wire_ui_system_prompt(once)
    assert WIRE_UI_MARKER in once
    assert once == twice
