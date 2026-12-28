from __future__ import annotations

import os

from fastapi.testclient import TestClient

os.environ["INTERNAL_API_KEY"] = "test-internal-secret-key-123456"
os.environ["GEMINI_API_KEY"] = ""

from app.analyzer import (  # noqa: E402
    compute_clarity_score,
    run_rule_based_analysis,
    verify_quote_in_source,
)
from app.main import app  # noqa: E402

client = TestClient(app)
AUTH_HEADERS = {"X-Internal-API-Key": "test-internal-secret-key-123456"}


def test_health_endpoint_is_minimal() -> None:
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is True
    assert body["mode"] == "rule-based"
    assert "internal" not in str(body).lower() or body["service"] == "orbit-python-engine"


def test_internal_endpoints_require_api_key() -> None:
    payload = {"rawText": "Build a modern website ASAP with a contact form.", "channel": "WhatsApp"}
    assert client.post("/internal/analyze", json=payload).status_code == 401
    assert client.post("/internal/analyze", json=payload, headers={"X-Internal-API-Key": "wrong"}).status_code == 401


def test_analyze_detects_vague_terms_and_all_10_dimensions() -> None:
    payload = {
        "rawText": "Need a modern web app with Stripe checkout and Vercel hosting ASAP. Budget around $5,000.",
        "channel": "Slack",
        "projectHint": "Custom Portal",
    }
    res = client.post("/internal/analyze", json=payload, headers=AUTH_HEADERS)
    assert res.status_code == 200
    brief = res.json()
    assert brief["title"] == "Custom Portal"
    assert brief["channel"] == "Slack"
    assert brief["engineMode"] == "rule-based"
    assert len(brief["dimensions"]) == 10
    assert any(v["phrase"] == "modern" for v in brief["vagueTerms"])
    assert any(v["phrase"] == "asap" for v in brief["vagueTerms"])
    budget_dim = next(d for d in brief["dimensions"] if d["name"] == "Budget Range")
    assert budget_dim["status"] == "confirmed"
    assert brief["clarityScore"] == compute_clarity_score(
        [type("D", (), d)() for d in brief["dimensions"]],
        [type("Q", (), q)() for q in brief["questions"]],
    )
    for dim in brief["dimensions"]:
        if dim["quote"]:
            assert verify_quote_in_source(dim["quote"], brief["rawText"]) != ""


def test_resolve_question_promotes_dimension_and_updates_score() -> None:
    brief = run_rule_based_analysis(
        raw_text="Hi! We need a modern website quickly with a contact form, etc.",
        channel="WhatsApp",
    )
    budget_q = next(q for q in brief.questions if q.dimension == "Budget Range")
    res = client.post(
        "/internal/resolve-question",
        json={
            "brief": brief.model_dump(),
            "questionId": budget_q.id,
            "answer": "$4,000 approved",
            "status": "resolved",
        },
        headers=AUTH_HEADERS,
    )
    assert res.status_code == 200
    body = res.json()
    assert body["matchedDimension"] == "Budget Range"
    assert body["scoreDelta"] > 0
    assert any(s["id"] == "sec-resolved-decisions" for s in body["updatedBrief"]["briefSections"])


def test_verify_quote_rejects_hallucinated_quote() -> None:
    assert verify_quote_in_source("budget is $50000", "We need a simple site.") == ""
    assert verify_quote_in_source("simple site", "We need a simple   site.") == "simple site"


def test_rejects_image_only_without_gemini_key() -> None:
    res = client.post(
        "/internal/analyze",
        json={
            "rawText": "",
            "channel": "WhatsApp",
            "imageBase64": "data:image/png;base64,iVBORw0KGgo=",
            "imageMimeType": "image/png",
        },
        headers=AUTH_HEADERS,
    )
    assert res.status_code == 400


