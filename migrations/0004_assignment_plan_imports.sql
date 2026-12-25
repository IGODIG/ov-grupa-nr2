CREATE TABLE IF NOT EXISTS assignment_plan_imports (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  source_filename TEXT NOT NULL,
  period_label TEXT,
  period_start TEXT,
  period_end TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','validated')),
  schedule_json TEXT NOT NULL,
  warnings_json TEXT NOT NULL DEFAULT '[]',
  uploaded_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  validated_at TEXT,
  validated_by TEXT,
  FOREIGN KEY(uploaded_by) REFERENCES users(id),
  FOREIGN KEY(validated_by) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_assignment_plan_imports_status_created
ON assignment_plan_imports(status, created_at DESC);
