from __future__ import annotations

import base64
import io
import os
from email.message import EmailMessage

import docx
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont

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


def _render_text_image(text_lines: list[str], fmt: str = "PNG") -> bytes:
    img = Image.new("RGB", (920, 260), color=(255, 255, 255))
    draw = ImageDraw.Draw(img)
    font = None
    for candidate in ("C:/Windows/Fonts/arial.ttf", "C:/Windows/Fonts/segoeui.ttf", "arial.ttf"):
        if os.path.exists(candidate):
            try:
                font = ImageFont.truetype(candidate, 28)
                break
            except Exception:
                pass
    if font is None:
        font = ImageFont.load_default(size=24) if hasattr(ImageFont, "load_default") else None

    y = 28
    for line in text_lines:
        draw.text((28, y), line, fill=(10, 10, 10), font=font)
        y += 46

    buf = io.BytesIO()
    img.save(buf, format=fmt)
    return buf.getvalue()


def test_real_png_jpg_webp_and_svg_screenshots_extract_text_locally_without_gemini() -> None:
    sample_lines = [
        "Build an online store with Stripe payments and login.",
        "Budget is $5000 and deadline is 30 days.",
    ]

    for ext, mime, fmt in [
        ("shot.png", "image/png", "PNG"),
        ("shot.jpg", "image/jpeg", "JPEG"),
        ("shot.webp", "image/webp", "WEBP"),
    ]:
        img_bytes = _render_text_image(sample_lines, fmt=fmt)
        res = client.post(
            "/internal/analyze",
            headers=AUTH_HEADERS,
            json={
                "rawText": "",
                "channel": "WhatsApp",
                "projectHint": f"OCR {fmt}",
                "imageBase64": f"data:{mime};base64,{base64.b64encode(img_bytes).decode('ascii')}",
                "imageMimeType": mime,
            },
        )
        assert res.status_code == 200, f"{fmt} failed: {res.text}"
        body = res.json()
        assert body["title"] == f"OCR {fmt}"
        assert len(body["dimensions"]) == 10
        assert "5000" in body["rawText"] or "Stripe" in body["rawText"]

    # Valid safe SVG rasterized and extracted cleanly
    svg_bytes = (
        b'<svg xmlns="http://www.w3.org/2000/svg" width="700" height="140">'
        b'<rect width="700" height="140" fill="white"/>'
        b'<text x="20" y="55" fill="black" font-size="24">Need a modern studio website ASAP.</text>'
        b'<text x="20" y="95" fill="black" font-size="24">Target budget is $3500 with contact form.</text>'
        b"</svg>"
    )
    svg_res = client.post(
        "/internal/analyze",
        headers=AUTH_HEADERS,
        json={
            "rawText": "",
            "channel": "Slack",
            "imageBase64": f"data:image/svg+xml;base64,{base64.b64encode(svg_bytes).decode('ascii')}",
            "imageMimeType": "image/svg+xml",
        },
    )
    assert svg_res.status_code == 200
    svg_brief = svg_res.json()
    assert any(v["phrase"] == "modern" for v in svg_brief["vagueTerms"])
    assert "3500" in svg_brief["rawText"]


def test_empty_corrupted_spoofed_unsafe_svg_and_blank_images_return_clear_errors() -> None:
    # Empty image
    empty_res = client.post(
        "/internal/analyze",
        headers=AUTH_HEADERS,
        json={"rawText": "", "channel": "WhatsApp", "imageBase64": "", "imageMimeType": "image/png"},
    )
    assert empty_res.status_code in (400, 422)

    # Spoofed text masquerading as PNG
    spoof_res = client.post(
        "/internal/analyze",
        headers=AUTH_HEADERS,
        json={
            "rawText": "",
            "channel": "WhatsApp",
            "imageBase64": base64.b64encode(b"this is plain text not a png").decode("ascii"),
            "imageMimeType": "image/png",
        },
    )
    assert spoof_res.status_code == 400
    assert "Unsupported or corrupted image" in spoof_res.json()["detail"]

    # Unsafe SVG with <script>
    unsafe_svg = b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><text>Hello</text></svg>'
    unsafe_res = client.post(
        "/internal/analyze",
        headers=AUTH_HEADERS,
        json={
            "rawText": "",
            "channel": "Slack",
            "imageBase64": base64.b64encode(unsafe_svg).decode("ascii"),
            "imageMimeType": "image/svg+xml",
        },
    )
    assert unsafe_res.status_code == 400
    assert "unsafe" in unsafe_res.json()["detail"].lower()

    # Blank white image with zero readable text -> never fabricates requirements
    blank_img = _render_text_image([], fmt="PNG")
    blank_res = client.post(
        "/internal/analyze",
        headers=AUTH_HEADERS,
        json={
            "rawText": "",
            "channel": "WhatsApp",
            "imageBase64": f"data:image/png;base64,{base64.b64encode(blank_img).decode('ascii')}",
            "imageMimeType": "image/png",
        },
    )
    assert blank_res.status_code == 400
    assert "No readable text" in blank_res.json()["detail"]
