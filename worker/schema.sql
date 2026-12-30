CREATE TABLE IF NOT EXISTS courses (
  slug TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  position INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS resources (
  id TEXT PRIMARY KEY NOT NULL,
  course TEXT NOT NULL REFERENCES courses(slug),
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  subtype TEXT,
  bytes INTEGER NOT NULL CHECK (bytes > 0),
  pages INTEGER NOT NULL CHECK (pages > 0),
  position INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS resources_by_course ON resources(course, position);

CREATE TABLE IF NOT EXISTS page_labels (
  resource_id TEXT PRIMARY KEY REFERENCES resources(id) ON DELETE CASCADE,
  labels TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS metrics (
  slug TEXT PRIMARY KEY NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  likes INTEGER NOT NULL DEFAULT 0
);

-- Keep counters when refreshing the course catalog.
CREATE TABLE IF NOT EXISTS file_views (
  id TEXT PRIMARY KEY NOT NULL,
  views INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS file_downloads (
  id TEXT PRIMARY KEY NOT NULL,
  downloads INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS release_cache (
  asset TEXT PRIMARY KEY NOT NULL,
  downloads INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
