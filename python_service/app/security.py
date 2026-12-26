from __future__ import annotations

import hmac
from typing import Optional

from fastapi import Header, HTTPException, status

from .config import get_settings


def verify_internal_api_key(
    x_internal_api_key: Optional[str] = Header(default=None, alias="X-Internal-API-Key"),
) -> None:
    """Enforce constant-time shared secret authentication for internal API routes."""
    settings = get_settings()
    if not settings.internal_api_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Internal service authentication key is not configured.",
        )

    if not x_internal_api_key or not hmac.compare_digest(
        x_internal_api_key.encode("utf-8"),
        settings.internal_api_key.encode("utf-8"),
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unauthorized internal service request.",
        )
