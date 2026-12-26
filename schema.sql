-- Схема D1 для «Личного штаба» (CRM + планер)
-- Идемпотентно: можно запускать повторно.

CREATE TABLE IF NOT EXISTS clients (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  phone      TEXT NOT NULL DEFAULT '',
  email      TEXT NOT NULL DEFAULT '',
  status     TEXT NOT NULL DEFAULT 'new',
  note       TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id         TEXT PRIMARY KEY,
  title      TEXT NOT NULL,
  note       TEXT NOT NULL DEFAULT '',
  client_id  TEXT,
  due_date   TEXT,              -- YYYY-MM-DD (локальная дата пользователя)
  due_time   TEXT,              -- HH:MM или NULL
  done       INTEGER NOT NULL DEFAULT 0,
  status     TEXT NOT NULL DEFAULT 'todo',  -- колонка канбана: todo | doing | done
  created_at INTEGER NOT NULL,
  done_at    INTEGER
);

CREATE INDEX IF NOT EXISTS idx_tasks_due_date ON tasks (due_date);
CREATE INDEX IF NOT EXISTS idx_tasks_client   ON tasks (client_id);

CREATE TABLE IF NOT EXISTS notes (
  date       TEXT PRIMARY KEY,  -- YYYY-MM-DD
  text       TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);
