from __future__ import annotations

import base64
import difflib
import email
import email.policy
import hashlib
import html
import io
import os
import re
import uuid
from typing import Any, Optional

import docx
import httpx
from pypdf import PdfReader

from .analyzer import (
    _RE_BUDGET_NUMERIC,
    _RE_DESIGN,
    _RE_EXPLICIT_PAGE_COUNT,
    _RE_FEATURES,
    _RE_HOSTING,
    _RE_REVISION_COUNT,
    run_rule_based_analysis,
)
from .config import Settings
from .gemini import run_gemini_analysis
from .ocr_engine import (
    extract_scanned_pdf_pages_ocr,
    run_hybrid_image_ocr,
    sniff_magic_mime,
)
from .schemas import (
    ALLOWED_IMAGE_TYPES,
    AiUsageMeta,
    Brief,
    ContradictionItem,
    ExtractSourcesResponse,
    IngestFileInput,
    IngestedFileResult,
    IngestResponse,
    PipelineStep,
    SourceEvidenceItem,
)

MAX_DOCUMENT_BYTES = 10 * 1024 * 1024  # 10 MB per document

_DATA_URL_RE = re.compile(r"^data:([^;]+);base64,(.*)$", re.DOTALL)
_HTML_TAG_RE = re.compile(r"<[^>]+>")
_PUNCT_WS_RE = re.compile(r"[^a-z0-9\s]")
_WS_RE = re.compile(r"\s+")

_BUDGET_RE = re.compile(
    r"([$₹€£]\s?[\d,]+(?:\.\d+)?(?:\s?[kKmM]|\s?(?:lakh|lakhs|cr|crore))?|\b[\d,]+(?:\.\d+)?\s?(?:INR|USD|EUR|GBP|lakhs?)\b)",
    re.IGNORECASE,
)
_TIMELINE_DUR_RE = re.compile(
    r"\b(\d+)\s*(day|days|week|weeks|month|months)\b",
    re.IGNORECASE,
)
_DATE_STR_RE = re.compile(
    r"\b((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}(?:,?\s*\d{4})?|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:,?\s*\d{4})?)\b",
    re.IGNORECASE,
)
_PAGE_CNT_RE = re.compile(r"\b(\d+)\s*(?:core\s*)?(?:page|pages|screen|screens)\b", re.IGNORECASE)
_REV_CNT_RE = re.compile(r"\b(\d+)\s*(?:round|rounds)\s*(?:of\s*)?(?:revisions?|feedback)?|\b(\d+)\s*revisions?\b", re.IGNORECASE)

_PLATFORM_GROUPS: list[tuple[str, str, set[str]]] = [
    ("Ecommerce Platform", "ecommerce_stack", {"shopify", "woocommerce", "magento"}),
    ("Hosting Provider", "hosting_stack", {"vercel", "netlify", "aws", "azure", "gcp", "heroku"}),
    ("Mobile Framework", "mobile_stack", {"react native", "flutter", "swift", "kotlin"}),
]


def _decode_base64_file(content_b64: str, declared_mime: str, filename: str) -> tuple[bytes, str]:
    raw_input = (content_b64 or "").strip()
    mime = (declared_mime or "").strip().lower()
    m = _DATA_URL_RE.match(raw_input)
    if m:
        if not mime:
            mime = m.group(1).strip().lower()
        raw_input = m.group(2).strip()

    try:
        decoded = base64.b64decode(raw_input, validate=True)
    except Exception as exc:
        raise ValueError(f"{filename}: Invalid base64 file encoding.") from exc

    if len(decoded) == 0:
        raise ValueError(f"{filename}: Uploaded file is empty.")
    if len(decoded) > MAX_DOCUMENT_BYTES:
        raise ValueError(f"{filename}: File exceeds the 10 MB maximum upload limit.")

    return decoded, mime


def _detect_source_type(filename: str, mime: str) -> str:
    ext = os.path.splitext(filename.lower())[1]
    if mime in ALLOWED_IMAGE_TYPES or ext in {".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"}:
        return "image"
    if mime == "application/pdf" or ext == ".pdf":
        return "pdf"
    if (
        mime == "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        or ext == ".docx"
    ):
        return "docx"
    if mime == "message/rfc822" or ext == ".eml":
        return "eml"
    if mime.startswith("text/") or ext in {".txt", ".md", ".csv", ".log"}:
        return "text"
    return "unsupported"


def _strip_html(raw_html: str) -> str:
    cleaned = re.sub(r"(?is)<(script|style).*?>.*?</\1>", " ", raw_html)
    cleaned = re.sub(r"(?i)<br\s*/?>|</p>|</div>|</li>", "\n", cleaned)
    cleaned = _HTML_TAG_RE.sub(" ", cleaned)
    return html.unescape(cleaned)


