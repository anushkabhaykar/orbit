from __future__ import annotations

import base64
import json
import re
import uuid
from typing import Optional

import httpx

from .analyzer import (
    VAGUE_PATTERNS,
    compute_clarity_score,
    enforce_quote_verification,
    utc_now_iso,
)
from .config import Settings
from .ocr_engine import (
    GEMINI_RASTER_MIME_TYPES,
    decode_base64_image_payload,
    run_hybrid_image_ocr,
    validate_and_prepare_image,
)
from .schemas import AiUsageMeta, Brief, PipelineStep

_CORE_DIMENSIONS: list[tuple[str, str]] = [
    ("dim-channel", "Channel"),
    ("dim-pages", "Pages / Screens"),
    ("dim-features", "Required Features"),
    ("dim-design", "Design Expectations"),
    ("dim-content", "Content Provider"),
    ("dim-budget", "Budget Range"),
    ("dim-deadline", "Deadline"),
    ("dim-hosting", "Hosting & Domain"),
    ("dim-revisions", "Revisions"),
    ("dim-acceptance", "Acceptance Criteria"),
]

_SYSTEM_PROMPT = """You are ORBIT, a Zero-Assumption Requirement Clarification Engine.
Extract requirements STRICTLY from the provided client message or screenshot.
Never invent budget, deadlines, page counts, tech stack, hosting, revision counts, content ownership, or acceptance criteria.
Use "To Be Confirmed" and status "missing" whenever a dimension is absent.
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
    decoded, mime = decode_base64_image_payload(image_base64, declared_mime, max_bytes)
    prep = validate_and_prepare_image(
        raw_bytes=decoded,
        filename="uploaded-screenshot",
        declared_mime=mime,
        max_bytes=max_bytes,
        strict_pixels=True,
    )
    return prep.raster_mime, base64.b64encode(prep.raster_bytes).decode("ascii")


def _normalize_ten_dimensions(raw_dims: list, channel: str) -> list[dict]:
    by_name: dict[str, dict] = {}
    for d in raw_dims or []:
        if not isinstance(d, dict):
            continue
        name = str(d.get("name") or "").strip()
        if name:
            by_name[name.lower()] = d

    normalized: list[dict] = []
    for idx, (dim_id, dim_name) in enumerate(_CORE_DIMENSIONS):
        found = by_name.get(dim_name.lower())
        if found is None and idx < len(raw_dims or []):
            cand = raw_dims[idx]
            if isinstance(cand, dict) and str(cand.get("name") or "").strip().lower() == dim_name.lower():
                found = cand

        if isinstance(found, dict):
            status = str(found.get("status") or "missing").lower()
            if status not in {"confirmed", "unclear", "missing"}:
                status = "unclear"
            raw_conf = found.get("confidence")
            conf = int(raw_conf) if isinstance(raw_conf, (int, float)) else (10 if status == "missing" else 70)
            normalized.append(
                {
                    "id": str(found.get("id") or dim_id),
                    "name": dim_name,
                    "status": status,
                    "confidence": max(0, min(100, conf)),
                    "extractedValue": str(found.get("extractedValue") or ("To Be Confirmed" if status == "missing" else "")),
                    "quote": str(found.get("quote") or ""),
                    "reasoning": str(found.get("reasoning") or "Assessed from client input."),
                }
            )
        elif dim_name == "Channel":
            normalized.append(
                {
                    "id": dim_id,
                    "name": dim_name,
                    "status": "confirmed",
                    "confidence": 100,
                    "extractedValue": channel,
                    "quote": "",
                    "reasoning": f"Submission channel explicitly set to {channel}.",
                }
            )
        else:
            normalized.append(
                {
                    "id": dim_id,
                    "name": dim_name,
                    "status": "missing",
                    "confidence": 10,
                    "extractedValue": "To Be Confirmed",
                    "quote": "",
                    "reasoning": f"No explicit {dim_name.lower()} statement provided by client.",
                }
            )
    return normalized


def _sanitize_gemini_payload(data: dict, channel: str = "WhatsApp") -> dict:
    dims = _normalize_ten_dimensions(data.get("dimensions") or [], channel)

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
            if str(q.get("status") or "open") in {"open", "resolved", "deferred", "needs_review"}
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
    cleaned = (text or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed
    except Exception:
        pass

    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end > start:
        parsed = json.loads(cleaned[start : end + 1])
        if isinstance(parsed, dict):
            return parsed
    raise ValueError("Gemini did not return a valid JSON object.")


def _merge_vague_terms(existing: list[dict], source_text: str) -> list[dict]:
    merged = list(existing or [])
    seen = {str(v.get("phrase") or "").strip().lower() for v in merged}
    lower = (source_text or "").lower()
    for term, reason, suggestion in VAGUE_PATTERNS:
        pattern = r"\betc\.?" if term == "etc" else rf"\b{re.escape(term)}\b"
        if re.search(pattern, lower) and term.lower() not in seen:
            seen.add(term.lower())
            merged.append({"phrase": term, "reason": reason, "suggestion": suggestion})
    return merged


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

    local_ocr_text = ""
    raster_mime: Optional[str] = None
    raster_b64: Optional[str] = None

    if image_base64:
        decoded, decl_mime = decode_base64_image_payload(
            image_base64, image_mime_type, settings.max_image_bytes
        )
        ocr_res = await run_hybrid_image_ocr(
            settings=settings,
            raw_bytes=decoded,
            mime_type=decl_mime,
            filename="uploaded-screenshot",
            allow_gemini_fallback=False,
            strict_pixels=True,
        )
        local_ocr_text = ocr_res.text.strip()
        if ocr_res.raster_mime in GEMINI_RASTER_MIME_TYPES and ocr_res.raster_bytes:
            raster_mime = ocr_res.raster_mime
            raster_b64 = base64.b64encode(ocr_res.raster_bytes).decode("ascii")

    combined_prompt_text = "\n\n".join(
        p for p in [raw_text.strip(), local_ocr_text] if p
    ).strip()[:12000]

    base_parts: list[dict] = [
        {
            "text": (
                f"{_SYSTEM_PROMPT}\n\n"
                f"Source Channel: {channel}\n"
                f"Project Hint: {project_hint or '(none)'}\n"
                f"Client Message:\n{combined_prompt_text or '(Extract verbatim text from the attached screenshot.)'}"
            )
        }
    ]
    if raster_b64 and raster_mime:
        base_parts.append({"inlineData": {"mimeType": raster_mime, "data": raster_b64}})

    endpoint = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.gemini_model}:generateContent"
    data: Optional[dict] = None
    token_usage: Optional[int] = None
    last_err: Optional[Exception] = None

    # Bounded maximum two-attempt validation/correction loop
    contents = [{"role": "user", "parts": base_parts}]
    for attempt in range(2):
        payload = {
            "contents": contents,
            "generationConfig": {
                "temperature": 0.1,
                "responseMimeType": "application/json",
            },
        }
        async with httpx.AsyncClient(timeout=18.0) as client:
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
        if isinstance(raw_tokens, int) and raw_tokens >= 0:
            token_usage = raw_tokens

        text_out = "".join(
            p.get("text", "")
            for p in ((candidates[0].get("content") or {}).get("parts") or [])
            if isinstance(p, dict)
        )
        try:
            parsed_raw = _extract_json_object(text_out)
            sanitized = _sanitize_gemini_payload(parsed_raw, channel=channel)
            if len(sanitized["dimensions"]) == 10:
                data = sanitized
                break
            last_err = RuntimeError("Gemini response omitted required dimensions.")
        except Exception as parse_exc:
            last_err = parse_exc

        if attempt == 0:
            contents = [
                {"role": "user", "parts": base_parts},
                {"role": "model", "parts": [{"text": text_out[:3000]}]},
                {
                    "role": "user",
                    "parts": [
                        {
                            "text": (
                                f"Your previous output could not be validated ({last_err}). "
                                "Return STRICT valid JSON only with ALL 10 dimensions and no Markdown fences."
                            )
                        }
                    ],
                },
            ]

    if data is None:
        raise RuntimeError(f"Gemini returned invalid structured JSON: {last_err}")

    now = utc_now_iso()
    source_text = (raw_text or local_ocr_text or data.get("rawText") or "").strip()
    if len(source_text) < 5:
        raise RuntimeError("No readable text could be extracted from the uploaded content.")

    merged_vague = _merge_vague_terms(data.get("vagueTerms") or [], source_text)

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
        vagueTerms=merged_vague,
        dimensions=data.get("dimensions") or [],
        briefSections=data.get("briefSections") or [],
        deliverables=data.get("deliverables") or [],
        questions=data.get("questions") or [],
        pipelineTrace=[
            PipelineStep(step="01 Input Capture", status="ok", detail=f"Captured input from {channel}."),
            PipelineStep(step="02 Gemini Extraction", status="ok", detail=f"Extracted structured requirements with {settings.gemini_model}."),
        ],
    )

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
