from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone
from typing import Optional

from .schemas import (
    Brief,
    BriefSection,
    Deliverable,
    Dimension,
    PipelineStep,
    Question,
    ResolveQuestionResponse,
    VagueTerm,
)

VAGUE_PATTERNS: list[tuple[str, str, str]] = [
    ("modern", "Subjective aesthetic descriptor without concrete visual references.", "Ask for 2-3 reference URLs and brand guidelines."),
    ("clean", "Broad layout adjective open to conflicting interpretations.", "Align on layout density, typography tone, and a mood board."),
    ("sleek", "Subjective polish term without UI references.", "Share visual benchmarks or a Figma style guide."),
    ("asap", "Unbounded urgency with no calendar deadline.", "Confirm a concrete target launch date and milestone schedule."),
    ("quickly", "Relative timeline phrase with no fixed date.", "Anchor delivery to a specific calendar deadline."),
    ("fast", "Unbounded performance or timeline expectation.", "Define numeric targets (e.g., Lighthouse 90+ or launch date)."),
    ("etc", "Open-ended scope tail that conceals unpriced features.", "Enumerate every required page, integration, and feature explicitly."),
    ("user-friendly", "Unmeasurable UX goal without user flow benchmarks.", "Define core user journeys and usability sign-off checks."),
    ("scalable", "Requires concrete concurrency or data-volume targets.", "Specify expected users, traffic spikes, and data growth."),
    ("bug-free", "Absolute phrasing with no testable QA boundary.", "Define supported browsers, devices, and severity-1 QA criteria."),
    ("cheap", "No numerical budget range defined.", "Confirm an approved budget bracket before scoping."),
    ("affordable", "Subjective pricing expectation without a range.", "Request a min-max budget range so scope matches investment."),
    ("simple", "Often hides complexity unless features are enumerated.", "List the exact MVP workflows to keep scope unambiguous."),
    ("flexible", "Unbounded adaptability requirement.", "Clarify which fields, workflows, or layouts must be configurable."),
    ("seamless", "Ambiguous integration expectation.", "Name the exact systems, APIs, and error-handling behavior."),
    ("nice", "Vague quality adjective.", "Replace with measurable design or functional criteria."),
]

_WS_RE = re.compile(r"\s+")

_RE_BUDGET = re.compile(r"([$₹€£]\s?[\d,]+(?:\.\d+)?(?:\s?[kKmM])?|\b(?:budget|cost|costs|pricing|quote)\b)", re.IGNORECASE)
_RE_BUDGET_NUMERIC = re.compile(r"[$₹€£]\s?[\d,]+(?:\.\d+)?(?:\s?[kKmM])?", re.IGNORECASE)
_RE_DEADLINE = re.compile(
    r"\b(\d+\s+(?:day|days|week|weeks|month|months)|deadline|launch|due|"
    r"jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|"
    r"aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|202\d)\b",
    re.IGNORECASE,
)
_RE_EXACT_DATE = re.compile(r"(202\d|\b\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2})", re.IGNORECASE)
_RE_PAGES = re.compile(r"\b(\d+\s*(?:core\s*)?(?:page|pages|screen|screens)|page|pages|screen|screens|home|about|contact|dashboard|menu|checkout|login|admin|settings|billing|reports|shop|product detail)\b", re.IGNORECASE)
_RE_EXPLICIT_PAGE_COUNT = re.compile(r"\b\d+\s*(?:core\s*)?(?:page|pages|screen|screens)\b", re.IGNORECASE)
_RE_FEATURES = re.compile(r"\b(form|payment|stripe|razorpay|upi|auth|login|google login|search|filter|filters|export|csv|pdf|api|chat|booking|notification|alerts|cart|wishlist|coupon|coupons|newsletter|cms|analytics|roles|integrations)\b", re.IGNORECASE)
_RE_DESIGN = re.compile(r"\b(figma|logo|brand|theme|modern|clean|minimal|sleek|dark mode|mobile-friendly|responsive|design system|attractive|wireframe)\b", re.IGNORECASE)
_RE_CONTENT = re.compile(r"\b(copy|copywriting|photo|photos|photography|content|text copy|images|assets|logo ready|will provide)\b", re.IGNORECASE)
_RE_HOSTING = re.compile(r"\b(vercel|netlify|aws|azure|gcp|shopify|wordpress|domain|dns|ssl|host|hosted|hosting|postgres|postgresql)\b", re.IGNORECASE)
_RE_REVISIONS = re.compile(r"\b(\d+\s*(?:round|rounds)\s+of\s+revisions?|revision|revisions|round|rounds|feedback|iterations)\b", re.IGNORECASE)
_RE_REVISION_COUNT = re.compile(r"\b\d+\s*(?:round|rounds|revision|revisions)\b", re.IGNORECASE)
_RE_ACCEPTANCE = re.compile(r"\b(lighthouse|qa|test|tested|sign-off|browser|safari|chrome|ios|android|criteria|wcag|seo-friendly|bug-free)\b", re.IGNORECASE)
_RE_ACCEPTANCE_MEASURABLE = re.compile(r"\b(lighthouse\s*\d+|wcag|chrome|safari|ios|android|sign-off)\b", re.IGNORECASE)