async def _ocr_with_gemini(
    settings: Settings,
    data: bytes,
    mime_type: str,
    prompt_label: str,
) -> tuple[str, Optional[str]]:
    if not settings.gemini_configured:
        return "", "GEMINI_API_KEY is not configured for OCR."

    endpoint = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.gemini_model}:generateContent"
    b64 = base64.b64encode(data).decode("ascii")
    payload = {
        "contents": [
            {
                "role": "user",
                "parts": [
                    {
                        "text": (
                            f"Transcribe ALL visible text verbatim from this {prompt_label}. "
                            "Preserve line breaks and sender labels if it is a chat or email screenshot. "
                            "Do not summarize or add anything that is not visible. "
                            "Return plain text only."
                        )
                    },
                    {"inlineData": {"mimeType": mime_type, "data": b64}},
                ],
            }
        ],
        "generationConfig": {"temperature": 0.0},
    }

    try:
        async with httpx.AsyncClient(timeout=25.0) as client:
            res = await client.post(
                endpoint,
                headers={"x-goog-api-key": settings.gemini_api_key},
                json=payload,
            )
            if res.status_code >= 400:
                return "", f"Gemini OCR returned HTTP {res.status_code}."
            body = res.json()
    except Exception as exc:
        return "", f"Gemini OCR failed: {type(exc).__name__}"

    candidates = body.get("candidates") or []
    if not candidates:
        return "", "Gemini OCR returned no content."
    parts = (candidates[0].get("content") or {}).get("parts") or []
    text = "".join(p.get("text", "") for p in parts if isinstance(p, dict)).strip()
    if not text:
        return "", "No readable text found in image."
    return text, None


def _extract_pdf_pages(raw_bytes: bytes, filename: str) -> tuple[list[dict[str, Any]], Optional[str]]:
    try:
        reader = PdfReader(io.BytesIO(raw_bytes))
    except Exception as exc:
        return [], f"{filename}: Unable to read PDF ({type(exc).__name__})."

    if reader.is_encrypted:
        try:
            res = reader.decrypt("")
            if res == 0:
                return [], f"{filename}: Encrypted PDF requires password removal before ingestion."
        except Exception:
            return [], f"{filename}: Encrypted PDF cannot be opened."

    pages: list[dict[str, Any]] = []
    for idx, page in enumerate(reader.pages, start=1):
        try:
            txt = (page.extract_text() or "").strip()
        except Exception:
            txt = ""
        pages.append({"pageNumber": idx, "text": txt, "scanned": len(txt) < 15})
    return pages, None


def _extract_docx_lines(raw_bytes: bytes, filename: str) -> tuple[list[str], Optional[str]]:
    try:
        document = docx.Document(io.BytesIO(raw_bytes))
    except Exception as exc:
        return [], f"{filename}: Invalid or corrupted DOCX file ({type(exc).__name__})."

    lines: list[str] = []
    for p in document.paragraphs:
        val = (p.text or "").strip()
        if val:
            lines.append(val)
    for tbl in document.tables:
        for row in tbl.rows:
            row_vals = [c.text.strip() for c in row.cells if c.text and c.text.strip()]
            if row_vals:
                lines.append(" | ".join(row_vals))
    return lines, None


def _extract_eml_lines(raw_bytes: bytes, filename: str) -> tuple[list[str], dict[str, str], Optional[str]]:
    try:
        msg = email.parser.BytesParser(policy=email.policy.default).parsebytes(raw_bytes)
    except Exception as exc:
        return [], {}, f"{filename}: Unable to parse .eml file ({type(exc).__name__})."

    meta = {
        "subject": str(msg.get("subject") or "").strip(),
        "from": str(msg.get("from") or "").strip(),
        "to": str(msg.get("to") or "").strip(),
        "date": str(msg.get("date") or "").strip(),
    }

    body_text = ""
    if msg.is_multipart():
        plain_parts: list[str] = []
        html_parts: list[str] = []
        for part in msg.walk():
            if part.get_content_maintype() == "multipart":
                continue
            disp = str(part.get_content_disposition() or "").lower()
            if disp == "attachment":
                continue
            ctype = part.get_content_type()
            try:
                content = part.get_content()
            except Exception:
                payload_bytes = part.get_payload(decode=True) or b""
                content = payload_bytes.decode("utf-8", errors="replace")
            if not isinstance(content, str):
                continue
            if ctype == "text/plain":
                plain_parts.append(content.strip())
            elif ctype == "text/html":
                html_parts.append(_strip_html(content).strip())
        body_text = "\n".join(p for p in plain_parts if p) or "\n".join(h for h in html_parts if h)
    else:
        try:
            content = msg.get_content()
        except Exception:
            content = (msg.get_payload(decode=True) or b"").decode("utf-8", errors="replace")
        if msg.get_content_type() == "text/html" and isinstance(content, str):
            body_text = _strip_html(content)
        elif isinstance(content, str):
            body_text = content

    lines: list[str] = []
    if meta["subject"]:
        lines.append(f"Subject: {meta['subject']}")
    if meta["from"]:
        lines.append(f"From: {meta['from']}")
    if meta["date"]:
        lines.append(f"Date: {meta['date']}")
    for ln in (body_text or "").splitlines():
        cleaned = ln.strip()
        if cleaned:
            lines.append(cleaned)
    return lines, meta, None


