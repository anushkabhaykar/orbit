-- ORBIT Production Features Migration (003_production_features.sql)
-- Adds immutable brief version history, brief audit logs, approvals/SOW metadata,
-- multi-modal source ingestion provenance, duplicate/contradiction tracking,
-- secure client clarification tokens/answers, and PM notifications.

CREATE TABLE IF NOT EXISTS brief_versions (
  id BIGSERIAL PRIMARY KEY,
  brief_id TEXT NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  snapshot_hash CHAR(64) NOT NULL,
  snapshot JSONB NOT NULL,
  clarity_score INTEGER NOT NULL DEFAULT 0 CHECK (clarity_score BETWEEN 0 AND 100),
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_name TEXT NOT NULL DEFAULT 'System',
  change_source TEXT NOT NULL DEFAULT 'workspace',
  change_reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (brief_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_brief_versions_brief_ver
  ON brief_versions(brief_id, version_number DESC);

-- Enforce immutability of historical snapshots at the database layer.
-- Direct UPDATE is always rejected; DELETE is rejected unless cascading from parent brief deletion.
CREATE OR REPLACE FUNCTION orbit_prevent_brief_version_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'brief_versions rows are immutable and cannot be updated';
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM briefs WHERE id = OLD.brief_id) THEN
      RAISE EXCEPTION 'brief_versions rows are immutable and cannot be deleted independently';
    END IF;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_brief_versions_immutable ON brief_versions;
CREATE TRIGGER trg_brief_versions_immutable
  BEFORE UPDATE OR DELETE ON brief_versions
  FOR EACH ROW
  EXECUTE FUNCTION orbit_prevent_brief_version_mutation();

CREATE TABLE IF NOT EXISTS brief_audit_logs (
  id BIGSERIAL PRIMARY KEY,
  brief_id TEXT NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  version_number INTEGER,
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_label TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL CHECK (char_length(trim(action)) BETWEEN 1 AND 120),
  source TEXT NOT NULL DEFAULT 'workspace',
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_brief_audit_logs_brief_time
  ON brief_audit_logs(brief_id, created_at DESC);

CREATE TABLE IF NOT EXISTS brief_approvals (
  id BIGSERIAL PRIMARY KEY,
  brief_id TEXT NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  approved_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  approver_name TEXT NOT NULL CHECK (char_length(trim(approver_name)) BETWEEN 1 AND 120),
  approver_role TEXT NOT NULL DEFAULT 'Project Manager',
  client_name TEXT NOT NULL DEFAULT '',
  approval_notes TEXT NOT NULL DEFAULT '',
  exclusions TEXT NOT NULL DEFAULT '',
  assumptions TEXT NOT NULL DEFAULT '',
  approved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_brief_approvals_brief_time
  ON brief_approvals(brief_id, approved_at DESC);

CREATE TABLE IF NOT EXISTS brief_source_files (
  id TEXT PRIMARY KEY,
  brief_id TEXT NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('pdf', 'docx', 'eml', 'image', 'text')),
  mime_type TEXT NOT NULL DEFAULT '',
  file_size INTEGER NOT NULL DEFAULT 0 CHECK (file_size >= 0),
  page_count INTEGER,
  extraction_status TEXT NOT NULL CHECK (extraction_status IN ('extracted', 'partial', 'ocr_required', 'failed')),
  extraction_error TEXT NOT NULL DEFAULT '',
  extracted_text TEXT NOT NULL DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_brief_source_files_brief
  ON brief_source_files(brief_id, created_at DESC);

CREATE TABLE IF NOT EXISTS brief_source_evidence (
  id TEXT PRIMARY KEY,
  brief_id TEXT NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  source_file_id TEXT REFERENCES brief_source_files(id) ON DELETE CASCADE,
  dimension_name TEXT NOT NULL DEFAULT '',
  requirement_text TEXT NOT NULL DEFAULT '',
  source_quote TEXT NOT NULL DEFAULT '',
  filename TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL DEFAULT 'text',
  page_number INTEGER,
  screenshot_id TEXT,
  line_reference TEXT,
  bounding_box JSONB,
  confidence INTEGER NOT NULL DEFAULT 0 CHECK (confidence BETWEEN 0 AND 100),
  duplicate_of_id TEXT,
  duplicate_group TEXT,
  similarity_type TEXT NOT NULL DEFAULT 'unique' CHECK (similarity_type IN ('unique', 'exact_duplicate', 'near_duplicate')),
  extracted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_brief_source_evidence_brief
  ON brief_source_evidence(brief_id, extracted_at ASC);

CREATE TABLE IF NOT EXISTS brief_contradictions (
  id TEXT PRIMARY KEY,
  brief_id TEXT NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  dimension_name TEXT NOT NULL,
  conflict_type TEXT NOT NULL DEFAULT 'general',
  statement_a TEXT NOT NULL,
  source_a JSONB NOT NULL DEFAULT '{}'::jsonb,
  statement_b TEXT NOT NULL,
  source_b JSONB NOT NULL DEFAULT '{}'::jsonb,
  explanation TEXT NOT NULL,
  resolution_status TEXT NOT NULL DEFAULT 'unresolved'
    CHECK (resolution_status IN ('unresolved', 'accepted_first', 'accepted_second', 'custom_clarification')),
  resolved_value TEXT NOT NULL DEFAULT '',
  resolution_note TEXT NOT NULL DEFAULT '',
  resolved_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_brief_contradictions_brief
  ON brief_contradictions(brief_id, created_at DESC);

CREATE TABLE IF NOT EXISTS client_reply_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brief_id TEXT NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  token_hint TEXT NOT NULL DEFAULT '',
  client_label TEXT NOT NULL DEFAULT '',
  selected_question_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  track_opens BOOLEAN NOT NULL DEFAULT TRUE,
  opened_count INTEGER NOT NULL DEFAULT 0,
  last_opened_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_client_reply_tokens_brief
  ON client_reply_tokens(brief_id, created_at DESC);

CREATE TABLE IF NOT EXISTS client_question_answers (
  id BIGSERIAL PRIMARY KEY,
  token_id UUID NOT NULL REFERENCES client_reply_tokens(id) ON DELETE CASCADE,
  brief_id TEXT NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL,
  answer_text TEXT NOT NULL,
  answer_source TEXT NOT NULL DEFAULT 'client_portal',
  analysis_status TEXT NOT NULL DEFAULT 'applied' CHECK (analysis_status IN ('applied', 'pending_ai')),
  analysis_error TEXT NOT NULL DEFAULT '',
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_client_question_answers_brief
  ON client_question_answers(brief_id, submitted_at DESC);

CREATE TABLE IF NOT EXISTS pm_notifications (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  brief_id TEXT REFERENCES briefs(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pm_notifications_user_unread
  ON pm_notifications(user_id, is_read, created_at DESC);