_PRIORITY_MAP = {
    "Budget Range": "high",
    "Deadline": "high",
    "Pages / Screens": "high",
    "Required Features": "high",
    "Content Provider": "medium",
    "Design Expectations": "medium",
    "Hosting & Domain": "low",
    "Revisions": "low",
    "Acceptance Criteria": "low",
    "Channel": "low",
}

_QUESTION_TEMPLATES = {
    "Pages / Screens": "Which exact pages or screens must be included at launch (e.g., Home, Services, About, Dashboard, Contact)?",
    "Required Features": "Please list every required feature, integration, and workflow — replacing any open-ended phrases like 'etc.'.",
    "Design Expectations": "Do you have a Figma file, brand guidelines, logo, or 2-3 reference websites that capture your preferred look?",
    "Content Provider": "Will your team supply the final copy, photos, logo files, and brand assets, or should we include content creation?",
    "Budget Range": "What is your approved target budget range so we can align scope and architecture appropriately?",
    "Deadline": "What exact calendar launch date are you targeting, and is it tied to a specific event or milestone?",
    "Hosting & Domain": "Which hosting platform should we deploy to, and do you already own the domain and DNS access?",
    "Revisions": "How many structured rounds of design and development revisions should be included in scope?",
    "Acceptance Criteria": "Which browsers, devices, performance targets (e.g., Lighthouse 90+), or QA checks define final sign-off?",
}


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _normalize_ws(value: str) -> str:
    return _WS_RE.sub(" ", value).strip().lower()


def verify_quote_in_source(quote: str, raw_text: str) -> str:
    """Zero-Assumption guard: keep quote only if verbatim (whitespace-normalized) inside raw_text."""
    cleaned = (quote or "").strip()
    if not cleaned or not raw_text:
        return ""
    if _normalize_ws(cleaned) in _normalize_ws(raw_text):
        return cleaned[:240]
    return ""


def _extract_sentence(text: str, regex: re.Pattern[str]) -> str:
    parts = re.split(r"(?<=[.!?])\s+|\n+", text)
    for part in parts:
        if regex.search(part):
            return part.strip()[:180]
    return ""


def _extract_unique_terms(text: str, regex: re.Pattern[str], limit: int = 6) -> list[str]:
    seen: set[str] = set()
    found: list[str] = []
    for m in regex.finditer(text):
        val = m.group(0).strip()
        key = val.lower()
        if key not in seen:
            seen.add(key)
            found.append(val)
        if len(found) >= limit:
            break
    return found


def compute_clarity_score(dimensions: list[Dimension], questions: list[Question]) -> int:
    if not dimensions:
        return 0
    weights = {"confirmed": 1.0, "unclear": 0.5, "missing": 0.0}
    dim_score = (sum(weights.get(d.status, 0.0) for d in dimensions) / len(dimensions)) * 90.0
    resolved_count = sum(1 for q in questions if q.status == "resolved")
    resolution_bonus = (resolved_count / len(questions)) * 10.0 if questions else 10.0
    return max(0, min(100, round(dim_score + resolution_bonus)))