def _classify_dimension(line: str) -> str:
    if _RE_BUDGET_NUMERIC.search(line) or _BUDGET_RE.search(line) or re.search(r"\b(budget|cost|pricing|quote)\b", line, re.I):
        return "Budget Range"
    if _TIMELINE_DUR_RE.search(line) or _DATE_STR_RE.search(line) or re.search(r"\b(deadline|launch|due|delivery|asap)\b", line, re.I):
        return "Deadline"
    if _RE_EXPLICIT_PAGE_COUNT.search(line) or re.search(r"\b(page|pages|screen|screens|sitemap)\b", line, re.I):
        return "Pages / Screens"
    if _RE_HOSTING.search(line):
        return "Hosting & Domain"
    if _RE_REVISION_COUNT.search(line) or re.search(r"\b(revision|revisions|rounds)\b", line, re.I):
        return "Revisions"
    if _RE_DESIGN.search(line):
        return "Design Expectations"
    if re.search(r"\b(copy|copywriting|content|photos|photography|assets)\b", line, re.I):
        return "Content Provider"
    if re.search(r"\b(lighthouse|qa|wcag|testing|sign-off|browser|criteria)\b", line, re.I):
        return "Acceptance Criteria"
    if _RE_FEATURES.search(line) or len(line.split()) >= 4:
        return "Required Features"
    return "General Scope"


def _split_candidate_statements(text: str) -> list[str]:
    out: list[str] = []
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        # Strip leading bullet markers while keeping the semantic statement
        cleaned = re.sub(r"^[-*•\d.)]+\s*", "", line).strip()
        if len(cleaned) >= 8:
            out.append(cleaned[:450])
    return out


def _normalize_for_dup(text: str) -> str:
    lowered = text.lower()
    stripped = _PUNCT_WS_RE.sub(" ", lowered)
    return _WS_RE.sub(" ", stripped).strip()


def _detect_duplicates(items: list[SourceEvidenceItem]) -> list[SourceEvidenceItem]:
    if len(items) <= 1:
        return items

    seen_exact: dict[str, str] = {}
    unique_primaries: list[tuple[int, str, SourceEvidenceItem]] = []
    updated = [item.model_copy() for item in items]

    for idx, item in enumerate(updated):
        norm = _normalize_for_dup(item.sourceQuote or item.requirementText)
        if not norm:
            continue

        if norm in seen_exact:
            primary_id = seen_exact[norm]
            grp = hashlib.sha1(norm.encode("utf-8")).hexdigest()[:10]
            updated[idx] = item.model_copy(
                update={
                    "duplicateOfId": primary_id,
                    "duplicateGroup": f"dup-{grp}",
                    "similarityType": "exact_duplicate",
                }
            )
            # Mark primary group too without discarding it
            for p_idx, _, p_item in unique_primaries:
                if p_item.id == primary_id and not updated[p_idx].duplicateGroup:
                    updated[p_idx] = updated[p_idx].model_copy(
                        update={"duplicateGroup": f"dup-{grp}"}
                    )
            continue

        matched_primary_idx: Optional[int] = None
        for p_idx, p_norm, _ in unique_primaries:
            if len(norm) < 12 or len(p_norm) < 12:
                continue
            ratio = difflib.SequenceMatcher(None, norm, p_norm).ratio()
            tokens_a = set(norm.split())
            tokens_b = set(p_norm.split())
            jaccard = len(tokens_a & tokens_b) / max(1, len(tokens_a | tokens_b))
            if ratio >= 0.84 or jaccard >= 0.78:
                matched_primary_idx = p_idx
                break

        if matched_primary_idx is not None:
            p_item = updated[matched_primary_idx]
            grp = p_item.duplicateGroup or f"dup-{hashlib.sha1(p_item.id.encode('utf-8')).hexdigest()[:10]}"
            updated[matched_primary_idx] = p_item.model_copy(update={"duplicateGroup": grp})
            updated[idx] = item.model_copy(
                update={
                    "duplicateOfId": p_item.id,
                    "duplicateGroup": grp,
                    "similarityType": "near_duplicate",
                }
            )
        else:
            seen_exact[norm] = item.id
            unique_primaries.append((idx, norm, item))

    return updated


def _source_ref_dict(ev: SourceEvidenceItem) -> dict[str, Any]:
    return {
        "evidenceId": ev.id,
        "filename": ev.filename,
        "sourceType": ev.sourceType,
        "pageNumber": ev.pageNumber,
        "screenshotId": ev.screenshotId,
        "lineReference": ev.lineReference,
    }


def _parse_budget_amount(token: str) -> Optional[tuple[str, float]]:
    t = token.strip()
    currency = "GENERIC"
    if "₹" in t or re.search(r"\bINR\b", t, re.I):
        currency = "INR"
    elif "$" in t or re.search(r"\bUSD\b", t, re.I):
        currency = "USD"
    elif "€" in t or re.search(r"\bEUR\b", t, re.I):
        currency = "EUR"
    elif "£" in t or re.search(r"\bGBP\b", t, re.I):
        currency = "GBP"

    num_m = re.search(r"[\d,]+(?:\.\d+)?", t)
    if not num_m:
        return None
    val = float(num_m.group(0).replace(",", ""))
    if re.search(r"(lakh|lakhs)\b", t, re.I):
        val *= 100_000
    elif re.search(r"(crore|cr)\b", t, re.I):
        val *= 10_000_000
    elif re.search(r"k\b", t, re.I):
        val *= 1_000
    elif re.search(r"m\b", t, re.I):
        val *= 1_000_000
    return currency, val


