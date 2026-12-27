import { z } from 'zod';

export const ALLOWED_CHANNELS = ['WhatsApp', 'Email', 'Slack', 'Teams', 'Notes'];
export const ALLOWED_IMAGE_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
];

export const RegisterSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters.')
    .max(120, 'Name cannot exceed 120 characters.'),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Please enter a valid email address.')
    .max(254, 'Email address is too long.'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters long.')
    .max(128, 'Password cannot exceed 128 characters.'),
});

export const LoginSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Please enter a valid email address.')
    .max(254),
  password: z.string().min(1, 'Password is required.').max(128),
});

export const BriefIdSchema = z
  .string()
  .trim()
  .min(4)
  .max(100)
  .regex(/^[a-zA-Z0-9_-]+$/, 'Invalid brief identifier.');

export const QuestionIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[a-zA-Z0-9_-]+$/, 'Invalid question identifier.');

export const AnalyzeRequestSchema = z
  .object({
    rawText: z.string().max(15000).optional().default(''),
    channel: z.enum(ALLOWED_CHANNELS).optional().default('WhatsApp'),
    projectHint: z.string().trim().max(160).optional().default(''),
    imageBase64: z.string().max(7_500_000).optional(),
    imageMimeType: z.enum(ALLOWED_IMAGE_TYPES).optional(),
    imageFilename: z.string().trim().max(260).optional(),
  })
  .superRefine((data, ctx) => {
    const trimmed = data.rawText.trim();
    if (!data.imageBase64 && trimmed.length < 5) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['rawText'],
        message: 'Please enter at least 5 characters so ORBIT can analyze the request.',
      });
    }
    if (data.imageBase64 && !data.imageMimeType && !data.imageBase64.startsWith('data:image/')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['imageMimeType'],
        message: 'Unsupported or missing image MIME type.',
      });
    }
  });

export const DimensionSchema = z.object({
  id: z.string().min(1).max(120),
  name: z.string().min(1).max(120),
  status: z.enum(['confirmed', 'unclear', 'missing']),
  confidence: z.number().int().min(0).max(100),
  extractedValue: z.string().max(2000),
  quote: z.string().max(500).optional().default(''),
  reasoning: z.string().max(1000).optional().default(''),
});

export const BriefSectionSchema = z.object({
  id: z.string().min(1).max(120),
  title: z.string().min(1).max(200),
  content: z.string().max(12000).optional().default(''),
});

export const DeliverableSchema = z.object({
  id: z.string().min(1).max(120),
  title: z.string().min(1).max(400),
  category: z.string().min(1).max(60).optional().default('General'),
  owner: z.string().min(1).max(80).optional().default('PM + Client'),
  done: z.boolean().optional().default(false),
  sourceQuote: z.string().max(500).optional().default(''),
});

export const QuestionSchema = z.object({
  id: z.string().min(1).max(120),
  priority: z.enum(['high', 'medium', 'low']),
  dimension: z.string().max(120).optional().default(''),
  text: z.string().min(1).max(1000),
  whyItMatters: z.string().max(1000).optional().default(''),
  answer: z.string().max(2000).optional().default(''),
  status: z.enum(['open', 'resolved', 'deferred', 'needs_review']).optional().default('open'),
  resolvedAt: z.string().max(64).nullable().optional(),
});

export const BriefPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    summary: z.string().max(5000).optional(),
    briefSections: z.array(BriefSectionSchema).max(50).optional(),
    deliverables: z.array(DeliverableSchema).max(150).optional(),
    questions: z.array(QuestionSchema).max(100).optional(),
    dimensions: z.array(DimensionSchema).length(10).optional(),
    clarityScore: z.number().min(0).max(100).optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'At least one updatable brief field must be provided.',
  });

export const ResolveQuestionSchema = z.object({
  answer: z.string().max(2000).optional().default(''),
  status: z.enum(['resolved', 'open', 'deferred', 'needs_review']).optional(),
});

export const UserIdSchema = z
  .string()
  .trim()
  .uuid('Invalid user identifier.');

export const AdminUserPatchSchema = z
  .object({
    role: z.enum(['user', 'admin']).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((obj) => obj.role !== undefined || obj.isActive !== undefined, {
    message: 'Provide role or isActive to update the user.',
  });

export const AdminSettingsPatchSchema = z
  .object({
    maintenanceMode: z.boolean().optional(),
    allowRegistration: z.boolean().optional(),
    maintenanceMessage: z.string().trim().max(300).optional(),
    maxBriefsPerUser: z.number().int().min(5).max(500).optional(),
    sessionTtlDays: z.number().int().min(1).max(30).optional(),
    adminName: z.string().trim().min(2).max(120).optional(),
    currentPassword: z.string().min(1).max(128).optional(),
    newPassword: z.string().min(8).max(128).optional(),
  })
  .superRefine((obj, ctx) => {
    if ((obj.newPassword && !obj.currentPassword) || (!obj.newPassword && obj.currentPassword)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['newPassword'],
        message: 'Both currentPassword and newPassword are required to update your password.',
      });
    }
    if (Object.keys(obj).length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Provide at least one setting or profile field to update.',
      });
    }
  });

