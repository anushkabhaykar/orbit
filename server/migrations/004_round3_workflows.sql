-- ORBIT Round 3 Workflows & Async Checkpointed Jobs Migration (004_round3_workflows.sql)

-- 1. Support manual review state ('needs_review') for ambiguous client replies
ALTER TABLE brief_questions DROP CONSTRAINT IF EXISTS brief_questions_status_check;
ALTER TABLE brief_questions
  ADD CONSTRAINT brief_questions_status_check
  CHECK (status IN ('open', 'resolved', 'deferred', 'needs_review'));

-- 2. Statement of Work lifecycle state on briefs and brief_approvals
ALTER TABLE briefs
  ADD COLUMN IF NOT EXISTS sow_status TEXT NOT NULL DEFAULT 'draft';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'briefs_sow_status_check') THEN
    ALTER TABLE briefs
      ADD CONSTRAINT briefs_sow_status_check
      CHECK (sow_status IN ('draft', 'awaiting_approval', 'approved', 'rejected', 'superseded'));
  END IF;
END $$;

ALTER TABLE brief_approvals
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'approved',
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS superseded_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'brief_approvals_status_check') THEN
    ALTER TABLE brief_approvals
      ADD CONSTRAINT brief_approvals_status_check
      CHECK (status IN ('draft', 'awaiting_approval', 'approved', 'rejected', 'superseded'));
  END IF;
END $$;

-- 3. Capture extraction method & OCR confidence on traced evidence items
ALTER TABLE brief_source_evidence
  ADD COLUMN IF NOT EXISTS extraction_method TEXT NOT NULL DEFAULT 'native_text',
  ADD COLUMN IF NOT EXISTS ocr_confidence INTEGER CHECK (ocr_confidence IS NULL OR (ocr_confidence BETWEEN 0 AND 100));

-- 4. Client submission idempotency key support
ALTER TABLE client_question_answers
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_client_answers_idempotency
  ON client_question_answers(token_id, question_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 5. Persistent workspace access sessions (unguessable scoped cookie tokens for no-login workspaces)
CREATE TABLE IF NOT EXISTS workspace_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_workspace_tokens_user ON workspace_tokens(user_id);

-- 6. Checkpointed asynchronous document/OCR/analysis jobs
CREATE TABLE IF NOT EXISTS analysis_jobs (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  brief_id TEXT REFERENCES briefs(id) ON DELETE SET NULL,
  input_digest CHAR(64) NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'completed', 'failed', 'partial')),
  current_stage TEXT NOT NULL DEFAULT 'validate_inputs',
  progress_percent INTEGER NOT NULL DEFAULT 0 CHECK (progress_percent BETWEEN 0 AND 100),
  stages_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  checkpoints_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  input_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  result_json JSONB,
  error_message TEXT NOT NULL DEFAULT '',
  files_total INTEGER NOT NULL DEFAULT 0,
  files_processed INTEGER NOT NULL DEFAULT 0,
  pages_total INTEGER NOT NULL DEFAULT 0,
  pages_processed INTEGER NOT NULL DEFAULT 0,
  screenshots_processed INTEGER NOT NULL DEFAULT 0,
  current_document TEXT NOT NULL DEFAULT '',
  current_page INTEGER,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_analysis_jobs_user_time ON analysis_jobs(user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_analysis_jobs_digest ON analysis_jobs(user_id, input_digest);