def enforce_quote_verification(brief: Brief) -> tuple[Brief, int]:
    """Post-process any brief (rule-based or LLM) so unverified or unquoted claims are downgraded."""
    adjusted = 0
    verified_dims: list[Dimension] = []
    for dim in brief.dimensions:
        if dim.quote:
            verified = verify_quote_in_source(dim.quote, brief.rawText)
            if not verified:
                adjusted += 1
                next_status = "unclear" if dim.status == "confirmed" else dim.status
                next_conf = min(dim.confidence, 50) if dim.status == "confirmed" else dim.confidence
                verified_dims.append(
                    dim.model_copy(
                        update={
                            "quote": "",
                            "status": next_status,
                            "confidence": next_conf,
                            "reasoning": f"{dim.reasoning} (Source quote could not be verified verbatim.)".strip(),
                        }
                    )
                )
                continue
            verified_dims.append(dim.model_copy(update={"quote": verified}))
            continue

        # Zero-Assumption rule: a confirmed dimension (except Channel metadata) must carry a verbatim quote
        if dim.status == "confirmed" and dim.name != "Channel":
            adjusted += 1
            verified_dims.append(
                dim.model_copy(
                    update={
                        "status": "unclear",
                        "confidence": min(dim.confidence, 50),
                        "reasoning": f"{dim.reasoning} (No verbatim quote provided to confirm requirement.)".strip(),
                    }
                )
            )
            continue

        verified_dims.append(dim)

    verified_deliverables = [
        d.model_copy(update={"sourceQuote": verify_quote_in_source(d.sourceQuote, brief.rawText)})
        for d in brief.deliverables
    ]

    next_score = compute_clarity_score(verified_dims, brief.questions)
    updated = brief.model_copy(
        update={
            "dimensions": verified_dims,
            "deliverables": verified_deliverables,
            "clarityScore": next_score,
        }
    )
    return updated, adjusted


