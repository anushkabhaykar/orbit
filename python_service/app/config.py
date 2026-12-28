from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

# Load root .env if present (do not override already-set environment variables)
_ROOT_ENV = Path(__file__).resolve().parents[2] / ".env"
if _ROOT_ENV.exists():
    load_dotenv(_ROOT_ENV, override=False)


def _is_production_runtime() -> bool:
    return (
        os.getenv("NODE_ENV", "").strip().lower() == "production"
        or bool(os.getenv("RENDER", "").strip())
        or bool(os.getenv("RAILWAY_ENVIRONMENT", "").strip())
        or bool(os.getenv("FLY_APP_NAME", "").strip())
    )


@dataclass(frozen=True)
class Settings:
    internal_api_key: str
    gemini_api_key: str
    gemini_model: str
    max_request_chars: int
    max_image_bytes: int
    host: str
    port: int

    @property
    def gemini_configured(self) -> bool:
        return bool(self.gemini_api_key)


def get_settings() -> Settings:
    default_host = "0.0.0.0" if _is_production_runtime() else "127.0.0.1"
    host = (
        os.getenv("PYTHON_SERVICE_HOST", "").strip()
        or os.getenv("HOST", "").strip()
        or default_host
    )
    port_raw = (
        os.getenv("PYTHON_SERVICE_PORT", "").strip()
        or os.getenv("PORT", "").strip()
        or "8001"
    )
    return Settings(
        internal_api_key=os.getenv("INTERNAL_API_KEY", "").strip(),
        gemini_api_key=os.getenv("GEMINI_API_KEY", "").strip(),
        gemini_model=os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash",
        max_request_chars=int(os.getenv("MAX_REQUEST_CHARS", "15000")),
        max_image_bytes=int(os.getenv("MAX_IMAGE_BYTES", str(5 * 1024 * 1024))),
        host=host,
        port=int(port_raw),
    )
