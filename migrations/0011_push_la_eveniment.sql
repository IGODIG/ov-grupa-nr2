-- Bifa „Trimite notificare push” din formularul de eveniment (implicit pornită).
ALTER TABLE events ADD COLUMN push_enabled INTEGER NOT NULL DEFAULT 1;
