-- Independent assignment monitoring. Never references group_members.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS assignment_people (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL UNIQUE,
  normalized_name TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  source_label TEXT NOT NULL DEFAULT 'Excel responsabilități',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS assignment_role_catalog (
  id TEXT PRIMARY KEY,
  role_name TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
);
CREATE TABLE IF NOT EXISTS assignment_person_roles (
  person_id TEXT NOT NULL REFERENCES assignment_people(id) ON DELETE CASCADE,
  role_id TEXT NOT NULL REFERENCES assignment_role_catalog(id) ON DELETE CASCADE,
  source_label TEXT NOT NULL DEFAULT 'Excel responsabilități',
  PRIMARY KEY(person_id, role_id)
);
CREATE TABLE IF NOT EXISTS assignment_schedule_plans (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  source_filename TEXT NOT NULL,
  period_start TEXT,
  period_end TEXT,
  printed_at TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','checked','approved','archived')),
  notes_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  approved_at TEXT,
  approved_by TEXT
);
CREATE TABLE IF NOT EXISTS assignment_schedule_meetings (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES assignment_schedule_plans(id) ON DELETE CASCADE,
  meeting_date TEXT NOT NULL,
  meeting_time TEXT,
  source_status TEXT NOT NULL DEFAULT 'scheduled' CHECK(source_status IN ('scheduled','blank','cancelled')),
  UNIQUE(plan_id, meeting_date)
);
CREATE TABLE IF NOT EXISTS assignment_schedule_entries (
  id TEXT PRIMARY KEY,
  meeting_id TEXT NOT NULL REFERENCES assignment_schedule_meetings(id) ON DELETE CASCADE,
  role_id TEXT NOT NULL REFERENCES assignment_role_catalog(id),
  person_id TEXT NOT NULL REFERENCES assignment_people(id),
  source_name TEXT NOT NULL,
  validation_status TEXT NOT NULL DEFAULT 'unchecked' CHECK(validation_status IN ('unchecked','eligible','ineligible','unmatched')),
  validation_note TEXT,
  UNIQUE(meeting_id, role_id, person_id)
);
CREATE TABLE IF NOT EXISTS assignment_monitor_acknowledgements (
  meeting_id TEXT NOT NULL REFERENCES assignment_schedule_meetings(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES assignment_people(id) ON DELETE CASCADE,
  acknowledged_at TEXT,
  reminder_count INTEGER NOT NULL DEFAULT 0,
  last_reminder_at TEXT,
  PRIMARY KEY(meeting_id, person_id)
);
CREATE TABLE IF NOT EXISTS assignment_monitor_telegram_accounts (
  person_id TEXT PRIMARY KEY REFERENCES assignment_people(id) ON DELETE CASCADE,
  telegram_user_id TEXT NOT NULL UNIQUE,
  private_chat_id TEXT NOT NULL UNIQUE,
  username TEXT,
  linked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
);
CREATE TABLE IF NOT EXISTS assignment_monitor_events (
  id TEXT PRIMARY KEY,
  plan_id TEXT REFERENCES assignment_schedule_plans(id) ON DELETE CASCADE,
  meeting_id TEXT REFERENCES assignment_schedule_meetings(id) ON DELETE CASCADE,
  person_id TEXT REFERENCES assignment_people(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_assignment_schedule_dates ON assignment_schedule_meetings(meeting_date);
CREATE INDEX IF NOT EXISTS idx_assignment_schedule_entries_meeting ON assignment_schedule_entries(meeting_id, role_id);
CREATE INDEX IF NOT EXISTS idx_assignment_person_roles_role ON assignment_person_roles(role_id, person_id);
CREATE INDEX IF NOT EXISTS idx_assignment_monitor_ack_date ON assignment_monitor_acknowledgements(acknowledged_at);