def run_rule_based_analysis(
    raw_text: str,
    channel: str = "WhatsApp",
    project_hint: str = "",
) -> Brief:
    text = (raw_text or "").strip()
    lower = text.lower()
    now = utc_now_iso()
    brief_id = f"brief-{uuid.uuid4().hex[:16]}"

    vague_terms: list[VagueTerm] = []
    for term, reason, suggestion in VAGUE_PATTERNS:
        pattern = r"\betc\.?" if term == "etc" else rf"\b{re.escape(term)}\b"
        if re.search(pattern, lower):
            vague_terms.append(VagueTerm(phrase=term, reason=reason, suggestion=suggestion))

    def build_dim(
        dim_id: str,
        name: str,
        regex: re.Pattern[str],
        value_fn,
        missing_reason: str,
        uncertain_fn=None,
    ) -> Dimension:
        match = regex.search(text)
        if not match:
            return Dimension(
                id=dim_id,
                name=name,
                status="missing",
                confidence=10,
                extractedValue="To Be Confirmed",
                quote="",
                reasoning=missing_reason,
            )
        quote = verify_quote_in_source(_extract_sentence(text, regex), text)
        uncertain = bool(uncertain_fn(text)) if uncertain_fn else False
        status = "unclear" if uncertain or not quote else "confirmed"
        confidence = 90 if status == "confirmed" else 52
        return Dimension(
            id=dim_id,
            name=name,
            status=status,
            confidence=confidence,
            extractedValue=value_fn(text),
            quote=quote,
            reasoning=(
                "Mentioned in message, but requires measurable clarification."
                if status == "unclear"
                else "Explicitly referenced and quote-verified from the source message."
            ),
        )

    def summarize_matches(regex: re.Pattern[str], fallback: str) -> str:
        items = _extract_unique_terms(text, regex, limit=6)
        return ", ".join(items) if items else fallback

    dimensions: list[Dimension] = [
        Dimension(
            id="dim-channel",
            name="Channel",
            status="confirmed",
            confidence=98,
            extractedValue=f"{channel} intake",
            quote=text[:120],
            reasoning=f"Submitted via {channel}. Confirm preferred formal sign-off channel.",
        ),
        build_dim(
            "dim-pages",
            "Pages / Screens",
            _RE_PAGES,
            lambda t: f"Referenced: {summarize_matches(_RE_PAGES, 'Pages mentioned')}",
            "No explicit sitemap or page count stated.",
            lambda t: not bool(_RE_EXPLICIT_PAGE_COUNT.search(t)),
        ),
        build_dim(
            "dim-features",
            "Required Features",
            _RE_FEATURES,
            lambda t: summarize_matches(_RE_FEATURES, "Interactive features referenced"),
            "No specific functional capabilities listed.",
            lambda t: bool(re.search(r"\betc\b", t, re.IGNORECASE)),
        ),
        build_dim(
            "dim-design",
            "Design Expectations",
            _RE_DESIGN,
            lambda t: summarize_matches(_RE_DESIGN, "Style preferences noted"),
            "No brand guidelines or design references provided.",
            lambda t: not bool(re.search(r"\b(figma|design system|brand guidelines)\b", t, re.IGNORECASE)),
        ),
        build_dim(
            "dim-content",
            "Content Provider",
            _RE_CONTENT,
            lambda t: f"Assets noted: {summarize_matches(_RE_CONTENT, 'Content assets mentioned')}",
            "Ownership of copy, images, and brand assets is unstated.",
            lambda t: not bool(re.search(r"\b(will provide|already have|client will|ready)\b", t, re.IGNORECASE)),
        ),
        build_dim(
            "dim-budget",
            "Budget Range",
            _RE_BUDGET,
            lambda t: (
                f"Stated budget: {', '.join(_extract_unique_terms(t, _RE_BUDGET_NUMERIC, 2))}"
                if _RE_BUDGET_NUMERIC.search(t)
                else "Pricing requested (no range provided)"
            ),
            "No approved budget range provided.",
            lambda t: not bool(_RE_BUDGET_NUMERIC.search(t)),
        ),
        build_dim(
            "dim-deadline",
            "Deadline",
            _RE_DEADLINE,
            lambda t: summarize_matches(_RE_DEADLINE, "Timeline cue detected"),
            "No target launch date specified.",
            lambda t: not bool(_RE_EXACT_DATE.search(t)),
        ),
        build_dim(
            "dim-hosting",
            "Hosting & Domain",
            _RE_HOSTING,
            lambda t: summarize_matches(_RE_HOSTING, "Hosting platform mentioned"),
            "Hosting provider, DNS access, and domain ownership are not specified.",
            lambda t: not bool(re.search(r"\b(vercel|netlify|aws|azure|gcp|shopify|wordpress)\b", t, re.IGNORECASE)),
        ),
        build_dim(
            "dim-revisions",
            "Revisions",
            _RE_REVISIONS,
            lambda t: summarize_matches(_RE_REVISIONS, "Revision expectations noted"),
            "Number of included revision rounds is unstated.",
            lambda t: not bool(_RE_REVISION_COUNT.search(t)),
        ),
        build_dim(
            "dim-acceptance",
            "Acceptance Criteria",
            _RE_ACCEPTANCE,
            lambda t: summarize_matches(_RE_ACCEPTANCE, "QA/acceptance targets mentioned"),
            "No measurable sign-off or QA criteria defined.",
            lambda t: not bool(_RE_ACCEPTANCE_MEASURABLE.search(t)),
        ),
    ]

    questions: list[Question] = []
    for idx, dim in enumerate(dimensions):
        if dim.status == "confirmed":
            continue
        questions.append(
            Question(
                id=f"q-{uuid.uuid4().hex[:8]}-{idx}",
                priority=_PRIORITY_MAP.get(dim.name, "low"),
                dimension=dim.name,
                text=_QUESTION_TEMPLATES.get(
                    dim.name,
                    f"Could you clarify your exact expectations for {dim.name.lower()}?",
                ),
                whyItMatters=dim.reasoning,
                answer="",
                status="open",
            )
        )

    clarity_score = compute_clarity_score(dimensions, questions)

    cleaned_first_line = re.sub(r"^Subject:\s*", "", text, flags=re.IGNORECASE)
    cleaned_first_line = re.split(r"[.!?\n]", cleaned_first_line)[0].strip()
    title = (project_hint or "").strip() or cleaned_first_line[:60].strip() or "Untitled Project Brief"
    title = title[:200]

    confirmed_count = sum(1 for d in dimensions if d.status == "confirmed")
    unclear_count = sum(1 for d in dimensions if d.status == "unclear")
    missing_count = sum(1 for d in dimensions if d.status == "missing")

    summary = (
        f"Analyzed {len(text)} characters from {channel}. "
        f"Found {confirmed_count} confirmed dimension(s), {unclear_count} unclear item(s), "
        f"and {missing_count} missing decision(s) requiring clarification before quoting."
    )

    confirmed_lines = [f"- **{d.name}:** {d.extractedValue}" for d in dimensions if d.status == "confirmed"]
    open_lines = [f"- **{d.name}:** {d.extractedValue}" for d in dimensions if d.status != "confirmed"]

    brief_sections = [
        BriefSection(
            id="sec-overview",
            title="Project Overview",
            content=(
                f"Structured brief generated from the client's **{channel}** request via the "
                "ORBIT Python Zero-Assumption Engine. Source quotes are verified verbatim against the original message."
            ),
        ),
        BriefSection(
            id="sec-confirmed",
            title="Confirmed Requirements",
            content="\n".join(confirmed_lines) if confirmed_lines else "- Only source channel is confirmed so far.",
        ),
        BriefSection(
            id="sec-raw-summary",
            title="Original Request Snapshot",
            content=f"> {text[:420]}{'…' if len(text) > 420 else ''}",
        ),
        BriefSection(
            id="sec-open-items",
            title="Items To Be Confirmed",
            content="\n".join(open_lines) if open_lines else "- All 10 dimensions confirmed!",
        ),
    ]

    dim_by_name = {d.name: d for d in dimensions}
    deliverables = [
        Deliverable(
            id=f"del-{uuid.uuid4().hex[:8]}-1",
            title="Review and resolve all open client clarification questions",
            category="Discovery",
            owner="PM + Client",
            done=False,
            sourceQuote="",
        ),
        Deliverable(
            id=f"del-{uuid.uuid4().hex[:8]}-2",
            title="Lock final sitemap, pages, and feature checklist",
            category="Discovery",
            owner="PM + Client",
            done=False,
            sourceQuote=dim_by_name["Pages / Screens"].quote,
        ),
        Deliverable(
            id=f"del-{uuid.uuid4().hex[:8]}-3",
            title="Align on brand guidelines, wireframes, and UI mockups",
            category="Design",
            owner="Design Team",
            done=False,
            sourceQuote=dim_by_name["Design Expectations"].quote,
        ),
        Deliverable(
            id=f"del-{uuid.uuid4().hex[:8]}-4",
            title="Implement approved features, backend APIs, and responsive UI",
            category="Frontend",
            owner="Engineering",
            done=False,
            sourceQuote=dim_by_name["Required Features"].quote,
        ),
        Deliverable(
            id=f"del-{uuid.uuid4().hex[:8]}-5",
            title="Configure hosting, domain DNS, SSL, and production security",
            category="Launch",
            owner="Engineering",
            done=False,
            sourceQuote=dim_by_name["Hosting & Domain"].quote,
        ),
        Deliverable(
            id=f"del-{uuid.uuid4().hex[:8]}-6",
            title="Run cross-browser QA and obtain final client sign-off",
            category="QA",
            owner="QA + Client",
            done=False,
            sourceQuote=dim_by_name["Acceptance Criteria"].quote,
        ),
    ]

    trace = [
        PipelineStep(step="01 Input Capture", status="ok", detail=f"Validated {len(text)} characters from {channel}."),
        PipelineStep(step="02 Requirement Extraction", status="ok", detail="Evaluated all 10 ORBIT dimensions."),
        PipelineStep(
            step="03 Ambiguity Scan",
            status="adjusted" if vague_terms else "ok",
            detail=f"Detected {len(vague_terms)} vague or unbounded term(s).",
        ),
        PipelineStep(step="04 Quote Verification", status="ok", detail="Verified all extracted quotes verbatim against raw text."),
        PipelineStep(step="05 Brief Synthesis", status="ok", detail=f"Generated {len(questions)} prioritized question(s) and {len(deliverables)} starter deliverables."),
    ]

    return Brief(
        id=brief_id,
        title=title,
        channel=channel,
        engineMode="rule-based",
        clarityScore=clarity_score,
        createdAt=now,
        updatedAt=now,
        rawText=text,
        summary=summary,
        vagueTerms=vague_terms,
        dimensions=dimensions,
        briefSections=brief_sections,
        deliverables=deliverables,
        questions=questions,
        pipelineTrace=trace,
    )


