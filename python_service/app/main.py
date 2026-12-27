from __future__ import annotations

import logging

from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.responses import JSONResponse

from .analyzer import resolve_question_analysis, run_rule_based_analysis
from .config import get_settings
from .gemini import run_gemini_analysis
from .ingestion import (
    extract_sources,
    run_document_ingestion,
    synthesize_brief_from_extracted,
)
from .schemas import (
    AiUsageMeta,
    AnalyzeRequest,
    Brief,
    ExtractSourcesResponse,
    IngestRequest,
    IngestResponse,
    PipelineStep,
    ResolveQuestionRequest,
    ResolveQuestionResponse,
    SynthesizeBriefRequest,
)
from .security import verify_internal_api_key

logging.basicConfig(level=logging.INFO, format="%(asctime)s [ORBIT-PY] %(levelname)s %(message)s")
logger = logging.getLogger("orbit.python")

app = FastAPI(
    title="ORBIT Python Analysis Engine",
    version="1.0.0",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)


@app.exception_handler(Exception)
async def safe_exception_handler(_request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled error inside Python analysis service: %s", type(exc).__name__)
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"error": "Internal analysis engine error."},
    )


@app.get("/health")
async def health() -> dict:
    settings = get_settings()
    return {
        "ok": True,
        "service": "orbit-python-engine",
        "geminiConfigured": settings.gemini_configured,
        "geminiModel": settings.gemini_model,
        "mode": "gemini" if settings.gemini_configured else "rule-based",
    }


@app.post(
    "/internal/analyze",
    response_model=Brief,
    dependencies=[Depends(verify_internal_api_key)],
)
async def analyze(payload: AnalyzeRequest) -> Brief:
    settings = get_settings()
    raw_text = (payload.rawText or "").strip()

    if settings.gemini_configured:
        try:
            return await run_gemini_analysis(
                settings=settings,
                raw_text=raw_text,
                channel=payload.channel,
                project_hint=payload.projectHint,
                image_base64=payload.imageBase64,
                image_mime_type=payload.imageMimeType,
            )
        except ValueError as val_err:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(val_err))
        except Exception as exc:
            logger.warning("Gemini analysis failed (%s); checking rule-based fallback.", type(exc).__name__)
            if len(raw_text) < 5:
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail="Screenshot OCR requires a working Gemini API key. Paste the message text directly to analyze.",
                )
            brief = run_rule_based_analysis(
                raw_text=raw_text,
                channel=payload.channel,
                project_hint=payload.projectHint,
            )
            return brief.model_copy(
                update={
                    "pipelineTrace": [
                        PipelineStep(
                            step="00 Gemini Fallback",
                            status="adjusted",
                            detail="Live Gemini analysis unavailable; safely fell back to deterministic Rule Engine.",
                        ),
                        *brief.pipelineTrace,
                    ],
                    "aiMeta": AiUsageMeta(
                        provider="gemini",
                        model=settings.gemini_model,
                        requestStatus="fallback",
                        errorMessage=f"{type(exc).__name__}: {str(exc)[:220]}",
                        tokenUsage=None,
                    ),
                }
            )

    if payload.imageBase64 and len(raw_text) < 5:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Screenshot OCR requires GEMINI_API_KEY on the server. Paste the message text to analyze with the Rule Engine.",
        )

    brief = run_rule_based_analysis(
        raw_text=raw_text,
        channel=payload.channel,
        project_hint=payload.projectHint,
    )
    return brief.model_copy(
        update={
            "aiMeta": AiUsageMeta(
                provider="rule-based",
                model="deterministic-rules-v1",
                requestStatus="success",
                tokenUsage=None,
            )
        }
    )


@app.post(
    "/internal/resolve-question",
    response_model=ResolveQuestionResponse,
    dependencies=[Depends(verify_internal_api_key)],
)
async def resolve_question(payload: ResolveQuestionRequest) -> ResolveQuestionResponse:
    return resolve_question_analysis(
        brief=payload.brief,
        question_id=payload.questionId,
        answer=payload.answer,
        requested_status=payload.status,
    )


@app.post(
    "/internal/extract-sources",
    response_model=ExtractSourcesResponse,
    dependencies=[Depends(verify_internal_api_key)],
)
async def extract_sources_endpoint(payload: IngestRequest) -> ExtractSourcesResponse:
    settings = get_settings()
    try:
        return await extract_sources(
            settings=settings,
            raw_text=payload.rawText,
            channel=payload.channel,
            project_hint=payload.projectHint,
            files=payload.files,
        )
    except ValueError as val_err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(val_err))


@app.post(
    "/internal/synthesize-brief",
    response_model=Brief,
    dependencies=[Depends(verify_internal_api_key)],
)
async def synthesize_brief_endpoint(payload: SynthesizeBriefRequest) -> Brief:
    settings = get_settings()
    try:
        return await synthesize_brief_from_extracted(
            settings=settings,
            combined_text=payload.combinedText,
            channel=payload.channel,
            project_hint=payload.projectHint,
            files=payload.files,
            evidence_items=payload.evidenceItems,
            contradictions=payload.contradictions,
        )
    except ValueError as val_err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(val_err))


@app.post(
    "/internal/ingest",
    response_model=IngestResponse,
    dependencies=[Depends(verify_internal_api_key)],
)
async def ingest_documents(payload: IngestRequest) -> IngestResponse:
    settings = get_settings()
    try:
        return await run_document_ingestion(
            settings=settings,
            raw_text=payload.rawText,
            channel=payload.channel,
            project_hint=payload.projectHint,
            files=payload.files,
        )
    except ValueError as val_err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(val_err))
