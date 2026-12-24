import { z } from 'zod';

/**
 * Supported client communication channels.
 */
export const CHANNELS = ['WhatsApp', 'Email', 'Slack', 'Teams', 'Notes'];

export const ChannelSchema = z.enum(CHANNELS).catch('WhatsApp');

/**
 * Zero-Assumption requirement statuses.
 * - CONFIRMED: Explicitly stated and backed by a verbatim quotation.
 * - UNCLEAR: Mentioned vaguely, ambiguously, or without actionable detail.
 * - MISSING: Not mentioned in the original client request.
 */
export const REQUIREMENT_STATUSES = ['CONFIRMED', 'UNCLEAR', 'MISSING'];

export const RequirementStatusSchema = z.enum(REQUIREMENT_STATUSES);

/**
 * Priority / Risk levels used for missing info, questions, and vague terms.
 */
export const PRIORITIES = ['HIGH', 'MEDIUM', 'LOW'];

export const PrioritySchema = z.enum(PRIORITIES);

/**
 * Ten canonical project requirement dimensions evaluated by ORBIT.
 * Weights sum to 100 for deterministic readiness scoring.
 */
export const CORE_DIMENSIONS = [
  {
    key: 'channel',
    label: 'Channel',
    shortLabel: 'Channel',
    description: 'Originating communication medium and stakeholder context.',
    weight: 5,
  },
  {
    key: 'pagesScreens',
    label: 'Pages / Screens',
    shortLabel: 'Pages',
    description: 'Specific pages, views, routes, or screens to be built.',
    weight: 12,
  },
  {
    key: 'requiredFeatures',
    label: 'Required Features',
    shortLabel: 'Features',
    description: 'Functional capabilities, integrations, user flows, and admin tools.',
    weight: 18,
  },
  {
    key: 'designExpectations',
    label: 'Design Expectations',
    shortLabel: 'Design',
    description: 'Visual style, brand guidelines, Figma/UI references, or responsiveness.',
    weight: 10,
  },
  {
    key: 'contentProvider',
    label: 'Content Provider',
    shortLabel: 'Content',
    description: 'Who supplies copy, photography, product data, and media assets.',
    weight: 10,
  },
  {
    key: 'budgetRange',
    label: 'Budget Range',
    shortLabel: 'Budget',
    description: 'Approved budget, currency, or commercial constraints.',
    weight: 13,
  },
  {
    key: 'deadlineTimeline',
    label: 'Deadline and Timeline',
    shortLabel: 'Timeline',
    description: 'Target launch date, milestones, or delivery timeframe.',
    weight: 12,
  },
  {
    key: 'hostingDomain',
    label: 'Hosting and Domain',
    shortLabel: 'Hosting',
    description: 'Deployment platform, domain ownership, and infrastructure setup.',
    weight: 7,
  },
  {
    key: 'revisions',
    label: 'Number of Revisions',
    shortLabel: 'Revisions',
    description: 'Included feedback rounds and scope-change boundaries.',
    weight: 6,
  },
  {
    key: 'acceptanceCriteria',
    label: 'Acceptance Criteria',
    shortLabel: 'Acceptance',
    description: 'QA targets, browser/device support, performance benchmarks, and sign-off.',
    weight: 7,
  },
];

export const DIMENSION_KEYS = [
  'channel',
  'pagesScreens',
  'requiredFeatures',
  'designExpectations',
  'contentProvider',
  'budgetRange',
  'deadlineTimeline',
  'hostingDomain',
  'revisions',
  'acceptanceCriteria',
];

export const DimensionKeySchema = z.enum(DIMENSION_KEYS);

/**
 * Verbatim source quotation evidence schema.
 */
export const EvidenceSchema = z.object({
  quote: z.string().trim(),
  verified: z.boolean().default(false),
  startIndex: z.number().int().nonnegative().optional(),
  endIndex: z.number().int().nonnegative().optional(),
  note: z.string().optional(),
});

/**
 * Individual requirement dimension assessment.
 */
export const RequirementDimensionSchema = z.object({
  key: DimensionKeySchema,
  label: z.string().min(1),
  status: RequirementStatusSchema,
  summary: z.string().default(''),
  evidence: z.string().default(''),
  evidenceVerified: z.boolean().default(false),
  evidenceList: z.array(EvidenceSchema).default([]),
  confidence: z.number().min(0).max(1).default(0),
  downgradedFrom: RequirementStatusSchema.optional(),
  downgradeReason: z.string().optional(),
  clarificationNeeded: z.string().optional(),
});

/**
 * Vague terminology audit item.
 */
export const VagueTermSchema = z.object({
  term: z.string().min(1),
  matchedText: z.string().min(1).optional(),
  riskLevel: PrioritySchema.default('MEDIUM'),
  explanation: z.string().min(1),
  suggestedClarification: z.string().min(1),
  occurrences: z.number().int().nonnegative().default(1),
  dimensionKey: DimensionKeySchema.optional(),
});

/**
 * Prioritized client clarification question.
 */
export const QuestionSchema = z.object({
  id: z.string().min(1),
  dimensionKey: DimensionKeySchema.optional(),
  dimensionLabel: z.string().optional(),
  priority: PrioritySchema.default('MEDIUM'),
  question: z.string().min(1),
  reason: z.string().default(''),
  resolved: z.boolean().default(false),
  answer: z.string().default(''),
});

/**
 * Actionable project deliverable item.
 */
export const DeliverableSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string().default(''),
  status: z.enum(['CONFIRMED', 'PROPOSED', 'BLOCKED']).default('PROPOSED'),
  dimensionKey: DimensionKeySchema.optional(),
  included: z.boolean().default(true),
});

/**
 * Structured editable project brief.
 */
