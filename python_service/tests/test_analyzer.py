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