def _detect_contradictions(items: list[SourceEvidenceItem]) -> list[ContradictionItem]:
    contradictions: list[ContradictionItem] = []
    seen_pairs: set[tuple[str, str, str]] = set()

    budget_claims: list[tuple[SourceEvidenceItem, str, str, float]] = []
    timeline_claims: list[tuple[SourceEvidenceItem, str, int]] = []
    date_claims: list[tuple[SourceEvidenceItem, str]] = []
    page_claims: list[tuple[SourceEvidenceItem, int, str]] = []
    revision_claims: list[tuple[SourceEvidenceItem, int, str]] = []
    platform_claims: list[tuple[SourceEvidenceItem, str, str]] = []

    for ev in items:
        text = ev.sourceQuote or ev.requirementText
        for bm in _BUDGET_RE.finditer(text):
            parsed = _parse_budget_amount(bm.group(0))
            if parsed:
                budget_claims.append((ev, bm.group(0), parsed[0], parsed[1]))

        for tm in _TIMELINE_DUR_RE.finditer(text):
            n = int(tm.group(1))
            unit = tm.group(2).lower()
            days = n * 30 if "month" in unit else n * 7 if "week" in unit else n
            timeline_claims.append((ev, tm.group(0), days))

        for dm in _DATE_STR_RE.finditer(text):
            date_claims.append((ev, dm.group(0)))

        for pm in _PAGE_CNT_RE.finditer(text):
            page_claims.append((ev, int(pm.group(1)), pm.group(0)))

        for rm in _REV_CNT_RE.finditer(text):
            val = rm.group(1) or rm.group(2)
            if val:
                revision_claims.append((ev, int(val), rm.group(0)))

        lowered = text.lower()
        for dim_label, group_key, options in _PLATFORM_GROUPS:
            for opt in options:
                if re.search(rf"\b{re.escape(opt)}\b", lowered):
                    platform_claims.append((ev, group_key, opt))

    # 1. Budget contradictions
    for i in range(len(budget_claims)):
        ev_a, tok_a, cur_a, val_a = budget_claims[i]
        for j in range(i + 1, len(budget_claims)):
            ev_b, tok_b, cur_b, val_b = budget_claims[j]
            if ev_a.id == ev_b.id:
                continue
            same_or_generic = cur_a == cur_b or cur_a == "GENERIC" or cur_b == "GENERIC"
            if not same_or_generic:
                continue
            if abs(val_a - val_b) > 0.01:
                pair_key = ("budget", *sorted([f"{val_a}", f"{val_b}"]))
                if pair_key in seen_pairs:
                    continue
                seen_pairs.add(pair_key)
                contradictions.append(
                    ContradictionItem(
                        id=f"ctr-{uuid.uuid4().hex[:10]}",
                        dimensionName="Budget Range",
                        conflictType="budget",
                        statementA=ev_a.sourceQuote,
                        sourceA=_source_ref_dict(ev_a),
                        statementB=ev_b.sourceQuote,
                        sourceB=_source_ref_dict(ev_b),
                        explanation=f'Conflicting budget figures found: "{tok_a}" vs "{tok_b}". Confirm approved budget with the client before quoting.',
                    )
                )

    # 2. Timeline duration contradictions
    for i in range(len(timeline_claims)):
        ev_a, tok_a, days_a = timeline_claims[i]
        for j in range(i + 1, len(timeline_claims)):
            ev_b, tok_b, days_b = timeline_claims[j]
            if ev_a.id == ev_b.id:
                continue
            if abs(days_a - days_b) >= 3:
                pair_key = ("deadline", *sorted([tok_a.lower(), tok_b.lower()]))
                if pair_key in seen_pairs:
                    continue
                seen_pairs.add(pair_key)
                contradictions.append(
                    ContradictionItem(
                        id=f"ctr-{uuid.uuid4().hex[:10]}",
                        dimensionName="Deadline",
                        conflictType="deadline",
                        statementA=ev_a.sourceQuote,
                        sourceA=_source_ref_dict(ev_a),
                        statementB=ev_b.sourceQuote,
                        sourceB=_source_ref_dict(ev_b),
                        explanation=f'Conflicting delivery timelines stated: "{tok_a}" vs "{tok_b}". Confirm target delivery date.',
                    )
                )

    # 3. Distinct calendar date contradictions (only when neither statement is explicitly flagged as content due date)
    for i in range(len(date_claims)):
        ev_a, tok_a = date_claims[i]
        if re.search(r"\b(photo|photography|copy|content|handover)\b", ev_a.sourceQuote, re.I):
            continue
        for j in range(i + 1, len(date_claims)):
            ev_b, tok_b = date_claims[j]
            if ev_a.id == ev_b.id:
                continue
            if re.search(r"\b(photo|photography|copy|content|handover)\b", ev_b.sourceQuote, re.I):
                continue
            if tok_a.lower() != tok_b.lower():
                pair_key = ("date", *sorted([tok_a.lower(), tok_b.lower()]))
                if pair_key in seen_pairs:
                    continue
                seen_pairs.add(pair_key)
                contradictions.append(
                    ContradictionItem(
                        id=f"ctr-{uuid.uuid4().hex[:10]}",
                        dimensionName="Deadline",
                        conflictType="deadline",
                        statementA=ev_a.sourceQuote,
                        sourceA=_source_ref_dict(ev_a),
                        statementB=ev_b.sourceQuote,
                        sourceB=_source_ref_dict(ev_b),
                        explanation=f'Conflicting target dates referenced: "{tok_a}" vs "{tok_b}". Clarify which calendar date governs launch.',
                    )
                )

    # 4. Page count contradictions
    for i in range(len(page_claims)):
        ev_a, cnt_a, tok_a = page_claims[i]
        for j in range(i + 1, len(page_claims)):
            ev_b, cnt_b, tok_b = page_claims[j]
            if ev_a.id == ev_b.id:
                continue
            if cnt_a != cnt_b:
                pair_key = ("pages", *sorted([str(cnt_a), str(cnt_b)]))
                if pair_key in seen_pairs:
                    continue
                seen_pairs.add(pair_key)
                contradictions.append(
                    ContradictionItem(
                        id=f"ctr-{uuid.uuid4().hex[:10]}",
                        dimensionName="Pages / Screens",
                        conflictType="scope",
                        statementA=ev_a.sourceQuote,
                        sourceA=_source_ref_dict(ev_a),
                        statementB=ev_b.sourceQuote,
                        sourceB=_source_ref_dict(ev_b),
                        explanation=f'Conflicting page/screen counts: "{tok_a}" vs "{tok_b}". Confirm final sitemap count.',
                    )
                )

    # 5. Revision count contradictions
    for i in range(len(revision_claims)):
        ev_a, cnt_a, tok_a = revision_claims[i]
        for j in range(i + 1, len(revision_claims)):
            ev_b, cnt_b, tok_b = revision_claims[j]
            if ev_a.id == ev_b.id:
                continue
            if cnt_a != cnt_b:
                pair_key = ("revisions", *sorted([str(cnt_a), str(cnt_b)]))
                if pair_key in seen_pairs:
                    continue
                seen_pairs.add(pair_key)
                contradictions.append(
                    ContradictionItem(
                        id=f"ctr-{uuid.uuid4().hex[:10]}",
                        dimensionName="Revisions",
                        conflictType="scope",
                        statementA=ev_a.sourceQuote,
                        sourceA=_source_ref_dict(ev_a),
                        statementB=ev_b.sourceQuote,
                        sourceB=_source_ref_dict(ev_b),
                        explanation=f'Conflicting revision round limits: "{tok_a}" vs "{tok_b}". Confirm included revision rounds.',
                    )
                )

    # 6. Platform stack conflicts across distinct statements
    for i in range(len(platform_claims)):
        ev_a, grp_a, opt_a = platform_claims[i]
        for j in range(i + 1, len(platform_claims)):
            ev_b, grp_b, opt_b = platform_claims[j]
            if ev_a.id == ev_b.id or grp_a != grp_b or opt_a == opt_b:
                continue
            pair_key = (grp_a, *sorted([opt_a, opt_b]))
            if pair_key in seen_pairs:
                continue
            seen_pairs.add(pair_key)
            dim_name = "Hosting & Domain" if grp_a == "hosting_stack" else "Required Features"
            contradictions.append(
                ContradictionItem(
                    id=f"ctr-{uuid.uuid4().hex[:10]}",
                    dimensionName=dim_name,
                    conflictType="platform",
                    statementA=ev_a.sourceQuote,
                    sourceA=_source_ref_dict(ev_a),
                    statementB=ev_b.sourceQuote,
                    sourceB=_source_ref_dict(ev_b),
                    explanation=f'Conflicting technology/platform preferences found: "{opt_a}" vs "{opt_b}". Confirm the target stack.',
                )
            )

    return contradictions


