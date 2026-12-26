-- Predicare: responsabil și teritoriu pe eveniment, plus setări pentru o singură dată dintr-o serie.
ALTER TABLE events ADD COLUMN responsible TEXT;
ALTER TABLE events ADD COLUMN territory TEXT;
ALTER TABLE events ADD COLUMN area_type TEXT;
ALTER TABLE events ADD COLUMN zone TEXT;
ALTER TABLE events ADD COLUMN zone_lat REAL;
ALTER TABLE events ADD COLUMN zone_lon REAL;
CREATE TABLE IF NOT EXISTS event_overrides (
  event_id TEXT NOT NULL,
  occ_date TEXT NOT NULL,
  responsible TEXT,
  territory TEXT,
  area_type TEXT,
  zone TEXT,
  zone_lat REAL,
  zone_lon REAL,
  updated_at TEXT,
  PRIMARY KEY (event_id, occ_date)
);
