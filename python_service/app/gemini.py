from __future__ import annotations

import base64
import json
import re
import uuid
from typing import Optional

import httpx

from .analyzer import (
    compute_clarity_score,
    enforce_quote_verification,
    utc_now_iso,
)
from .config import Settings
from .schemas import ALLOWED_IMAGE_TYPES, AiUsageMeta, Brief, PipelineStep

_DATA_URL_RE = re.compile(r"^data:(image/[a-zA-Z0-9.+-]+);base64,(.*)$", re.DOTALL)

_SYSTEM_PROMPT = """You are ORBIT, a Zero-Assumption Requirement Clarification Engine.
Extract requirements STRICTLY from the provided client message or screenshot.
Never invent budget, deadlines, features, pages, hosting, revisions, or acceptance criteria.
Every non-empty "quote" MUST be copied verbatim from the source text (or extracted OCR text).
Return strict JSON matching this exact shape:
{
  "title": "short title",
  "rawText": "original text or faithful OCR transcription",
  "summary": "2 sentence neutral summary",
  "vagueTerms": [{"phrase": "...", "reason": "...", "suggestion": "..."}],
  "dimensions": [
    {
      "id": "dim-channel", "name": "Channel", "status": "confirmed|unclear|missing",
      "confidence": 0-100, "extractedValue": "...", "quote": "...", "reasoning": "..."
    }
  ],
  "briefSections": [{"id": "sec-overview", "title": "...", "content": "markdown"}],
  "deliverables": [{"id": "del-1", "title": "...", "category": "Discovery|Design|Frontend|Backend|Integration|Content|QA|Launch", "owner": "...", "done": false, "sourceQuote": "..."}],
  "questions": [{"id": "q-1", "priority": "high|medium|low", "dimension": "...", "text": "...", "whyItMatters": "...", "answer": "", "status": "open"}]
}
Include ALL 10 dimensions in exact order:
Channel, Pages / Screens, Required Features, Design Expectations, Content Provider, Budget Range, Deadline, Hosting & Domain, Revisions, Acceptance Criteria."""


def _decode_image(image_base64: str, declared_mime: Optional[str], max_bytes: int) -> tuple[str, str]:
    match = _DATA_URL_RE.match(image_base64.strip())
    if match:
        mime = match.group(1).lower()
        raw_b64 = match.group(2).strip()
    else:
        mime = (declared_mime or "").lower()
        raw_b64 = image_base64.strip()

    if mime not in ALLOWED_IMAGE_TYPES:
        raise ValueError("Unsupported image format. Upload PNG, JPG, WebP, or GIF.")

    try:
        decoded = base64.b64decode(raw_b64, validate=True)
    except Exception as exc:
        raise ValueError("Invalid base64 image payload.") from exc

    if len(decoded) > max_bytes:
        raise ValueError(f"Screenshot exceeds {max_bytes // (1024 * 1024)} MB limit.")

    return mime, base64.b64encode(decoded).decode("ascii")


def _sanitize_gemini_payload(data: dict) -> dict:
    dims = []
    for idx, d in enumerate(data.get("dimensions") or []):
        if not isinstance(d, dict):
            continue
        status = str(d.get("status") or "missing").lower()
        if status not in {"confirmed", "unclear", "missing"}:
            status = "unclear"
        dims.append(
            {
                "id": str(d.get("id") or f"dim-{idx + 1}"),
                "name": str(d.get("name") or f"Dimension {idx + 1}"),
                "status": status,
                "confidence": int(d.get("confidence") if isinstance(d.get("confidence"), (int, float)) else (10 if status == "missing" else 70)),
                "extractedValue": str(d.get("extractedValue") or "To Be Confirmed"),
                "quote": str(d.get("quote") or ""),
                "reasoning": str(d.get("reasoning") or "Assessed from client input."),
            }
        )

    sections = [
        {
            "id": str(s.get("id") or f"sec-{i + 1}"),
            "title": str(s.get("title") or "Overview"),
            "content": str(s.get("content") or ""),
        }
        for i, s in enumerate(data.get("briefSections") or [])
        if isinstance(s, dict)
    ]

    deliverables = [
        {
            "id": str(dl.get("id") or f"del-{i + 1}"),
            "title": str(dl.get("title") or "Project deliverable"),
            "category": str(dl.get("category") or "General"),
            "owner": str(dl.get("owner") or "PM + Client"),
            "done": bool(dl.get("done", False)),
            "sourceQuote": str(dl.get("sourceQuote") or ""),
        }
        for i, dl in enumerate(data.get("deliverables") or [])
        if isinstance(dl, dict)
    ]

    questions = [
        {
            "id": str(q.get("id") or f"q-{i + 1}"),
            "priority": str(q.get("priority") or "medium").lower()
            if str(q.get("priority") or "medium").lower() in {"high", "medium", "low"}
            else "medium",
            "dimension": str(q.get("dimension") or ""),
            "text": str(q.get("text") or "Clarify requirement details."),
            "whyItMatters": str(q.get("whyItMatters") or ""),
            "answer": str(q.get("answer") or ""),
            "status": str(q.get("status") or "open")
            if str(q.get("status") or "open") in {"open", "resolved", "deferred"}
            else "open",
        }
        for i, q in enumerate(data.get("questions") or [])
        if isinstance(q, dict)
    ]

    vague = [
        {
            "phrase": str(v.get("phrase") or ""),
            "reason": str(v.get("reason") or ""),
            "suggestion": str(v.get("suggestion") or ""),
        }
        for v in (data.get("vagueTerms") or [])
        if isinstance(v, dict) and v.get("phrase")
    ]

    return {
        "title": data.get("title") or "Untitled Project Brief",
        "rawText": data.get("rawText") or "",
        "summary": data.get("summary") or "",
        "vagueTerms": vague,
        "dimensions": dims,
        "briefSections": sections,
        "deliverables": deliverables,
        "questions": questions,
    }


