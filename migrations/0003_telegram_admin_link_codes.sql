-- OV – Grupa Nr. 2 | Migration 0003
-- One-time Telegram linking codes for the single administrator.
CREATE TABLE IF NOT EXISTS telegram_admin_link_codes (
  id TEXT PRIMARY KEY,
  admin_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_telegram_admin_link_codes_expiry
  ON telegram_admin_link_codes(expires_at, used_at);