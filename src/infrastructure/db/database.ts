import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Logger } from '../../shared/logger.js';

/** Ordered, append-only list of schema migrations. Never edit an applied migration — add a new one. */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE chats (
    id            INTEGER PRIMARY KEY,
    title         TEXT    NOT NULL,
    type          TEXT    NOT NULL,
    status        TEXT    NOT NULL DEFAULT 'active',
    settings      TEXT    NOT NULL,
    paused_until  INTEGER,
    created_at    INTEGER NOT NULL,
    updated_at    INTEGER NOT NULL
  );

  CREATE TABLE personas (
    id          TEXT PRIMARY KEY,
    chat_id     INTEGER REFERENCES chats(id) ON DELETE CASCADE ON UPDATE CASCADE,
    name        TEXT NOT NULL,
    emoji       TEXT NOT NULL,
    description TEXT NOT NULL,
    prompt      TEXT NOT NULL
  );
  CREATE INDEX personas_chat ON personas(chat_id);

  CREATE TABLE members (
    chat_id       INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE ON UPDATE CASCADE,
    user_id       INTEGER NOT NULL,
    username      TEXT,
    first_name    TEXT    NOT NULL,
    last_name     TEXT,
    message_count INTEGER NOT NULL DEFAULT 0,
    last_seen_at  INTEGER NOT NULL,
    left_at       INTEGER,
    PRIMARY KEY (chat_id, user_id)
  );
  CREATE INDEX members_username ON members(chat_id, username COLLATE NOCASE);

  CREATE TABLE activity (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id    INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE ON UPDATE CASCADE,
    kind       TEXT    NOT NULL,
    user_id    INTEGER,
    success    INTEGER NOT NULL,
    model      TEXT,
    latency_ms INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX activity_chat_time ON activity(chat_id, created_at);

  CREATE TABLE audit_log (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id    INTEGER REFERENCES chats(id) ON DELETE CASCADE ON UPDATE CASCADE,
    actor_id   INTEGER NOT NULL,
    actor_name TEXT    NOT NULL,
    action     TEXT    NOT NULL,
    details    TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX audit_chat_time ON audit_log(chat_id, created_at);
  `,
  `
  ALTER TABLE activity ADD COLUMN subject_id INTEGER;
  ALTER TABLE activity ADD COLUMN prompt_tokens INTEGER;
  ALTER TABLE activity ADD COLUMN completion_tokens INTEGER;
  ALTER TABLE activity ADD COLUMN cost_usd REAL;
  CREATE INDEX activity_chat_subject ON activity(chat_id, subject_id) WHERE subject_id IS NOT NULL;

  CREATE TABLE member_notes (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id    INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE ON UPDATE CASCADE,
    user_id    INTEGER NOT NULL,
    note       TEXT    NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX member_notes_user ON member_notes(chat_id, user_id);

  CREATE TABLE message_stats (
    chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE ON UPDATE CASCADE,
    user_id INTEGER NOT NULL,
    day     TEXT    NOT NULL,
    hour    INTEGER NOT NULL,
    count   INTEGER NOT NULL,
    PRIMARY KEY (chat_id, day, user_id, hour)
  );

  -- chat_id 0 is the global scope, so there's no foreign key here.
  CREATE TABLE job_runs (
    chat_id    INTEGER NOT NULL,
    job        TEXT    NOT NULL,
    run_key    TEXT    NOT NULL,
    payload    TEXT,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (chat_id, job, run_key)
  );

  CREATE TABLE bot_users (
    user_id    INTEGER PRIMARY KEY,
    started_at INTEGER NOT NULL,
    blocked    INTEGER NOT NULL DEFAULT 0
  );
  `,
];

export function openDatabase(path: string, logger: Logger): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');
  migrate(db, logger);
  return db;
}

function migrate(db: DatabaseSync, logger: Logger): void {
  const { user_version: current } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let version = current; version < MIGRATIONS.length; version++) {
    transaction(db, () => {
      db.exec(MIGRATIONS[version]);
      db.exec(`PRAGMA user_version = ${version + 1}`);
    });
    logger.info({ version: version + 1 }, 'Applied database migration');
  }
}

export function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
