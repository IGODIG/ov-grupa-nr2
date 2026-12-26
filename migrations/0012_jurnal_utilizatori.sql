-- Jurnalul schimbărilor la conturi: cine, ce, când.
CREATE TABLE IF NOT EXISTS user_audit (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  actor_id TEXT,
  target_id TEXT,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_user_audit_at ON user_audit(at);
