-- OV – Grupa Nr. 2
-- Migration 0002: meeting assignments and Telegram integration.
-- Additive only. This migration does not alter or delete existing application data.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS assignment_roles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS role_eligible_members (
  role_id TEXT NOT NULL REFERENCES assignment_roles(id) ON DELETE CASCADE,
  group_member_id TEXT NOT NULL REFERENCES group_members(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (role_id, group_member_id)
);

CREATE TABLE IF NOT EXISTS meeting_sessions (
  id TEXT PRIMARY KEY,
  meeting_date TEXT NOT NULL,
  meeting_time TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT 'Întrunire',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','validated')),
  source_name TEXT,
  validated_by TEXT REFERENCES users(id),
  validated_at TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (meeting_date, meeting_time)
);

CREATE TABLE IF NOT EXISTS meeting_assignments (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES meeting_sessions(id) ON DELETE CASCADE,
  role_id TEXT NOT NULL REFERENCES assignment_roles(id),
  group_member_id TEXT NOT NULL REFERENCES group_members(id),
  original_group_member_id TEXT NOT NULL REFERENCES group_members(id),
  status TEXT NOT NULL DEFAULT 'unchanged' CHECK (status IN ('unchanged','changed')),
  changed_at TEXT,
  changed_by_group_member_id TEXT REFERENCES group_members(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_meeting_sessions_date ON meeting_sessions(meeting_date, meeting_time);
CREATE INDEX IF NOT EXISTS idx_meeting_assignments_meeting ON meeting_assignments(meeting_id);
CREATE INDEX IF NOT EXISTS idx_meeting_assignments_member ON meeting_assignments(group_member_id, meeting_id);
CREATE INDEX IF NOT EXISTS idx_role_eligible_member ON role_eligible_members(group_member_id, role_id);

CREATE TABLE IF NOT EXISTS assignment_acknowledgements (
  assignment_id TEXT NOT NULL REFERENCES meeting_assignments(id) ON DELETE CASCADE,
  group_member_id TEXT NOT NULL REFERENCES group_members(id) ON DELETE CASCADE,
  acknowledged_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (assignment_id, group_member_id)
);

CREATE TABLE IF NOT EXISTS assignment_change_log (
  id TEXT PRIMARY KEY,
  assignment_id TEXT NOT NULL REFERENCES meeting_assignments(id) ON DELETE CASCADE,
  from_group_member_id TEXT NOT NULL REFERENCES group_members(id),
  to_group_member_id TEXT NOT NULL REFERENCES group_members(id),
  changed_by_group_member_id TEXT NOT NULL REFERENCES group_members(id),
  change_source TEXT NOT NULL DEFAULT 'telegram' CHECK (change_source IN ('telegram','admin')),
  changed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_assignment_change_log_assignment ON assignment_change_log(assignment_id, changed_at);

CREATE TABLE IF NOT EXISTS telegram_member_accounts (
  group_member_id TEXT PRIMARY KEY REFERENCES group_members(id) ON DELETE CASCADE,
  telegram_user_id TEXT NOT NULL UNIQUE,
  private_chat_id TEXT NOT NULL UNIQUE,
  username TEXT,
  linked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1))
);

CREATE TABLE IF NOT EXISTS telegram_link_codes (
  id TEXT PRIMARY KEY,
  group_member_id TEXT NOT NULL REFERENCES group_members(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS telegram_admin_accounts (
  id TEXT PRIMARY KEY,
  admin_user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  telegram_user_id TEXT NOT NULL UNIQUE,
  private_chat_id TEXT NOT NULL UNIQUE,
  username TEXT,
  linked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1))
);

CREATE TABLE IF NOT EXISTS telegram_bot_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS telegram_notification_log (
  id TEXT PRIMARY KEY,
  meeting_id TEXT REFERENCES meeting_sessions(id) ON DELETE CASCADE,
  assignment_id TEXT REFERENCES meeting_assignments(id) ON DELETE CASCADE,
  recipient_group_member_id TEXT REFERENCES group_members(id) ON DELETE CASCADE,
  notification_type TEXT NOT NULL CHECK (notification_type IN ('day_start','no_ack_reminder','two_hour_reminder','admin_report','assignment_changed')),
  scheduled_key TEXT NOT NULL,
  sent_at TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed')),
  error_text TEXT,
  UNIQUE (notification_type, scheduled_key, recipient_group_member_id, assignment_id)
);

CREATE INDEX IF NOT EXISTS idx_telegram_notifications_due ON telegram_notification_log(status, sent_at);
