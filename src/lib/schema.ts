export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS kv (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  platform_id TEXT NOT NULL,
  handle TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#4f8cff',
  access_token_enc TEXT NOT NULL DEFAULT '',
  refresh_token_enc TEXT NOT NULL DEFAULT '',
  expires_at TIMESTAMPTZ,
  scopes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'connected',
  detail TEXT,
  connected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, platform_id)
);
CREATE TABLE IF NOT EXISTS videos (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  cloudinary_public_id TEXT NOT NULL DEFAULT '',
  secure_url TEXT NOT NULL DEFAULT '',
  size_bytes BIGINT NOT NULL DEFAULT 0,
  mime TEXT NOT NULL DEFAULT 'video/mp4',
  duration_s DOUBLE PRECISION,
  status TEXT NOT NULL DEFAULT 'ready',
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY,
  video_id TEXT NOT NULL,
  account_id TEXT NOT NULL DEFAULT '',
  platform TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  caption TEXT NOT NULL DEFAULT '',
  hashtags TEXT NOT NULL DEFAULT '',
  scheduled_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled',
  attempts INTEGER NOT NULL DEFAULT 0,
  next_try_at TIMESTAMPTZ,
  external_id TEXT,
  external_url TEXT,
  last_error TEXT,
  keep_file BOOLEAN NOT NULL DEFAULT false,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS post_attempts (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  attempt INTEGER NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'running',
  message TEXT NOT NULL DEFAULT '',
  error TEXT
);
CREATE INDEX IF NOT EXISTS post_attempts_post_idx ON post_attempts (post_id, attempt);
CREATE TABLE IF NOT EXISTS upload_sessions (
  post_id TEXT PRIMARY KEY,
  session_uri TEXT NOT NULL,
  offset_bytes BIGINT NOT NULL DEFAULT 0,
  total_bytes BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS automation_runs (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  trigger TEXT NOT NULL DEFAULT 'tick',
  ref_id TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'running',
  message TEXT NOT NULL DEFAULT '',
  error TEXT
);
CREATE INDEX IF NOT EXISTS automation_runs_started_idx ON automation_runs (started_at DESC);
CREATE TABLE IF NOT EXISTS heartbeats (
  source TEXT PRIMARY KEY,
  last_seen_at TIMESTAMPTZ NOT NULL,
  detail TEXT
);
CREATE TABLE IF NOT EXISTS video_stats (
  video_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  account_id TEXT NOT NULL DEFAULT '',
  external_id TEXT NOT NULL DEFAULT '',
  day DATE NOT NULL,
  views BIGINT NOT NULL DEFAULT 0,
  likes BIGINT NOT NULL DEFAULT 0,
  comments BIGINT NOT NULL DEFAULT 0,
  shares BIGINT NOT NULL DEFAULT 0,
  saves BIGINT,
  reach BIGINT,
  watch_time_s DOUBLE PRECISION,
  avg_view_pct DOUBLE PRECISION,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (video_id, platform, account_id, day)
);
CREATE TABLE IF NOT EXISTS account_stats (
  account_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  day DATE NOT NULL,
  followers BIGINT,
  views BIGINT,
  likes BIGINT,
  comments BIGINT,
  media_count BIGINT,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, day)
);
CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  account_id TEXT,
  external_id TEXT NOT NULL,
  video_id TEXT,
  author TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL DEFAULT '',
  like_count INTEGER NOT NULL DEFAULT 0,
  published_at TIMESTAMPTZ NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  replied_at TIMESTAMPTZ,
  reply_text TEXT,
  hidden_at TIMESTAMPTZ,
  hide_reason TEXT,
  moderated_at TIMESTAMPTZ,
  UNIQUE (platform, external_id)
);
CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  subject TEXT,
  data_summary TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS dm_flows (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT false,
  trigger_type TEXT NOT NULL,
  media_id TEXT,
  keywords JSONB NOT NULL DEFAULT '[]'::jsonb,
  match_any BOOLEAN NOT NULL DEFAULT true,
  whole_word BOOLEAN NOT NULL DEFAULT true,
  prompt_text TEXT NOT NULL DEFAULT '',
  visit_button_label TEXT NOT NULL DEFAULT 'Visit profile',
  confirm_button_label TEXT NOT NULL DEFAULT 'I''m following',
  gate BOOLEAN NOT NULL DEFAULT true,
  link_text TEXT NOT NULL DEFAULT '',
  code_word TEXT NOT NULL DEFAULT 'DONE',
  follow_up BOOLEAN NOT NULL DEFAULT true,
  follow_up_text TEXT NOT NULL DEFAULT '',
  follow_up_delay_minutes INTEGER NOT NULL DEFAULT 1200,
  auto_reply BOOLEAN NOT NULL DEFAULT true,
  auto_reply_text TEXT NOT NULL DEFAULT 'link dm me bheja hai, dm check karo',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS dm_entries (
  id TEXT PRIMARY KEY,
  flow_id TEXT NOT NULL,
  igsid TEXT NOT NULL,
  username TEXT,
  media_id TEXT,
  comment_id TEXT,
  stage TEXT NOT NULL DEFAULT 'entered',
  follow_confirmed BOOLEAN NOT NULL DEFAULT false,
  follow_checks INTEGER NOT NULL DEFAULT 0,
  prompt_sent_at TIMESTAMPTZ,
  last_user_action_at TIMESTAMPTZ,
  link_sent_at TIMESTAMPTZ,
  link_clicked_at TIMESTAMPTZ,
  follow_up_sent_at TIMESTAMPTZ,
  next_check_at TIMESTAMPTZ,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  auto_reply_status TEXT,
  auto_reply_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS dm_entries_unique_idx
  ON dm_entries (flow_id, igsid, COALESCE(media_id, ''));
CREATE INDEX IF NOT EXISTS dm_entries_due_idx ON dm_entries (next_check_at);
CREATE TABLE IF NOT EXISTS dm_messages (
  id TEXT PRIMARY KEY,
  flow_id TEXT,
  entry_id TEXT,
  kind TEXT NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  platform_message_id TEXT,
  status TEXT NOT NULL DEFAULT 'ok',
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS dm_events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;