def _extract_json_object(text: str) -> dict:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    return json.loads(cleaned)


async def run_gemini_analysis(
    settings: Settings,
    raw_text: str,
    channel: str,
    project_hint: str = "",
    image_base64: Optional[str] = None,
    image_mime_type: Optional[str] = None,
) -> Brief:
    if not settings.gemini_configured:
        raise RuntimeError("GEMINI_API_KEY is not configured.")

    parts: list[dict] = [
        {
            "text": (
                f"{_SYSTEM_PROMPT}\n\n"
                f"Source Channel: {channel}\n"
                f"Project Hint: {project_hint or '(none)'}\n"
                f"Client Message:\n{raw_text or '(Extract verbatim text from the attached screenshot.)'}"
            )
        }
    ]

    if image_base64:
        mime, clean_b64 = _decode_image(image_base64, image_mime_type, settings.max_image_bytes)
        parts.append({"inlineData": {"mimeType": mime, "data": clean_b64}})

    endpoint = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.gemini_model}:generateContent"
    payload = {
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {
            "temperature": 0.1,
            "responseMimeType": "application/json",
        },
    }

    async with httpx.AsyncClient(timeout=25.0) as client:
        response = await client.post(
            endpoint,
            headers={"x-goog-api-key": settings.gemini_api_key},
            json=payload,
        )
        if response.status_code >= 400:
            raise RuntimeError(f"Gemini API returned HTTP {response.status_code}.")
        body = response.json()

    candidates = body.get("candidates") or []
    if not candidates:
        raise RuntimeError("Gemini API returned no analysis candidates.")
    usage_meta = body.get("usageMetadata") if isinstance(body, dict) else None
    raw_tokens = usage_meta.get("totalTokenCount") if isinstance(usage_meta, dict) else None
    token_usage = raw_tokens if isinstance(raw_tokens, int) and raw_tokens >= 0 else None
    text_out = "".join(
        p.get("text", "")
        for p in ((candidates[0].get("content") or {}).get("parts") or [])
        if isinstance(p, dict)
    )
    data = _sanitize_gemini_payload(_extract_json_object(text_out))
    now = utc_now_iso()
    source_text = (raw_text or data.get("rawText") or "").strip()

    brief = Brief(
        id=f"brief-{uuid.uuid4().hex[:16]}",
        title=(project_hint or data.get("title") or "Untitled Project Brief").strip()[:200],
        channel=channel,
        engineMode="gemini",
        clarityScore=0,
        createdAt=now,
        updatedAt=now,
        rawText=source_text,
        summary=(data.get("summary") or "").strip(),
        vagueTerms=data.get("vagueTerms") or [],
        dimensions=data.get("dimensions") or [],
        briefSections=data.get("briefSections") or [],
        deliverables=data.get("deliverables") or [],
        questions=data.get("questions") or [],
        pipelineTrace=[
            PipelineStep(step="01 Input Capture", status="ok", detail=f"Captured input from {channel}."),
            PipelineStep(step="02 Gemini Extraction", status="ok", detail=f"Extracted structured requirements with {settings.gemini_model}."),
        ],
    )

    if len(brief.dimensions) != 10:
        raise RuntimeError("Gemini output did not return all 10 ORBIT dimensions.")

    verified, adjusted = enforce_quote_verification(brief)
    next_trace = [
        *verified.pipelineTrace,
        PipelineStep(
            step="03 Ambiguity Scan",
            status="adjusted" if verified.vagueTerms else "ok",
            detail=f"Identified {len(verified.vagueTerms)} vague phrase(s).",
        ),
        PipelineStep(
            step="04 Quote Verification",
            status="adjusted" if adjusted else "ok",
            detail=(
                f"Downgraded {adjusted} unverified quote(s) under Zero-Assumption rules."
                if adjusted
                else "All extracted quotes verified verbatim against source text."
            ),
        ),
        PipelineStep(
            step="05 Brief Synthesis",
            status="ok",
            detail=f"Final clarity score: {compute_clarity_score(verified.dimensions, verified.questions)}%.",
        ),
    ]
    return verified.model_copy(
        update={
            "pipelineTrace": next_trace,
            "aiMeta": AiUsageMeta(
                provider="gemini",
                model=settings.gemini_model,
                requestStatus="success",
                tokenUsage=token_usage,
            ),
        }
    )