def test_extract_sources_and_synthesize_brief_pipeline() -> None:
    payload = {
        "rawText": "Subject: Deforestation monitoring web app\nWe need a modern web app with 5 core screens on AWS ASAP.",
        "channel": "Email",
        "projectHint": "ForestWatch",
        "files": [],
    }
    assert client.post("/internal/extract-sources", json=payload).status_code == 401

    ext_res = client.post("/internal/extract-sources", json=payload, headers=AUTH_HEADERS)
    assert ext_res.status_code == 200
    extracted = ext_res.json()
    assert len(extracted["files"]) == 1
    assert len(extracted["evidenceItems"]) >= 1

    syn_res = client.post(
        "/internal/synthesize-brief",
        json={
            "combinedText": extracted["combinedText"],
            "channel": "Email",
            "projectHint": "ForestWatch",
            "files": extracted["files"],
            "evidenceItems": extracted["evidenceItems"],
            "contradictions": extracted["contradictions"],
        },
        headers=AUTH_HEADERS,
    )
    assert syn_res.status_code == 200
    brief = syn_res.json()
    assert brief["title"] == "ForestWatch"
    assert len(brief["dimensions"]) == 10
    assert any(s["step"].startswith("00 Multi-Modal") for s in brief["pipelineTrace"])


def test_mocked_gemini_valid_malformed_retry_timeout_and_hallucinated_quote(monkeypatch) -> None:
    import base64
    import io
    import json
    import httpx
    from PIL import Image, ImageDraw, ImageFont

    img = Image.new("RGB", (640, 140), color=(255, 255, 255))
    draw = ImageDraw.Draw(img)
    font = ImageFont.load_default(size=22) if hasattr(ImageFont, "load_default") else None
    draw.text((20, 40), "Build a mobile booking app with budget $4000.", fill=(0, 0, 0), font=font)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    png_b64 = f"data:image/png;base64,{base64.b64encode(buf.getvalue()).decode('ascii')}"

    valid_gemini_json = json.dumps({
        "title": "Booking App",
        "rawText": "Build a mobile booking app with budget $4000.",
        "summary": "Mobile booking app with confirmed $4000 budget.",
        "vagueTerms": [],
        "dimensions": [
            {"id": "dim-channel", "name": "Channel", "status": "confirmed", "confidence": 100, "extractedValue": "WhatsApp", "quote": "", "reasoning": "Channel"},
            {"id": "dim-pages", "name": "Pages / Screens", "status": "missing", "confidence": 10, "extractedValue": "To Be Confirmed", "quote": "", "reasoning": "Missing"},
            {"id": "dim-features", "name": "Required Features", "status": "confirmed", "confidence": 90, "extractedValue": "Booking", "quote": "mobile booking app", "reasoning": "Explicit"},
            {"id": "dim-design", "name": "Design Expectations", "status": "missing", "confidence": 10, "extractedValue": "To Be Confirmed", "quote": "", "reasoning": "Missing"},
            {"id": "dim-content", "name": "Content Provider", "status": "missing", "confidence": 10, "extractedValue": "To Be Confirmed", "quote": "", "reasoning": "Missing"},
            {"id": "dim-budget", "name": "Budget Range", "status": "confirmed", "confidence": 95, "extractedValue": "$4000", "quote": "budget $4000", "reasoning": "Explicit"},
            {"id": "dim-deadline", "name": "Deadline", "status": "confirmed", "confidence": 99, "extractedValue": "Next Friday", "quote": "finish by next Friday", "reasoning": "Hallucinated"},
            {"id": "dim-hosting", "name": "Hosting & Domain", "status": "missing", "confidence": 10, "extractedValue": "To Be Confirmed", "quote": "", "reasoning": "Missing"},
            {"id": "dim-revisions", "name": "Revisions", "status": "missing", "confidence": 10, "extractedValue": "To Be Confirmed", "quote": "", "reasoning": "Missing"},
            {"id": "dim-acceptance", "name": "Acceptance Criteria", "status": "missing", "confidence": 10, "extractedValue": "To Be Confirmed", "quote": "", "reasoning": "Missing"},
        ],
        "briefSections": [{"id": "sec-overview", "title": "Overview", "content": "Booking app brief"}],
        "deliverables": [{"id": "del-1", "title": "Booking flow", "category": "Frontend", "owner": "Team", "done": False, "sourceQuote": "mobile booking app"}],
        "questions": [{"id": "q-1", "priority": "high", "dimension": "Pages / Screens", "text": "Which screens?", "whyItMatters": "Scope", "answer": "", "status": "open"}],
    })

    # Scenario 1 & 2 & 15: Malformed JSON on attempt 1 -> Valid JSON on attempt 2 -> Hallucinated quote downgraded!
    call_counter = {"n": 0}

    class MockResponse:
        def __init__(self, status_code: int, body: dict):
            self.status_code = status_code
            self._body = body

        def json(self):
            return self._body

    class MockAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, *args, **kwargs):
            call_counter["n"] += 1
            if call_counter["n"] == 1:
                return MockResponse(200, {"candidates": [{"content": {"parts": [{"text": "NOT VALID JSON {{"}]}}]})
            return MockResponse(200, {
                "candidates": [{"content": {"parts": [{"text": f"```json\n{valid_gemini_json}\n```"}]}}],
                "usageMetadata": {"totalTokenCount": 120},
            })

    monkeypatch.setenv("GEMINI_API_KEY", "mock-key-not-real")
    monkeypatch.setattr(httpx, "AsyncClient", MockAsyncClient)

    res = client.post(
        "/internal/analyze",
        json={"rawText": "Build a mobile booking app with budget $4000.", "channel": "WhatsApp", "imageBase64": png_b64, "imageMimeType": "image/png"},
        headers=AUTH_HEADERS,
    )
    assert res.status_code == 200
    assert call_counter["n"] == 2
    b = res.json()
    assert b["engineMode"] == "gemini"
    # Hallucinated Deadline quote must be downgraded from confirmed -> unclear!
    dl = next(d for d in b["dimensions"] if d["name"] == "Deadline")
    assert dl["status"] == "unclear"
    assert dl["quote"] == ""

    # Scenario 13: Timeout falls back cleanly to local OCR + deterministic Rule Engine
    class TimeoutClient:
        def __init__(self, *args, **kwargs):
            pass
        async def __aenter__(self):
            return self
        async def __aexit__(self, *args):
            return False
        async def post(self, *args, **kwargs):
            raise httpx.ReadTimeout("simulated timeout")

    monkeypatch.setattr(httpx, "AsyncClient", TimeoutClient)
    fb_res = client.post(
        "/internal/analyze",
        json={"rawText": "Build a mobile booking app with budget $4000.", "channel": "WhatsApp"},
        headers=AUTH_HEADERS,
    )
    assert fb_res.status_code == 200
    assert fb_res.json()["engineMode"] == "rule-based"
    assert fb_res.json()["aiMeta"]["requestStatus"] == "fallback"

    monkeypatch.setenv("GEMINI_API_KEY", "")


def test_python_config_binds_zero_addr_and_port_in_production(monkeypatch) -> None:
    from app.config import get_settings

    monkeypatch.setenv("NODE_ENV", "production")
    monkeypatch.delenv("PYTHON_SERVICE_HOST", raising=False)
    monkeypatch.delenv("HOST", raising=False)
    monkeypatch.delenv("PYTHON_SERVICE_PORT", raising=False)
    monkeypatch.setenv("PORT", "10000")

    prod_settings = get_settings()
    assert prod_settings.host == "0.0.0.0"
    assert prod_settings.port == 10000

    monkeypatch.setenv("NODE_ENV", "development")
    monkeypatch.setenv("PYTHON_SERVICE_PORT", "8001")
    monkeypatch.setenv("PORT", "3001")
    dev_settings = get_settings()
    assert dev_settings.host == "127.0.0.1"
    assert dev_settings.port == 8001
