"""FastAPI dependencies for user authentication (cookie-based, multi-user)."""

from __future__ import annotations

from typing import Any

from fastapi import Depends, HTTPException, Request, status
from starlette.requests import HTTPConnection

from kimi_cli.web.db.crud import get_user_session
from kimi_cli.web.db.database import get_db

_COOKIE_NAME = "kimi_session"


def get_user_for_session_token(token: str | None) -> dict[str, Any] | None:
    """Validate a raw session token string (same value as ``kimi_session`` cookie).

    Used when the client passes the token via a query param (e.g. WebSocket ``?token=``)
    because browsers cannot set custom headers on WebSocket and cookies may be absent
    cross-origin.
    """
    if not token:
        return None
    try:
        db = get_db()
        try:
            user = get_user_session(db, token)
        finally:
            db.close()
        return user
    except Exception:
        return None


def get_current_user_http(conn: HTTPConnection) -> dict[str, Any] | None:
    """Resolve user from cookie ``kimi_session`` or ``Authorization: Bearer``.

    Works for any :class:`~starlette.requests.HTTPConnection` (including
    :class:`~fastapi.Request` and :class:`~starlette.websockets.WebSocket`).
    """
    token: str | None = None

    cookie_token = conn.cookies.get(_COOKIE_NAME)
    if cookie_token:
        token = cookie_token

    if not token:
        auth_header = conn.headers.get("authorization", "")
        if auth_header.lower().startswith("bearer "):
            token = auth_header[7:].strip() or None

    return get_user_for_session_token(token)


def get_current_user(request: Request) -> dict[str, Any] | None:
    """Return the currently authenticated user dict, or ``None``.

    Authentication sources (in priority order):
    1. Cookie ``kimi_session`` (primary, used by browser clients).
    2. ``Authorization: Bearer <token>`` header (for API / admin clients).
    """
    return get_current_user_http(request)


def require_current_user(
    user: dict[str, Any] | None = Depends(get_current_user),  # noqa: B008
) -> dict[str, Any]:
    """Require an authenticated user; raise 401 if not logged in."""
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
        )
    return user


def require_admin(
    user: dict[str, Any] = Depends(require_current_user),  # noqa: B008
) -> dict[str, Any]:
    """Require admin role; raise 403 if the user is not an admin."""
    if user.get("role") != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin access required",
        )
    return user


__all__ = [
    "get_current_user",
    "get_current_user_http",
    "get_user_for_session_token",
    "require_admin",
    "require_current_user",
]