async def extract_sources(
    settings: Settings,
    raw_text: str,
    channel: str,
    project_hint: str,
    files: list[IngestFileInput],
) -> ExtractSourcesResponse:
    processed_files: list[IngestedFileResult] = []
    evidence_items: list[SourceEvidenceItem] = []
    text_segments: list[str] = []

    if (raw_text or "").strip():
        temp_id = "src-inline-text"
        cleaned_raw = raw_text.strip()
        text_segments.append(cleaned_raw)
        processed_files.append(
            IngestedFileResult(
                tempId=temp_id,
                filename="Client_Message.txt",
                sourceType="text",
                mimeType="text/plain",
                fileSize=len(cleaned_raw.encode("utf-8")),
                pageCount=None,
                extractionStatus="extracted",
                extractedText=cleaned_raw,
                metadata={"inline": True},
            )
        )
        for line_no, stmt in enumerate(_split_candidate_statements(cleaned_raw), start=1):
            evidence_items.append(
                SourceEvidenceItem(
                    id=f"ev-{uuid.uuid4().hex[:10]}",
                    sourceTempId=temp_id,
                    dimensionName=_classify_dimension(stmt),
                    requirementText=stmt,
                    sourceQuote=stmt[:240],
                    filename="Client_Message.txt",
                    sourceType="text",
                    pageNumber=None,
                    screenshotId=None,
                    lineReference=f"Line {line_no}",
                    boundingBox=None,
                    confidence=85,
                )
            )

    for idx, f in enumerate(files, start=1):
        temp_id = f"src-{idx}-{uuid.uuid4().hex[:6]}"
        try:
            raw_bytes, mime = _decode_base64_file(f.contentBase64, f.mimeType, f.filename)
        except ValueError as val_err:
            processed_files.append(
                IngestedFileResult(
                    tempId=temp_id,
                    filename=f.filename,
                    sourceType=_detect_source_type(f.filename, f.mimeType),
                    mimeType=f.mimeType or "",
                    fileSize=f.size or 0,
                    extractionStatus="failed",
                    extractionError=str(val_err),
                    extractedText="",
                )
            )
            continue

        source_type = _detect_source_type(f.filename, mime)
        if source_type == "unsupported":
            processed_files.append(
                IngestedFileResult(
                    tempId=temp_id,
                    filename=f.filename,
                    sourceType="text",
                    mimeType=mime or "application/octet-stream",
                    fileSize=len(raw_bytes),
                    extractionStatus="failed",
                    extractionError=f"{f.filename}: Unsupported file format. Supported: PDF, DOCX, EML, TXT, PNG, JPG, WebP, GIF.",
                    extractedText="",
                )
            )
            continue

        if source_type == "pdf":
            pages, err = _extract_pdf_pages(raw_bytes, f.filename)
            if err:
                processed_files.append(
                    IngestedFileResult(
                        tempId=temp_id,
                        filename=f.filename,
                        sourceType="pdf",
                        mimeType="application/pdf",
                        fileSize=len(raw_bytes),
                        extractionStatus="failed",
                        extractionError=err,
                        extractedText="",
                    )
                )
                continue

            page_count = len(pages)
            combined_pdf_text = "\n\n".join(p["text"] for p in pages if p["text"]).strip()
            scanned_pages = [p["pageNumber"] for p in pages if p["scanned"]]
            ext_status = "extracted"
            ext_err = ""

            # Run hybrid local/Vision OCR on scanned/image-only pages cleanly
            if scanned_pages:
                ocr_by_page = await extract_scanned_pdf_pages_ocr(
                    settings=settings,
                    raw_bytes=raw_bytes,
                    page_numbers=scanned_pages,
                    filename=f.filename,
                    allow_gemini_fallback=True,
                )
                for p in pages:
                    if p["pageNumber"] in ocr_by_page:
                        ocr_res = ocr_by_page[p["pageNumber"]]
                        if ocr_res.text:
                            p["text"] = ocr_res.text
                            p["ocrConfidence"] = ocr_res.confidence
                            p["boundingBox"] = ocr_res.bounding_boxes[0] if ocr_res.bounding_boxes else None

                combined_pdf_text = "\n\n".join(p["text"] for p in pages if p["text"]).strip()
                unresolved_scanned = [p["pageNumber"] for p in pages if not p["text"].strip()]
                if not combined_pdf_text:
                    ext_status = "ocr_required"
                    ext_err = f"{f.filename}: Scanned PDF contains no extractable text."
                elif unresolved_scanned:
                    ext_status = "partial"
                    ext_err = f"Page(s) {', '.join(map(str, unresolved_scanned))} appear image-based and had no extractable text."

            if combined_pdf_text:
                text_segments.append(combined_pdf_text)

            processed_files.append(
                IngestedFileResult(
                    tempId=temp_id,
                    filename=f.filename,
                    sourceType="pdf",
                    mimeType="application/pdf",
                    fileSize=len(raw_bytes),
                    pageCount=page_count,
                    extractionStatus=ext_status,
                    extractionError=ext_err,
                    extractedText=combined_pdf_text,
                    metadata={"scannedPages": scanned_pages},
                )
            )

            for p in pages:
                if not p["text"]:
                    continue
                for line_no, stmt in enumerate(_split_candidate_statements(p["text"]), start=1):
                    evidence_items.append(
                        SourceEvidenceItem(
                            id=f"ev-{uuid.uuid4().hex[:10]}",
                            sourceTempId=temp_id,
                            dimensionName=_classify_dimension(stmt),
                            requirementText=stmt,
                            sourceQuote=stmt[:240],
                            filename=f.filename,
                            sourceType="pdf",
                            pageNumber=p["pageNumber"],
                            screenshotId=None,
                            lineReference=f"Line {line_no}",
                            boundingBox=p.get("boundingBox"),
                            confidence=p.get("ocrConfidence", 88 if not p["scanned"] else 76),
                        )
                    )

        elif source_type == "docx":
            lines, err = _extract_docx_lines(raw_bytes, f.filename)
            if err:
                processed_files.append(
                    IngestedFileResult(
                        tempId=temp_id,
                        filename=f.filename,
                        sourceType="docx",
                        mimeType=mime,
                        fileSize=len(raw_bytes),
                        extractionStatus="failed",
                        extractionError=err,
                        extractedText="",
                    )
                )
                continue

            full_doc_text = "\n".join(lines).strip()
            if full_doc_text:
                text_segments.append(full_doc_text)
            processed_files.append(
                IngestedFileResult(
                    tempId=temp_id,
                    filename=f.filename,
                    sourceType="docx",
                    mimeType=mime or "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    fileSize=len(raw_bytes),
                    pageCount=None,
                    extractionStatus="extracted" if full_doc_text else "failed",
                    extractionError="" if full_doc_text else f"{f.filename}: Document contains no text.",
                    extractedText=full_doc_text,
                )
            )
            for line_no, stmt in enumerate(_split_candidate_statements(full_doc_text), start=1):
                evidence_items.append(
                    SourceEvidenceItem(
                        id=f"ev-{uuid.uuid4().hex[:10]}",
                        sourceTempId=temp_id,
                        dimensionName=_classify_dimension(stmt),
                        requirementText=stmt,
                        sourceQuote=stmt[:240],
                        filename=f.filename,
                        sourceType="docx",
                        pageNumber=None,
                        screenshotId=None,
                        lineReference=f"Paragraph {line_no}",
                        boundingBox=None,
                        confidence=88,
                    )
                )

        elif source_type == "eml":
            lines, meta, err = _extract_eml_lines(raw_bytes, f.filename)
            if err:
                processed_files.append(
                    IngestedFileResult(
                        tempId=temp_id,
                        filename=f.filename,
                        sourceType="eml",
                        mimeType=mime or "message/rfc822",
                        fileSize=len(raw_bytes),
                        extractionStatus="failed",
                        extractionError=err,
                        extractedText="",
                    )
                )
                continue

            full_email = "\n".join(lines).strip()
            if full_email:
                text_segments.append(full_email)
            processed_files.append(
                IngestedFileResult(
                    tempId=temp_id,
                    filename=f.filename,
                    sourceType="eml",
                    mimeType=mime or "message/rfc822",
                    fileSize=len(raw_bytes),
                    pageCount=None,
                    extractionStatus="extracted" if full_email else "failed",
                    extractionError="" if full_email else f"{f.filename}: Email body is empty.",
                    extractedText=full_email,
                    metadata=meta,
                )
            )
            for line_no, stmt in enumerate(_split_candidate_statements(full_email), start=1):
                evidence_items.append(
                    SourceEvidenceItem(
                        id=f"ev-{uuid.uuid4().hex[:10]}",
                        sourceTempId=temp_id,
                        dimensionName=_classify_dimension(stmt),
                        requirementText=stmt,
                        sourceQuote=stmt[:240],
                        filename=f.filename,
                        sourceType="eml",
                        pageNumber=None,
                        screenshotId=None,
                        lineReference=f"Line {line_no}",
                        boundingBox=None,
                        confidence=86,
                    )
                )

        elif source_type == "image":
            screenshot_id = f"shot-{idx}"
            sniffed = sniff_magic_mime(raw_bytes)
            img_mime = sniffed or (mime if mime in ALLOWED_IMAGE_TYPES else "")
            if sniffed is None:
                processed_files.append(
                    IngestedFileResult(
                        tempId=temp_id,
                        filename=f.filename,
                        sourceType="image",
                        mimeType=mime or "application/octet-stream",
                        fileSize=len(raw_bytes),
                        pageCount=1,
                        extractionStatus="failed",
                        extractionError=f"{f.filename}: File signature is not a supported image (PNG, JPG, WEBP, GIF, or safe SVG).",
                        extractedText="",
                        metadata={"screenshotId": screenshot_id},
                    )
                )
                continue

            try:
                ocr_res = await run_hybrid_image_ocr(
                    settings=settings,
                    raw_bytes=raw_bytes,
                    mime_type=img_mime,
                    filename=f.filename,
                    allow_gemini_fallback=True,
                    strict_pixels=False,
                )
            except ValueError as img_err:
                processed_files.append(
                    IngestedFileResult(
                        tempId=temp_id,
                        filename=f.filename,
                        sourceType="image",
                        mimeType=img_mime,
                        fileSize=len(raw_bytes),
                        pageCount=1,
                        extractionStatus="failed",
                        extractionError=str(img_err),
                        extractedText="",
                        metadata={"screenshotId": screenshot_id},
                    )
                )
                continue

            ocr_text = ocr_res.text.strip()
            if ocr_text:
                text_segments.append(ocr_text)
            processed_files.append(
                IngestedFileResult(
                    tempId=temp_id,
                    filename=f.filename,
                    sourceType="image",
                    mimeType=img_mime,
                    fileSize=len(raw_bytes),
                    pageCount=1,
                    extractionStatus="extracted" if ocr_text else "ocr_required",
                    extractionError=ocr_res.error or "",
                    extractedText=ocr_text,
                    metadata={
                        "screenshotId": screenshot_id,
                        "ocrMethod": ocr_res.method,
                        "ocrConfidence": ocr_res.confidence,
                    },
                )
            )
            first_bbox = ocr_res.bounding_boxes[0] if ocr_res.bounding_boxes else None
            for line_no, stmt in enumerate(_split_candidate_statements(ocr_text), start=1):
                line_bbox = (
                    ocr_res.bounding_boxes[line_no - 1]
                    if line_no - 1 < len(ocr_res.bounding_boxes)
                    else first_bbox
                )
                evidence_items.append(
                    SourceEvidenceItem(
                        id=f"ev-{uuid.uuid4().hex[:10]}",
                        sourceTempId=temp_id,
                        dimensionName=_classify_dimension(stmt),
                        requirementText=stmt,
                        sourceQuote=stmt[:240],
                        filename=f.filename,
                        sourceType="image",
                        pageNumber=None,
                        screenshotId=screenshot_id,
                        lineReference=f"Line {line_no}",
                        boundingBox=line_bbox,
                        confidence=ocr_res.confidence or 78,
                    )
                )

        else:  # plain text
            try:
                txt = raw_bytes.decode("utf-8")
            except UnicodeDecodeError:
                txt = raw_bytes.decode("latin-1", errors="replace")
            txt = txt.strip()
            if txt:
                text_segments.append(txt)
            processed_files.append(
                IngestedFileResult(
                    tempId=temp_id,
                    filename=f.filename,
                    sourceType="text",
                    mimeType=mime or "text/plain",
                    fileSize=len(raw_bytes),
                    pageCount=None,
                    extractionStatus="extracted" if txt else "failed",
                    extractionError="" if txt else f"{f.filename}: Text file is empty.",
                    extractedText=txt,
                )
            )
            for line_no, stmt in enumerate(_split_candidate_statements(txt), start=1):
                evidence_items.append(
                    SourceEvidenceItem(
                        id=f"ev-{uuid.uuid4().hex[:10]}",
                        sourceTempId=temp_id,
                        dimensionName=_classify_dimension(stmt),
                        requirementText=stmt,
                        sourceQuote=stmt[:240],
                        filename=f.filename,
                        sourceType="text",
                        pageNumber=None,
                        screenshotId=None,
                        lineReference=f"Line {line_no}",
                        boundingBox=None,
                        confidence=88,
                    )
                )

    combined_text = "\n\n".join(seg for seg in text_segments if seg.strip()).strip()
    if len(combined_text) < 5:
        failed_reasons = [pf.extractionError for pf in processed_files if pf.extractionError]
        raise ValueError(
            failed_reasons[0]
            if failed_reasons
            else "No readable text could be extracted from the uploaded files."
        )

    evidence_with_dups = _detect_duplicates(evidence_items)
    contradictions = _detect_contradictions(evidence_with_dups)
    total_pages = sum((pf.pageCount or 0) for pf in processed_files if pf.sourceType != "image")
    screenshots_processed = sum(1 for pf in processed_files if pf.sourceType == "image")

    return ExtractSourcesResponse(
        combinedText=combined_text,
        files=processed_files,
        evidenceItems=evidence_with_dups,
        contradictions=contradictions,
        totalPages=total_pages,
        screenshotsProcessed=screenshots_processed,
    )