export const BriefSchema = z.object({
  title: z.string().min(1),
  overview: z.string().default(''),
  targetAudience: z.string().default('Not specified'),
  confirmedScope: z.array(z.string()).default([]),
  openAssumptions: z.array(z.string()).default([]),
  missingDecisions: z.array(z.string()).default([]),
  timelineSummary: z.string().default('Not specified'),
  budgetSummary: z.string().default('Not specified'),
  acceptanceSummary: z.string().default('Not specified'),
  notes: z.string().default(''),
});

/**
 * Evidence verification log entry for auditability.
 */
export const VerificationLogEntrySchema = z.object({
  dimensionKey: DimensionKeySchema,
  dimensionLabel: z.string().min(1),
  originalStatus: RequirementStatusSchema,
  finalStatus: RequirementStatusSchema,
  quote: z.string().default(''),
  verified: z.boolean(),
  action: z.enum(['VERIFIED', 'DOWNGRADED', 'UNCHANGED_MISSING']),
  reason: z.string().default(''),
});

/**
 * Pipeline execution trace step.
 */
export const PipelineTraceStepSchema = z.object({
  step: z.string().min(1),
  status: z.enum(['completed', 'adjusted', 'skipped', 'failed']).default('completed'),
  detail: z.string().default(''),
});

/**
 * Score breakdown across the 10 dimensions and status counts.
 */
export const ReadinessBreakdownSchema = z.object({
  score: z.number().min(0).max(100),
  label: z.enum(['Ready to Quote', 'Needs Clarification', 'High Risk / Incomplete']),
  confirmedCount: z.number().int().min(0).max(10),
  unclearCount: z.number().int().min(0).max(10),
  missingCount: z.number().int().min(0).max(10),
  totalDimensions: z.number().int().default(10),
  vagueTermPenalty: z.number().min(0).default(0),
});

/**
 * Complete ORBIT analysis result stored in DB and consumed by WorkspaceView & InsightsView.
 */
export const AnalysisResultSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  channel: ChannelSchema,
  projectHint: z.string().default(''),
  rawText: z.string(),
  normalizedText: z.string().default(''),
  engine: z.enum(['gemini', 'rule-based']).default('rule-based'),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  readinessScore: z.number().min(0).max(100),
  readinessBreakdown: ReadinessBreakdownSchema,
  dimensions: z.array(RequirementDimensionSchema).length(10),
  vagueTerms: z.array(VagueTermSchema).default([]),
  questions: z.array(QuestionSchema).default([]),
  deliverables: z.array(DeliverableSchema).default([]),
  brief: BriefSchema,
  verificationLog: z.array(VerificationLogEntrySchema).default([]),
  pipelineTrace: z.array(PipelineTraceStepSchema).default([]),
});

/**
 * Flexible schema for validating raw JSON returned by Gemini before
 * deterministic evidence verification and readiness scoring are applied.
 */
export const GeminiRawDimensionSchema = z.object({
  key: DimensionKeySchema,
  status: RequirementStatusSchema.catch('MISSING'),
  summary: z.string().optional().default(''),
  evidence: z.string().optional().default(''),
  clarificationNeeded: z.string().optional().default(''),
});

export const GeminiRawOutputSchema = z.object({
  title: z.string().min(1).optional(),
  overview: z.string().optional().default(''),
  targetAudience: z.string().optional().default('Not specified'),
  dimensions: z.array(GeminiRawDimensionSchema).min(1),
  questions: z
    .array(
      z.object({
        dimensionKey: DimensionKeySchema.optional(),
        priority: PrioritySchema.catch('MEDIUM'),
        question: z.string().min(1),
        reason: z.string().optional().default(''),
      })
    )
    .optional()
    .default([]),
  deliverables: z
    .array(
      z.object({
        title: z.string().min(1),
        description: z.string().optional().default(''),
        status: z.enum(['CONFIRMED', 'PROPOSED', 'BLOCKED']).catch('PROPOSED'),
        dimensionKey: DimensionKeySchema.optional(),
      })
    )
    .optional()
    .default([]),
  extractedText: z.string().optional(),
});

/**
 * Request payload contract for POST /api/analyze.
 */
export const AnalysisRequestSchema = z
  .object({
    rawText: z
      .string()
      .max(15000, 'Request text exceeds the 15,000 character limit.')
      .optional()
      .default(''),
    channel: ChannelSchema.optional().default('WhatsApp'),
    projectHint: z
      .string()
      .max(160, 'Project hint must be 160 characters or fewer.')
      .optional()
      .default(''),
    imageBase64: z.string().optional(),
    imageMimeType: z
      .enum(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
      .optional(),
  })
  .superRefine((data, ctx) => {
    const trimmed = (data.rawText || '').trim();
    const hasImage = Boolean(data.imageBase64 && data.imageBase64.trim().length > 0);
    if (!hasImage && trimmed.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['rawText'],
        message: 'Paste a client request message or upload a screenshot to begin.',
      });
    } else if (!hasImage && trimmed.length < 5) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['rawText'],
        message: 'Please enter at least 5 characters so ORBIT can analyze the request.',
      });
    }
  });

/**
 * Partial update contract for PATCH /api/briefs/:id.
 */
export const BriefPatchSchema = z
  .object({
    title: z.string().min(1).max(200).optional(),
    projectHint: z.string().max(160).optional(),
    brief: BriefSchema.partial().optional(),
    dimensions: z.array(RequirementDimensionSchema).length(10).optional(),
    questions: z.array(QuestionSchema).optional(),
    deliverables: z.array(DeliverableSchema).optional(),
    readinessScore: z.number().min(0).max(100).optional(),
    readinessBreakdown: ReadinessBreakdownSchema.optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'At least one updatable brief field must be provided.',
  });
