CREATE TABLE IF NOT EXISTS guestbook_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  moderation INTEGER NOT NULL DEFAULT 1 CHECK (moderation IN (0, 1)),
  likes_enabled INTEGER NOT NULL DEFAULT 1 CHECK (likes_enabled IN (0, 1)),
  max_length INTEGER NOT NULL DEFAULT 2000 CHECK (max_length BETWEEN 1 AND 2000),
  cooldown INTEGER NOT NULL DEFAULT 30 CHECK (cooldown BETWEEN 0 AND 3600),
  prompt TEXT NOT NULL DEFAULT '',
  salt TEXT NOT NULL
);

INSERT OR IGNORE INTO guestbook_settings (id, salt) VALUES (1, hex(randomblob(32)));

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nickname TEXT NOT NULL CHECK (length(nickname) BETWEEN 1 AND 20),
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  is_private INTEGER NOT NULL CHECK (is_private IN (0, 1)),
  is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
  moderation TEXT NOT NULL CHECK (moderation IN ('pending', 'approved', 'rejected')),
  hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
  pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1))
);

CREATE INDEX IF NOT EXISTS messages_by_time ON messages(created_at, id);
CREATE INDEX IF NOT EXISTS messages_by_visibility
  ON messages(is_private, hidden, moderation, pinned, created_at, id);

CREATE VIEW IF NOT EXISTS public_messages AS
SELECT id, nickname, body, created_at, pinned FROM messages
WHERE is_private = 0 AND hidden = 0 AND moderation = 'approved';

CREATE TABLE IF NOT EXISTS message_replies (
  message_id INTEGER PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS message_likes (
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  PRIMARY KEY (message_id, token_hash)
);

-- Temporary abuse counters are deliberately separate from messages and likes.
CREATE TABLE IF NOT EXISTS guestbook_activity (
  visitor TEXT NOT NULL,
  body_hash TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS activity_by_visitor ON guestbook_activity(visitor, created_at);
CREATE INDEX IF NOT EXISTS activity_expiry ON guestbook_activity(created_at);
