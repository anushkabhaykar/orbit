from __future__ import annotations

import base64
import html
import io
import os
import re
import threading
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from typing import Any, Optional

import cv2
import httpx
import numpy as np
import pymupdf
from PIL import Image

from .config import Settings

GEMINI_RASTER_MIME_TYPES = {"image/png", "image/jpeg", "image/webp", "image/gif"}
SUPPORTED_IMAGE_MIME_TYPES = GEMINI_RASTER_MIME_TYPES | {"image/svg+xml"}

_DATA_URL_RE = re.compile(r"^data:([^;]+);base64,(.*)$", re.DOTALL | re.IGNORECASE)
_DANGEROUS_SVG_RE = re.compile(
    r"(?is)(<\s*script\b|javascript:|on[a-z]+\s*=|<\s*foreignObject\b|<\s*iframe\b)"
)

_OCR_LOCK = threading.Lock()
_OCR_INSTANCE: Any = None


def _get_rapid_ocr():
    global _OCR_INSTANCE
    if _OCR_INSTANCE is None:
        with _OCR_LOCK:
            if _OCR_INSTANCE is None:
                from rapidocr_onnxruntime import RapidOCR

                _OCR_INSTANCE = RapidOCR()
    return _OCR_INSTANCE


@dataclass
class PreparedImage:
    mime_type: str
    original_bytes: bytes
    raster_bytes: bytes
    raster_mime: str
    width: int = 0
    height: int = 0
    svg_text: str = ""
    is_valid_pixels: bool = True
    decode_warning: str = ""


@dataclass
class OcrResult:
    text: str = ""
    confidence: int = 0
    method: str = "none"
    bounding_boxes: list[dict[str, Any]] = field(default_factory=list)
    raster_bytes: bytes = b""
    raster_mime: str = "image/png"
    error: Optional[str] = None


def sniff_magic_mime(raw_bytes: bytes) -> Optional[str]:
    if not raw_bytes:
        return None
    if raw_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if raw_bytes.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if len(raw_bytes) >= 12 and raw_bytes[:4] == b"RIFF" and raw_bytes[8:12] == b"WEBP":
        return "image/webp"
    if raw_bytes.startswith(b"GIF87a") or raw_bytes.startswith(b"GIF89a"):
        return "image/gif"
    if raw_bytes.lstrip().startswith(b"%PDF"):
        return "application/pdf"
    if raw_bytes.startswith(b"PK\x03\x04"):
        return "application/zip"
    head = raw_bytes[:1024].decode("utf-8", errors="ignore").strip().lower()
    if "<svg" in head and (head.startswith("<svg") or head.startswith("<?xml") or head.startswith("<!--")):
        return "image/svg+xml"
    return None


def decode_base64_image_payload(
    image_base64: str,
    declared_mime: Optional[str],
    max_bytes: int,
    filename: str = "uploaded-image",
) -> tuple[bytes, str]:
    raw_input = (image_base64 or "").strip()
    mime = (declared_mime or "").strip().lower()

    match = _DATA_URL_RE.match(raw_input)
    if match:
        inferred = match.group(1).strip().lower()
        if not mime:
            mime = inferred
        raw_input = match.group(2).strip()

    if not raw_input:
        raise ValueError(f"{filename}: Uploaded image file is empty.")

    try:
        decoded = base64.b64decode(raw_input, validate=True)
    except Exception as exc:
        raise ValueError(f"{filename}: Invalid base64 image encoding.") from exc

    if len(decoded) == 0:
        raise ValueError(f"{filename}: Uploaded image file is empty.")
    if len(decoded) > max_bytes:
        raise ValueError(
            f"{filename}: Image exceeds the {max_bytes // (1024 * 1024)} MB maximum limit."
        )

    return decoded, mime


def _extract_svg_text_nodes(svg_bytes: bytes) -> str:
    try:
        root = ET.fromstring(svg_bytes.decode("utf-8", errors="replace"))
    except Exception:
        return ""
    lines: list[str] = []
    for elem in root.iter():
        tag = elem.tag.split("}")[-1].lower()
        if tag in {"text", "tspan", "title", "desc"}:
            txt = "".join(elem.itertext()).strip()
            if txt and txt not in lines:
                lines.append(html.unescape(txt))
    return "\n".join(lines).strip()


