CREATE TABLE IF NOT EXISTS file_likes (
  id TEXT PRIMARY KEY NOT NULL,
  likes INTEGER NOT NULL DEFAULT 0
);

-- Legacy entries have no row until first edited. Never infer new permissions from an edited category.
CREATE TABLE IF NOT EXISTS resource_access (
  id TEXT PRIMARY KEY NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('draft', 'ready', 'deleting')),
  hidden INTEGER NOT NULL CHECK (hidden IN (0, 1)),
  view_only INTEGER NOT NULL CHECK (view_only IN (0, 1)),
  has_previews INTEGER NOT NULL CHECK (has_previews IN (0, 1)),
  pdf_key TEXT
);

CREATE VIEW IF NOT EXISTS visible_resources AS
SELECT r.* FROM resources r LEFT JOIN resource_access a ON a.id = r.id
WHERE a.id IS NULL OR (a.status = 'ready' AND a.hidden = 0);