export const ImportBriefItemSchema = z.object({
  id: z.string().trim().min(1).max(120).optional(),
  title: z.string().trim().min(1).max(200),
  channel: z.string().trim().min(1).max(40).optional().default('WhatsApp'),
  engineMode: z.enum(['rule-based', 'gemini']).optional().default('rule-based'),
  clarityScore: z.number().min(0).max(100).optional().default(0),
  createdAt: z.string().max(64).optional(),
  updatedAt: z.string().max(64).optional(),
  rawText: z.string().max(15000).optional().default(''),
  summary: z.string().max(5000).optional().default(''),
  vagueTerms: z
    .array(
      z.object({
        phrase: z.string().max(200),
        reason: z.string().max(1000).optional().default(''),
        suggestion: z.string().max(1000).optional().default(''),
      })
    )
    .max(100)
    .optional()
    .default([]),
  dimensions: z.array(DimensionSchema).max(15).optional().default([]),
  briefSections: z.array(BriefSectionSchema).max(50).optional().default([]),
  deliverables: z.array(DeliverableSchema).max(150).optional().default([]),
  questions: z.array(QuestionSchema).max(100).optional().default([]),
  pipelineTrace: z
    .array(
      z.object({
        step: z.string().max(200),
        status: z.string().max(40).optional().default('ok'),
        detail: z.string().max(1000).optional().default(''),
      })
    )
    .max(30)
    .optional()
    .default([]),
});

export const ImportBriefsRequestSchema = z.object({
  briefs: z
    .array(ImportBriefItemSchema)
    .min(1, 'Select at least one local brief to import.')
    .max(30, 'Cannot import more than 30 briefs at once.'),
});

export const BriefApprovalSchema = z.object({
  approverName: z
    .string()
    .trim()
    .min(2, 'Approver name must be at least 2 characters.')
    .max(120),
  approverRole: z.string().trim().min(1).max(80).optional().default('Project Manager'),
  clientName: z.string().trim().max(120).optional().default(''),
  approvalNotes: z.string().trim().max(2000).optional().default(''),
  exclusions: z.string().trim().max(3000).optional().default(''),
  assumptions: z.string().trim().max(3000).optional().default(''),
});

export const BriefRejectSchema = z.object({
  reviewerName: z
    .string()
    .trim()
    .min(2, 'Reviewer name must be at least 2 characters.')
    .max(120),
  rejectionReason: z
    .string()
    .trim()
    .min(3, 'Provide a clear reason for requesting revision.')
    .max(2000),
});

export const IngestFileItemSchema = z.object({
  filename: z.string().trim().min(1, 'Filename is required.').max(260),
  mimeType: z.string().trim().max(120).optional().default(''),
  size: z.number().int().min(0).max(12_000_000).optional().default(0),
  contentBase64: z.string().min(1, 'File content cannot be empty.').max(16_500_000),
});

export const IngestDocumentsRequestSchema = z
  .object({
    rawText: z.string().max(15000).optional().default(''),
    channel: z.enum(ALLOWED_CHANNELS).optional().default('Email'),
    projectHint: z.string().trim().max(160).optional().default(''),
    briefId: BriefIdSchema.optional(),
    files: z.array(IngestFileItemSchema).max(10, 'Upload at most 10 files per batch.').optional().default([]),
  })
  .superRefine((obj, ctx) => {
    const hasText = obj.rawText.trim().length >= 5;
    if (!hasText && (!obj.files || obj.files.length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['files'],
        message: 'Upload at least one file or enter 5+ characters of client text.',
      });
    }
  });

export const ContradictionResolveSchema = z
  .object({
    resolutionStatus: z.enum([
      'unresolved',
      'accepted_first',
      'accepted_second',
      'custom_clarification',
    ]),
    customClarification: z.string().trim().max(1500).optional().default(''),
    resolutionNote: z.string().trim().max(1000).optional().default(''),
  })
  .superRefine((obj, ctx) => {
    if (
      obj.resolutionStatus === 'custom_clarification' &&
      obj.customClarification.trim().length < 2
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['customClarification'],
        message: 'Enter a custom clarification value when choosing custom clarification.',
      });
    }
  });

export const ClientReplyLinkCreateSchema = z.object({
  selectedQuestionIds: z
    .array(QuestionIdSchema)
    .min(1, 'Select at least one clarification question to share.')
    .max(50),
  clientLabel: z.string().trim().max(120).optional().default(''),
  expiresInDays: z.number().int().min(1).max(30).optional().default(7),
  trackOpens: z.boolean().optional().default(true),
  regenerate: z.boolean().optional().default(false),
});

export const ClientReplyAnswerSchema = z.object({
  questionId: QuestionIdSchema,
  answer: z
    .string()
    .trim()
    .min(2, 'Please provide a clear clarification reply (at least 2 characters).')
    .max(2000),
  idempotencyKey: z.string().trim().max(120).optional(),
});
