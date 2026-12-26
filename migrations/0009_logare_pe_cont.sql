-- Blocarea după încercări greșite se face și pe cont, nu doar pe adresa de internet.
-- Se păstrează doar o amprentă (hash) a emailului, nu emailul.
ALTER TABLE login_attempts ADD COLUMN account_hash TEXT;
CREATE INDEX IF NOT EXISTS idx_login_attempts_time ON login_attempts(attempted_at);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id, expires_at);