def validate_and_prepare_image(
    raw_bytes: bytes,
    filename: str = "screenshot",
    declared_mime: Optional[str] = None,
    max_bytes: int = 10 * 1024 * 1024,
    strict_pixels: bool = True,
) -> PreparedImage:
    if not raw_bytes:
        raise ValueError(f"{filename}: Uploaded image file is empty.")
    if len(raw_bytes) > max_bytes:
        raise ValueError(
            f"{filename}: Image exceeds {max_bytes // (1024 * 1024)} MB maximum limit."
        )

    ext = os.path.splitext((filename or "").lower())[1]
    sniffed = sniff_magic_mime(raw_bytes)
    declared = (declared_mime or "").strip().lower()

    if sniffed in {"application/pdf", "application/zip"} or raw_bytes.startswith(b"MZ"):
        raise ValueError(
            f"{filename}: File content does not match a valid image (PNG, JPG, WEBP, GIF, or SVG)."
        )

    # Reject text/script payloads masquerading as raster images
    if sniffed is None:
        if strict_pixels:
            raise ValueError(
                f"{filename}: Unsupported or corrupted image file. Upload a valid PNG, JPG, WEBP, GIF, or SVG."
            )

    effective_mime = sniffed or declared
    if effective_mime not in SUPPORTED_IMAGE_MIME_TYPES:
        raise ValueError(
            f"{filename}: Unsupported image format. Upload PNG, JPG, WEBP, GIF, or SVG."
        )

    # Safe SVG sanitization and rasterization into PNG so Gemini/OCR never receive raw XML
    if effective_mime == "image/svg+xml" or ext == ".svg":
        svg_text_raw = raw_bytes.decode("utf-8", errors="replace")
        if _DANGEROUS_SVG_RE.search(svg_text_raw):
            raise ValueError(
                f"{filename}: SVG contains unsafe script or event handler tags and was rejected."
            )
        svg_extracted_text = _extract_svg_text_nodes(raw_bytes)
        try:
            doc = pymupdf.open(stream=raw_bytes, filetype="svg")
            if len(doc) == 0:
                raise ValueError("Empty SVG canvas.")
            pix = doc[0].get_pixmap(dpi=180, alpha=False)
            png_bytes = pix.tobytes("png")
            doc.close()
            return PreparedImage(
                mime_type="image/svg+xml",
                original_bytes=raw_bytes,
                raster_bytes=png_bytes,
                raster_mime="image/png",
                width=pix.width,
                height=pix.height,
                svg_text=svg_extracted_text,
                is_valid_pixels=True,
            )
        except Exception as exc:
            if svg_extracted_text:
                return PreparedImage(
                    mime_type="image/svg+xml",
                    original_bytes=raw_bytes,
                    raster_bytes=raw_bytes,
                    raster_mime="image/png",
                    svg_text=svg_extracted_text,
                    is_valid_pixels=False,
                    decode_warning=f"SVG rasterization fell back to XML text extraction ({type(exc).__name__}).",
                )
            raise ValueError(
                f"{filename}: Corrupted or malformed SVG image ({type(exc).__name__})."
            ) from exc

    # Verify raster pixel integrity with Pillow & normalize unusual modes cleanly
    try:
        with Image.open(io.BytesIO(raw_bytes)) as img_check:
            img_check.verify()
        with Image.open(io.BytesIO(raw_bytes)) as img:
            width, height = img.size
            if width <= 0 or height <= 0:
                raise ValueError("Image has zero dimensions.")
            if effective_mime == "image/gif" or img.mode in {"P", "RGBA", "LA"}:
                rgb_img = img.convert("RGB")
                buf = io.BytesIO()
                rgb_img.save(buf, format="PNG")
                raster_bytes = buf.getvalue()
                raster_mime = "image/png"
            else:
                raster_bytes = raw_bytes
                raster_mime = effective_mime
        return PreparedImage(
            mime_type=effective_mime,
            original_bytes=raw_bytes,
            raster_bytes=raster_bytes,
            raster_mime=raster_mime,
            width=width,
            height=height,
            is_valid_pixels=True,
        )
    except Exception as exc:
        if strict_pixels:
            raise ValueError(
                f"{filename}: Image file appears corrupted or truncated. Please upload a valid PNG, JPG, WEBP, or GIF."
            ) from exc
        return PreparedImage(
            mime_type=effective_mime,
            original_bytes=raw_bytes,
            raster_bytes=raw_bytes,
            raster_mime=effective_mime,
            is_valid_pixels=False,
            decode_warning=f"Image pixel decode incomplete ({type(exc).__name__}).",
        )


