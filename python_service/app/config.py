from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

# Load root .env if present (do not override already-set environment variables)
_ROOT_ENV = Path(__file__).resolve().parents[2] / ".env"
if _ROOT_ENV.exists():
    load_dotenv(_ROOT_ENV, override=False)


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
    return Settings(
        internal_api_key=os.getenv("INTERNAL_API_KEY", "").strip(),
        gemini_api_key=os.getenv("GEMINI_API_KEY", "").strip(),
        gemini_model=os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash",
        max_request_chars=int(os.getenv("MAX_REQUEST_CHARS", "15000")),
        max_image_bytes=int(os.getenv("MAX_IMAGE_BYTES", str(5 * 1024 * 1024))),
        host=os.getenv("PYTHON_SERVICE_HOST", "127.0.0.1").strip() or "127.0.0.1",
        port=int(os.getenv("PYTHON_SERVICE_PORT", "8001")),
    )
