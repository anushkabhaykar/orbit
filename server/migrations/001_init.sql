-- ORBIT PostgreSQL Initial Schema (001_init.sql)
-- Requires PostgreSQL 13+ (uses built-in gen_random_uuid()).

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 120),
  email TEXT NOT NULL UNIQUE CHECK (email = lower(email) AND char_length(email) BETWEEN 3 AND 254),
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  user_agent TEXT,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS briefs (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  channel TEXT NOT NULL CHECK (char_length(channel) BETWEEN 1 AND 40),
  engine_mode TEXT NOT NULL DEFAULT 'rule-based' CHECK (engine_mode IN ('rule-based', 'gemini')),
  clarity_score INTEGER NOT NULL DEFAULT 0 CHECK (clarity_score BETWEEN 0 AND 100),
  raw_text TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_briefs_user_updated ON briefs(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS brief_dimensions (
  brief_id TEXT NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('confirmed', 'unclear', 'missing')),
  confidence INTEGER NOT NULL DEFAULT 0 CHECK (confidence BETWEEN 0 AND 100),
  extracted_value TEXT NOT NULL DEFAULT '',
  quote TEXT NOT NULL DEFAULT '',
  reasoning TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (brief_id, id)
);

CREATE INDEX IF NOT EXISTS idx_brief_dimensions_brief ON brief_dimensions(brief_id, sort_order);

CREATE TABLE IF NOT EXISTS brief_sections (
  brief_id TEXT NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (brief_id, id)
);

CREATE INDEX IF NOT EXISTS idx_brief_sections_brief ON brief_sections(brief_id, sort_order);

CREATE TABLE IF NOT EXISTS brief_deliverables (
  brief_id TEXT NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General',
  owner TEXT NOT NULL DEFAULT 'PM + Client',
  done BOOLEAN NOT NULL DEFAULT FALSE,
  source_quote TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (brief_id, id)
);

CREATE INDEX IF NOT EXISTS idx_brief_deliverables_brief ON brief_deliverables(brief_id, sort_order);

CREATE TABLE IF NOT EXISTS brief_questions (
  brief_id TEXT NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  priority TEXT NOT NULL CHECK (priority IN ('high', 'medium', 'low')),
  dimension TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL,
  why_it_matters TEXT NOT NULL DEFAULT '',
  answer TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'deferred')),
  resolved_at TIMESTAMPTZ,
  PRIMARY KEY (brief_id, id)
);

CREATE INDEX IF NOT EXISTS idx_brief_questions_brief ON brief_questions(brief_id, sort_order);

CREATE TABLE IF NOT EXISTS brief_vague_terms (
  row_id BIGSERIAL PRIMARY KEY,
  brief_id TEXT NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  phrase TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  suggestion TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_brief_vague_terms_brief ON brief_vague_terms(brief_id, sort_order);

CREATE TABLE IF NOT EXISTS brief_pipeline_trace (
  row_id BIGSERIAL PRIMARY KEY,
  brief_id TEXT NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  step TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ok',
  detail TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_brief_pipeline_trace_brief ON brief_pipeline_trace(brief_id, sort_order);