def _run_rapid_on_array(ocr, img_arr: np.ndarray) -> tuple[str, int, list[dict[str, Any]]]:
    result, _ = ocr(img_arr)
    if not result:
        return "", 0, []

    lines: list[str] = []
    confs: list[float] = []
    boxes: list[dict[str, Any]] = []
    for item in result:
        if not item or len(item) < 3:
            continue
        quad, text, score = item[0], str(item[1] or "").strip(), float(item[2] or 0.0)
        if not text:
            continue
        lines.append(text)
        confs.append(score)
        try:
            xs = [float(pt[0]) for pt in quad]
            ys = [float(pt[1]) for pt in quad]
            boxes.append(
                {
                    "text": text,
                    "confidence": round(score * 100),
                    "x": round(min(xs)),
                    "y": round(min(ys)),
                    "width": round(max(xs) - min(xs)),
                    "height": round(max(ys) - min(ys)),
                }
            )
        except Exception:
            pass

    avg_conf = round((sum(confs) / len(confs)) * 100) if confs else 0
    return "\n".join(lines).strip(), avg_conf, boxes


def _build_enhanced_image(img_bgr: np.ndarray) -> np.ndarray:
    h, w = img_bgr.shape[:2]
    work = img_bgr
    if max(h, w) < 900:
        scale = min(2.5, 900.0 / max(1, max(h, w)))
        work = cv2.resize(work, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
    gray = cv2.cvtColor(work, cv2.COLOR_BGR2GRAY)
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    enhanced = clahe.apply(gray)
    return cv2.cvtColor(enhanced, cv2.COLOR_GRAY2BGR)


async def _ocr_with_gemini_vision(
    settings: Settings,
    raster_bytes: bytes,
    mime_type: str,
    label: str,
) -> tuple[str, Optional[str]]:
    if not settings.gemini_configured:
        return "", "GEMINI_API_KEY is not configured."
    if mime_type not in GEMINI_RASTER_MIME_TYPES:
        return "", "Image could not be converted to a supported Gemini raster format."

    endpoint = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.gemini_model}:generateContent"
    b64 = base64.b64encode(raster_bytes).decode("ascii")
    payload = {
        "contents": [
            {
                "role": "user",
                "parts": [
                    {
                        "text": (
                            f"Transcribe ALL visible text verbatim from this {label}. "
                            "Preserve line breaks, sender labels, currency symbols, dates, and punctuation. "
                            "Do not invent or summarize anything that is not visible. Return plain text only."
                        )
                    },
                    {"inlineData": {"mimeType": mime_type, "data": b64}},
                ],
            }
        ],
        "generationConfig": {"temperature": 0.0},
    }

    try:
        async with httpx.AsyncClient(timeout=18.0) as client:
            res = await client.post(
                endpoint,
                headers={"x-goog-api-key": settings.gemini_api_key},
                json=payload,
            )
            if res.status_code >= 400:
                return "", f"Gemini Vision OCR returned HTTP {res.status_code}."
            body = res.json()
    except Exception as exc:
        return "", f"Gemini Vision OCR unavailable ({type(exc).__name__})."

    candidates = body.get("candidates") or []
    if not candidates:
        return "", "Gemini Vision OCR returned no content."
    parts = (candidates[0].get("content") or {}).get("parts") or []
    text = "".join(p.get("text", "") for p in parts if isinstance(p, dict)).strip()
    if not text:
        return "", "No readable text found in image."
    return text, None


