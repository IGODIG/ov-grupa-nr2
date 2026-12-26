-- Notificări push fără logare: un rând pe telefon, fără nume.
CREATE TABLE IF NOT EXISTS push_devices (
  id TEXT PRIMARY KEY,
  standalone INTEGER NOT NULL DEFAULT 0,
  platform TEXT,
  endpoint TEXT UNIQUE,
  p256dh TEXT,
  auth TEXT,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  push_on_at TEXT,
  first_seen TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_seen TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS push_sends (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('day','hour','manual','test')),
  event_id TEXT,
  occ_date TEXT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  url TEXT,
  ttl INTEGER NOT NULL,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  audience TEXT NOT NULL,
  total INTEGER NOT NULL DEFAULT 0,
  ok INTEGER NOT NULL DEFAULT 0,
  failed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  done_at TEXT
);
-- Mesajul automat pentru aceeași zi a aceluiași eveniment pleacă o singură dată.
CREATE UNIQUE INDEX IF NOT EXISTS push_sends_auto ON push_sends(kind,event_id,occ_date) WHERE kind IN ('day','hour');
CREATE TABLE IF NOT EXISTS push_queue (
  send_id TEXT NOT NULL REFERENCES push_sends(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  PRIMARY KEY(send_id,device_id)
);
CREATE TABLE IF NOT EXISTS push_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- Proba: automat și „Trimite la toți” ajung doar pe telefoanele adminilor până la pornirea pentru toți.
INSERT OR IGNORE INTO push_settings(key,value) VALUES('test_mode','1');
