-- Phase 4: Claude over MCP — escalation instructions, handbook history and proposals.
ALTER TABLE escalations ADD COLUMN instruction_used_at TEXT;
CREATE INDEX escalations_by_status ON escalations (status, created_at);

CREATE TABLE handbook_versions (
  scope      TEXT NOT NULL,
  version    INTEGER NOT NULL,
  content_md TEXT NOT NULL,
  saved_at   TEXT NOT NULL,
  PRIMARY KEY (scope, version)
);

CREATE TABLE handbook_proposals (
  id         TEXT PRIMARY KEY,
  scope      TEXT NOT NULL,
  text       TEXT NOT NULL,
  reason     TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected')),
  created_at TEXT NOT NULL,
  decided_at TEXT
);
