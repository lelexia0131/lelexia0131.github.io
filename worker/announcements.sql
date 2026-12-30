CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 80),
  body TEXT NOT NULL CHECK (length(body) <= 5000),
  type TEXT NOT NULL CHECK (type IN ('notice', 'resources', 'works', 'maintenance')),
  important INTEGER NOT NULL CHECK (important IN (0, 1)),
  scopes TEXT NOT NULL CHECK (json_valid(scopes)),
  link TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  publish_at INTEGER,
  end_at INTEGER,
  state TEXT NOT NULL CHECK (state IN ('draft', 'published', 'withdrawn')),
  version INTEGER NOT NULL DEFAULT 0,
  CHECK (state <> 'published' OR (publish_at IS NOT NULL AND length(body) > 0)),
  CHECK (end_at IS NULL OR publish_at IS NULL OR end_at > publish_at)
);

CREATE INDEX IF NOT EXISTS announcements_by_release ON announcements(state, publish_at, end_at);

CREATE VIEW IF NOT EXISTS active_announcements AS
SELECT id, title, body, type, important, scopes, link, publish_at, end_at, version
FROM announcements
WHERE state = 'published' AND publish_at <= unixepoch() AND (end_at IS NULL OR end_at > unixepoch());
