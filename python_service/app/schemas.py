from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

ALLOWED_CHANNELS = {"WhatsApp", "Email", "Slack", "Teams", "Notes"}
ALLOWED_IMAGE_TYPES = {"image/png", "image/jpeg", "image/webp", "image/gif"}


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="ignore", populate_by_name=True)


class AnalyzeRequest(StrictModel):
    rawText: str = Field(default="", max_length=15000)
    channel: str = Field(default="WhatsApp", max_length=40)
    projectHint: str = Field(default="", max_length=160)
    imageBase64: Optional[str] = Field(default=None)
    imageMimeType: Optional[str] = Field(default=None, max_length=60)

    @field_validator("channel")
    @classmethod
    def validate_channel(cls, v: str) -> str:
        cleaned = v.strip() or "WhatsApp"
        if cleaned not in ALLOWED_CHANNELS:
            return "Notes"
        return cleaned

    @field_validator("imageMimeType")
    @classmethod
    def validate_mime(cls, v: Optional[str]) -> Optional[str]:
        if v is None or v == "":
            return None
        cleaned = v.strip().lower()
        if cleaned not in ALLOWED_IMAGE_TYPES:
            raise ValueError("Unsupported image format. Upload PNG, JPG, WebP, or GIF.")
        return cleaned

    @model_validator(mode="after")
    def validate_content_present(self) -> "AnalyzeRequest":
        text = (self.rawText or "").strip()
        if not self.imageBase64 and len(text) < 5:
            raise ValueError("Please enter at least 5 characters so ORBIT can analyze the request.")
        if self.imageBase64 and not self.imageMimeType:
            # Allow data URLs to infer MIME type safely
            if self.imageBase64.startswith("data:") and ";base64," in self.imageBase64:
                inferred = self.imageBase64[5 : self.imageBase64.index(";base64,")].lower()
                if inferred not in ALLOWED_IMAGE_TYPES:
                    raise ValueError("Unsupported image format. Upload PNG, JPG, WebP, or GIF.")
                self.imageMimeType = inferred
            else:
                raise ValueError("imageMimeType is required when imageBase64 is provided.")
        return self


class VagueTerm(StrictModel):
    phrase: str
    reason: str
    suggestion: str


class Dimension(StrictModel):
    id: str
    name: str
    status: Literal["confirmed", "unclear", "missing"]
    confidence: int = Field(ge=0, le=100)
    extractedValue: str
    quote: str = ""
    reasoning: str = ""


class BriefSection(StrictModel):
    id: str
    title: str
    content: str = ""


class Deliverable(StrictModel):
    id: str
    title: str
    category: str = "General"
    owner: str = "PM + Client"
    done: bool = False
    sourceQuote: str = ""


class Question(StrictModel):
    id: str
    priority: Literal["high", "medium", "low"]
    dimension: str = ""
    text: str
    whyItMatters: str = ""
    answer: str = ""
    status: Literal["open", "resolved", "deferred"] = "open"
    resolvedAt: Optional[str] = None


class PipelineStep(StrictModel):
    step: str
    status: str = "ok"
    detail: str = ""


class AiUsageMeta(StrictModel):
    provider: Literal["gemini", "rule-based"] = "rule-based"
    model: str = ""
    requestStatus: Literal["success", "failed", "fallback"] = "success"
    errorMessage: Optional[str] = None
    tokenUsage: Optional[int] = Field(default=None, ge=0)


class Brief(StrictModel):
    id: str
    title: str
    channel: str
    engineMode: Literal["rule-based", "gemini"] = "rule-based"
    clarityScore: int = Field(ge=0, le=100)
    createdAt: str
    updatedAt: str
    rawText: str
    summary: str
    vagueTerms: list[VagueTerm] = Field(default_factory=list)
    dimensions: list[Dimension]
    briefSections: list[BriefSection] = Field(default_factory=list)
    deliverables: list[Deliverable] = Field(default_factory=list)
    questions: list[Question] = Field(default_factory=list)
    pipelineTrace: list[PipelineStep] = Field(default_factory=list)
    aiMeta: Optional[AiUsageMeta] = None


class ResolveQuestionRequest(StrictModel):
    brief: Brief
    questionId: str = Field(min_length=1, max_length=120)
    answer: str = Field(default="", max_length=2000)
    status: Optional[Literal["resolved", "open", "deferred"]] = None


class ResolveQuestionResponse(StrictModel):
    updatedBrief: Brief
    scoreDelta: int
    matchedDimension: Optional[str] = None