def resolve_question_analysis(
    brief: Brief,
    question_id: str,
    answer: str = "",
    requested_status: Optional[str] = None,
) -> ResolveQuestionResponse:
    trimmed_answer = (answer or "").strip()
    next_status = requested_status or ("resolved" if trimmed_answer else "open")
    prev_score = brief.clarityScore
    now = utc_now_iso()

    target_question: Optional[Question] = None
    next_questions: list[Question] = []
    for q in brief.questions:
        if q.id == question_id:
            target_question = q.model_copy(
                update={
                    "answer": "" if next_status == "open" else trimmed_answer,
                    "status": next_status,
                    "resolvedAt": now if next_status == "resolved" else None,
                }
            )
            next_questions.append(target_question)
        else:
            next_questions.append(q)

    if target_question is None:
        return ResolveQuestionResponse(updatedBrief=brief, scoreDelta=0, matchedDimension=None)

    matched_dimension: Optional[str] = None
    next_dimensions: list[Dimension] = []
    for dim in brief.dimensions:
        if target_question.dimension and dim.name.lower() == target_question.dimension.lower():
            matched_dimension = dim.name
            if next_status == "resolved" and trimmed_answer:
                next_dimensions.append(
                    dim.model_copy(
                        update={
                            "status": "confirmed",
                            "confidence": max(dim.confidence, 92),
                            "extractedValue": trimmed_answer,
                            "reasoning": f'Confirmed via client reply to Q: "{target_question.text}"',
                        }
                    )
                )
                continue
            if next_status == "open":
                next_dimensions.append(
                    dim.model_copy(
                        update={
                            "status": "unclear" if dim.quote else "missing",
                            "confidence": 48 if dim.quote else 12,
                            "extractedValue": dim.extractedValue if dim.quote else "To Be Confirmed",
                            "reasoning": "Reopened — awaiting updated confirmation from client.",
                        }
                    )
                )
                continue
        next_dimensions.append(dim)

    resolved_qa = [q for q in next_questions if q.status == "resolved" and q.answer]
    base_sections = [s for s in brief.briefSections if s.id != "sec-resolved-decisions"]
    if resolved_qa:
        base_sections.append(
            BriefSection(
                id="sec-resolved-decisions",
                title="Confirmed Client Decisions",
                content="\n".join(f"- **{q.dimension}:** {q.answer}" for q in resolved_qa),
            )
        )

    next_score = compute_clarity_score(next_dimensions, next_questions)
    updated_brief = brief.model_copy(
        update={
            "dimensions": next_dimensions,
            "questions": next_questions,
            "briefSections": base_sections,
            "clarityScore": next_score,
            "updatedAt": now,
        }
    )

    return ResolveQuestionResponse(
        updatedBrief=updated_brief,
        scoreDelta=next_score - prev_score,
        matchedDimension=matched_dimension,
    )