async def run_hybrid_image_ocr(
    settings: Settings,
    raw_bytes: bytes,
    mime_type: Optional[str] = None,
    filename: str = "screenshot",
    allow_gemini_fallback: bool = True,
    strict_pixels: bool = True,
) -> OcrResult:
    prep = validate_and_prepare_image(
        raw_bytes=raw_bytes,
        filename=filename,
        declared_mime=mime_type,
        max_bytes=settings.max_image_bytes,
        strict_pixels=strict_pixels,
    )

    if not prep.is_valid_pixels:
        if prep.svg_text:
            return OcrResult(
                text=prep.svg_text,
                confidence=96,
                method="svg-xml-text",
                raster_bytes=prep.raster_bytes,
                raster_mime=prep.raster_mime,
            )
        return OcrResult(
            text="",
            confidence=0,
            method="failed",
            raster_bytes=prep.raster_bytes,
            raster_mime=prep.raster_mime,
            error=prep.decode_warning or "Corrupted image bytes.",
        )

    best_text = ""
    best_conf = 0
    best_boxes: list[dict[str, Any]] = []
    method = "rapidocr"

    arr = np.frombuffer(prep.raster_bytes, dtype=np.uint8)
    img_bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img_bgr is not None:
        ocr = _get_rapid_ocr()
        text_orig, conf_orig, boxes_orig = _run_rapid_on_array(ocr, img_bgr)
        best_text, best_conf, best_boxes = text_orig, conf_orig, boxes_orig

        # Retry with adaptive CLAHE enhancement + upscaling when short/low confidence
        if len(best_text) < 25 or best_conf < 72:
            enhanced = _build_enhanced_image(img_bgr)
            text_enh, conf_enh, boxes_enh = _run_rapid_on_array(ocr, enhanced)
            if len(text_enh) > len(best_text) or (len(text_enh) >= len(best_text) and conf_enh > best_conf):
                best_text, best_conf, best_boxes = text_enh, conf_enh, boxes_enh
                method = "rapidocr-enhanced"

        # Try orientation fallback ONLY if image appears rotated with almost no text extracted
        if len(best_text) < 12:
            for rot_code in (cv2.ROTATE_90_CLOCKWISE, cv2.ROTATE_180, cv2.ROTATE_90_COUNTERCLOCKWISE):
                rotated = cv2.rotate(img_bgr, rot_code)
                t_rot, c_rot, b_rot = _run_rapid_on_array(ocr, rotated)
                if len(t_rot) > len(best_text):
                    best_text, best_conf, best_boxes = t_rot, c_rot, b_rot
                    method = "rapidocr-rotated"
                    if len(best_text) >= 25:
                        break

    # SVG embedded <text> nodes provide exact deterministic fidelity if available
    if prep.svg_text and len(prep.svg_text) >= len(best_text):
        best_text = prep.svg_text
        best_conf = 98
        method = "svg-xml+raster"

    # Optional Gemini Vision OCR when configured & local OCR is empty/low-confidence
    gem_err: Optional[str] = None
    if allow_gemini_fallback and settings.gemini_configured and (len(best_text) < 15 or best_conf < 65):
        gem_text, gem_err = await _ocr_with_gemini_vision(
            settings,
            prep.raster_bytes,
            prep.raster_mime,
            f"screenshot ({filename})",
        )
        if gem_text and len(gem_text) > len(best_text):
            best_text = gem_text
            best_conf = max(best_conf, 84)
            method = "gemini-vision"

    if not best_text.strip():
        return OcrResult(
            text="",
            confidence=0,
            method=method,
            bounding_boxes=[],
            raster_bytes=prep.raster_bytes,
            raster_mime=prep.raster_mime,
            error=gem_err
            or f"{filename}: No readable text found in image. Upload a clearer screenshot or paste the client text directly.",
        )

    return OcrResult(
        text=best_text.strip(),
        confidence=max(1, min(100, best_conf or 75)),
        method=method,
        bounding_boxes=best_boxes,
        raster_bytes=prep.raster_bytes,
        raster_mime=prep.raster_mime,
    )


async def extract_scanned_pdf_pages_ocr(
    settings: Settings,
    raw_bytes: bytes,
    page_numbers: list[int],
    filename: str,
    allow_gemini_fallback: bool = True,
) -> dict[int, OcrResult]:
    results: dict[int, OcrResult] = {}
    try:
        doc = pymupdf.open(stream=raw_bytes, filetype="pdf")
    except Exception:
        return results

    try:
        for page_num in page_numbers[:15]:
            if page_num < 1 or page_num > len(doc):
                continue
            page = doc[page_num - 1]
            pix = page.get_pixmap(dpi=200, alpha=False)
            png_bytes = pix.tobytes("png")
            res = await run_hybrid_image_ocr(
                settings=settings,
                raw_bytes=png_bytes,
                mime_type="image/png",
                filename=f"{filename}#page-{page_num}",
                allow_gemini_fallback=allow_gemini_fallback,
                strict_pixels=False,
            )
            results[page_num] = res
    finally:
        doc.close()

    return results
