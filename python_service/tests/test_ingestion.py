from __future__ import annotations

import base64
import io
import os
from email.message import EmailMessage

import docx
from fastapi.testclient import TestClient

os.environ["INTERNAL_API_KEY"] = "test-internal-secret-key-123456"
os.environ["GEMINI_API_KEY"] = ""

from app.main import app  # noqa: E402

client = TestClient(app)
AUTH_HEADERS = {"X-Internal-API-Key": "test-internal-secret-key-123456"}


def _build_minimal_pdf(pages_text: list[str]) -> bytes:
    """Build a valid multi-page PDF without requiring reportlab."""
    objects: list[bytes] = []
    # 1: Catalog, 2: Pages
    page_ids = []
    font_id = 3 + len(pages_text) * 2
    for idx in range(len(pages_text)):
        page_ids.append(3 + idx * 2)

    objects.append(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n")
    kids = " ".join(f"{pid} 0 R" for pid in page_ids)
    objects.append(f"2 0 obj\n<< /Type /Pages /Kids [{kids}] /Count {len(pages_text)} >>\nendobj\n".encode("ascii"))

    for idx, text in enumerate(pages_text):
        p_id = 3 + idx * 2
        c_id = p_id + 1
        objects.append(
            f"{p_id} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents {c_id} 0 R /Resources << /Font << /F1 {font_id} 0 R >> >> >>\nendobj\n".encode("ascii")
        )
        stream_lines = ["BT", "/F1 12 Tf", "50 740 Td"]
        for line_i, ln in enumerate(text.splitlines()):
            safe = ln.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
            if line_i > 0:
                stream_lines.append("0 -18 Td")
            stream_lines.append(f"({safe}) Tj")
        stream_lines.append("ET")
        stream = "\n".join(stream_lines).encode("latin-1", errors="replace")
        objects.append(
            f"{c_id} 0 obj\n<< /Length {len(stream)} >>\nstream\n".encode("ascii")
            + stream
            + b"\nendstream\nendobj\n"
        )

    objects.append(
        f"{font_id} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n".encode("ascii")
    )

    buf = io.BytesIO()
    buf.write(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objects:
        offsets.append(buf.tell())
        buf.write(obj)
    xref_pos = buf.tell()
    buf.write(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode("ascii"))
    for off in offsets[1:]:
        buf.write(f"{off:010d} 00000 n \n".encode("ascii"))
    buf.write(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii")
    )
    return buf.getvalue()


def _build_docx(paragraphs: list[str]) -> bytes:
    d = docx.Document()
    for p in paragraphs:
        d.add_paragraph(p)
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def _build_eml(subject: str, sender: str, body: str) -> bytes:
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = sender
    msg["To"] = "pm@orbit.studio"
    msg["Date"] = "Sat, 26 Dec 2026 10:00:00 +0530"
    msg.set_content(body)
    return msg.as_bytes()


def test_ingest_multipage_pdf_preserves_page_provenance() -> None:
    pdf_bytes = _build_minimal_pdf([
        "We need a mobile-friendly B2B portal with Stripe payments.\nTarget budget is INR 50,000.",
        "Deliver the project within 30 days on Vercel hosting.\nInclude 5 core pages and 2 rounds of revisions.",
    ])
    res = client.post(
        "/internal/ingest",
        headers=AUTH_HEADERS,
        json={
            "channel": "Email",
            "projectHint": "B2B RFP",
            "files": [
                {
                    "filename": "Client_RFP.pdf",
                    "mimeType": "application/pdf",
                    "size": len(pdf_bytes),
                    "contentBase64": base64.b64encode(pdf_bytes).decode("ascii"),
                }
            ],
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["files"][0]["pageCount"] == 2
    assert body["files"][0]["extractionStatus"] == "extracted"
    pages = {ev["pageNumber"] for ev in body["evidenceItems"]}
    assert 1 in pages and 2 in pages
    assert all(ev["boundingBox"] is None for ev in body["evidenceItems"])


def test_ingest_docx_eml_duplicates_and_contradictions() -> None:
    docx_bytes = _build_docx([
        "Website must support mobile devices.",
        "Approved project budget is ₹50,000.",
        "Project delivery timeline is 30 days.",
    ])
    eml_bytes = _build_eml(
        "Updated Scope & Budget",
        "client@example.com",
        "Website must support mobile devices.\nApproved project budget is ₹75,000.\nProject delivery timeline is 45 days.",
    )
    res = client.post(
        "/internal/ingest",
        headers=AUTH_HEADERS,
        json={
            "channel": "Email",
            "files": [
                {
                    "filename": "spec.docx",
                    "mimeType": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    "size": len(docx_bytes),
                    "contentBase64": base64.b64encode(docx_bytes).decode("ascii"),
                },
                {
                    "filename": "followup.eml",
                    "mimeType": "message/rfc822",
                    "size": len(eml_bytes),
                    "contentBase64": base64.b64encode(eml_bytes).decode("ascii"),
                },
            ],
        },
    )
    assert res.status_code == 200
    body = res.json()
    # Both duplicate occurrences must remain in evidenceItems
    dups = [ev for ev in body["evidenceItems"] if ev["similarityType"] in {"exact_duplicate", "near_duplicate"}]
    assert len(dups) >= 1
    assert any(ev["filename"] == "spec.docx" for ev in body["evidenceItems"])
    assert any(ev["filename"] == "followup.eml" for ev in body["evidenceItems"])

    # Contradictions detected for both budget (₹50,000 vs ₹75,000) and deadline (30 vs 45 days)
    c_types = {c["conflictType"] for c in body["contradictions"]}
    assert "budget" in c_types
    assert "deadline" in c_types
    assert all(c["resolutionStatus"] == "unresolved" for c in body["contradictions"])


def test_ingest_handles_scanned_pdf_screenshots_invalid_empty_and_unsupported_files() -> None:
    empty_pdf = _build_minimal_pdf(["   "])
    fake_png = base64.b64encode(b"\x89PNG\r\n\x1a\nfake").decode("ascii")
    res = client.post(
        "/internal/ingest",
        headers=AUTH_HEADERS,
        json={
            "rawText": "Fallback valid note about building a contact form.",
            "channel": "Slack",
            "files": [
                {
                    "filename": "scanned.pdf",
                    "mimeType": "application/pdf",
                    "size": len(empty_pdf),
                    "contentBase64": base64.b64encode(empty_pdf).decode("ascii"),
                },
                {
                    "filename": "whatsapp1.png",
                    "mimeType": "image/png",
                    "size": 12,
                    "contentBase64": fake_png,
                },
                {
                    "filename": "malware.exe",
                    "mimeType": "application/octet-stream",
                    "size": 10,
                    "contentBase64": base64.b64encode(b"MZ123").decode("ascii"),
                },
                {
                    "filename": "broken.docx",
                    "mimeType": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    "size": 10,
                    "contentBase64": base64.b64encode(b"not-a-zip").decode("ascii"),
                },
                {
                    "filename": "empty.txt",
                    "mimeType": "text/plain",
                    "size": 0,
                    "contentBase64": "",
                },
            ],
        },
    )
    assert res.status_code == 200
    statuses = {f["filename"]: f["extractionStatus"] for f in res.json()["files"]}
    assert statuses["scanned.pdf"] == "ocr_required"
    assert statuses["whatsapp1.png"] == "ocr_required"
    assert statuses["malware.exe"] == "failed"
    assert statuses["broken.docx"] == "failed"


def test_ingest_rejects_oversized_file_cleanly() -> None:
    huge = b"A" * (10 * 1024 * 1024 + 5)
    res = client.post(
        "/internal/ingest",
        headers=AUTH_HEADERS,
        json={
            "channel": "Notes",
            "files": [
                {
                    "filename": "too_big.txt",
                    "mimeType": "text/plain",
                    "size": len(huge),
                    "contentBase64": base64.b64encode(huge).decode("ascii"),
                }
            ],
        },
    )
    assert res.status_code == 400
    assert "10 MB" in res.json()["detail"]