async def synthesize_brief_from_extracted(
    settings: Settings,
    combined_text: str,
    channel: str,
    project_hint: str,
    files: list[IngestedFileResult],
    evidence_items: list[SourceEvidenceItem],
    contradictions: list[ContradictionItem],
) -> Brief:
    # Analyze combined extracted text (capped at 15,000 chars for analyzer schema compatibility)
    clipped_text = (combined_text or "").strip()[:15000]
    if len(clipped_text) < 5:
        raise ValueError("Combined extracted text must be at least 5 characters.")

    brief: Optional[Brief] = None
    if settings.gemini_configured:
        try:
            brief = await run_gemini_analysis(
                settings=settings,
                raw_text=clipped_text,
                channel=channel,
                project_hint=project_hint,
            )
        except Exception as exc:
            fallback_brief = run_rule_based_analysis(
                raw_text=clipped_text,
                channel=channel,
                project_hint=project_hint,
            )
            brief = fallback_brief.model_copy(
                update={
                    "pipelineTrace": [
                        PipelineStep(
                            step="00 Gemini Fallback",
                            status="adjusted",
                            detail="Live Gemini analysis unavailable; safely fell back to deterministic Rule Engine.",
                        ),
                        *fallback_brief.pipelineTrace,
                    ],
                    "aiMeta": AiUsageMeta(
                        provider="gemini",
                        model=settings.gemini_model,
                        requestStatus="fallback",
                        errorMessage=f"{type(exc).__name__}: {str(exc)[:200]}",
                        tokenUsage=None,
                    ),
                }
            )

    if brief is None:
        brief = run_rule_based_analysis(
            raw_text=clipped_text,
            channel=channel,
            project_hint=project_hint,
        ).model_copy(
            update={
                "aiMeta": AiUsageMeta(
                    provider="rule-based",
                    model="deterministic-rules-v1",
                    requestStatus="success",
                    tokenUsage=None,
                )
            }
        )

    dup_count = sum(1 for ev in evidence_items if ev.duplicateOfId)
    enriched_trace = [
        PipelineStep(
            step="00 Multi-Modal Ingestion",
            status="adjusted" if contradictions or dup_count else "ok",
            detail=f"Processed {len(files)} source(s); found {len(evidence_items)} traced statement(s), {dup_count} duplicate(s), {len(contradictions)} contradiction(s).",
        ),
        *brief.pipelineTrace,
    ]
    return brief.model_copy(update={"pipelineTrace": enriched_trace})


async def run_document_ingestion(
    settings: Settings,
    raw_text: str,
    channel: str,
    project_hint: str,
    files: list[IngestFileInput],
) -> IngestResponse:
    extracted = await extract_sources(
        settings=settings,
        raw_text=raw_text,
        channel=channel,
        project_hint=project_hint,
        files=files,
    )
    brief = await synthesize_brief_from_extracted(
        settings=settings,
        combined_text=extracted.combinedText,
        channel=channel,
        project_hint=project_hint,
        files=extracted.files,
        evidence_items=extracted.evidenceItems,
        contradictions=extracted.contradictions,
    )
    return IngestResponse(
        brief=brief,
        files=extracted.files,
        evidenceItems=extracted.evidenceItems,
        contradictions=extracted.contradictions,
    )
