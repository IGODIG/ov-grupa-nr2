-- OV – Grupa Nr. 2 | Migration 0007
-- Modulul Însărcinări: import PDF cu verificare, statusuri, înlocuiri prin Telegram, istoric.
-- Doar adăugări. Nu șterge și nu modifică datele existente.
-- Registrul de persoane (assignment_people / assignment_person_roles) se completează direct în D1,
-- nu din fișiere din acest repository public.

CREATE TABLE IF NOT EXISTS assignment_person_aliases (
  alias_normalized TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES assignment_people(id) ON DELETE CASCADE,
  source_label TEXT NOT NULL
);

ALTER TABLE assignment_people ADD COLUMN test_allowed INTEGER NOT NULL DEFAULT 0;

-- Ciorna importului: textul original din PDF și rezultatul verificării, ca să nu se piardă nimic.
ALTER TABLE assignment_schedule_plans ADD COLUMN raw_json TEXT;
ALTER TABLE assignment_schedule_plans ADD COLUMN items_json TEXT;
ALTER TABLE assignment_schedule_plans ADD COLUMN uploaded_by TEXT;

-- Persoana care face efectiv însărcinarea (după înlocuire) și statusul ei.
ALTER TABLE assignment_schedule_entries ADD COLUMN current_person_id TEXT REFERENCES assignment_people(id);
ALTER TABLE assignment_schedule_entries ADD COLUMN status TEXT NOT NULL DEFAULT 'unconfirmed';
ALTER TABLE assignment_schedule_entries ADD COLUMN status_at TEXT;
CREATE INDEX IF NOT EXISTS idx_assignment_entries_current ON assignment_schedule_entries(current_person_id, meeting_id);

CREATE TABLE IF NOT EXISTS assignment_replacements (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES assignment_schedule_entries(id) ON DELETE CASCADE,
  original_person_id TEXT NOT NULL REFERENCES assignment_people(id),
  requested_by TEXT NOT NULL REFERENCES assignment_people(id),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','candidate','admin','done','cancelled')),
  candidate_person_id TEXT REFERENCES assignment_people(id),
  candidate_eligible INTEGER,
  uncovered INTEGER NOT NULL DEFAULT 0,
  admin_decision TEXT,
  admin_decided_at TEXT,
  requested_at TEXT NOT NULL,
  accepted_at TEXT,
  confirmed_at TEXT,
  closed_at TEXT,
  group_chat_id TEXT,
  group_message_id INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_assignment_replacements_one_open
  ON assignment_replacements(entry_id) WHERE status IN ('open','candidate','admin');
CREATE INDEX IF NOT EXISTS idx_assignment_replacements_status ON assignment_replacements(status, requested_at);

CREATE TABLE IF NOT EXISTS assignment_replacement_offers (
  replacement_id TEXT NOT NULL REFERENCES assignment_replacements(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES assignment_people(id) ON DELETE CASCADE,
  response TEXT NOT NULL DEFAULT 'sent' CHECK (response IN ('sent','declined','accepted')),
  chat_id TEXT,
  message_id INTEGER,
  sent_at TEXT NOT NULL,
  responded_at TEXT,
  PRIMARY KEY (replacement_id, person_id)
);

-- Jurnal idempotent al mesajelor trimise de bot: aceeași cheie nu pleacă de două ori.
CREATE TABLE IF NOT EXISTS assignment_notifications (
  id TEXT PRIMARY KEY,
  dedupe_key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL,
  chat_id TEXT,
  person_id TEXT,
  entry_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed','blocked')),
  error_text TEXT,
  telegram_message_id INTEGER,
  created_at TEXT NOT NULL,
  sent_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_assignment_notifications_created ON assignment_notifications(created_at);

CREATE TABLE IF NOT EXISTS assignment_link_codes (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES assignment_people(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);

-- Cine scrie botului fără link personal: își spune numele, iar administratorul confirmă.
CREATE TABLE IF NOT EXISTS assignment_identity_requests (
  id TEXT PRIMARY KEY,
  telegram_user_id TEXT NOT NULL,
  private_chat_id TEXT NOT NULL,
  username TEXT,
  telegram_name TEXT,
  claimed_person_id TEXT NOT NULL REFERENCES assignment_people(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_at TEXT NOT NULL,
  decided_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_assignment_identity_pending ON assignment_identity_requests(status, created_at);
