import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// Cada item é uma versão do esquema. Para mudar o banco, adicione um item novo ao final (nunca edite os antigos).
const MIGRATIONS = [
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    is_admin INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    max_connections INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,                -- hash SHA-256 do token do cookie
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX sessions_user_idx ON sessions(user_id);

  CREATE TABLE connections (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    phone TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX connections_user_idx ON connections(user_id);

  -- Credenciais da sessão do WhatsApp (equivalente aos arquivos do "auth_info")
  CREATE TABLE wa_auth (
    connection_id INTEGER NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    id TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (connection_id, type, id)
  );

  CREATE TABLE groups (
    connection_id INTEGER NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
    jid TEXT NOT NULL,
    subject TEXT NOT NULL DEFAULT '',
    size INTEGER NOT NULL DEFAULT 0,
    bot_is_admin INTEGER NOT NULL DEFAULT 0,
    present INTEGER NOT NULL DEFAULT 1,   -- o bot ainda participa do grupo
    settings TEXT NOT NULL DEFAULT '{}',
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (connection_id, jid)
  );

  CREATE TABLE warnings (
    id INTEGER PRIMARY KEY,
    connection_id INTEGER NOT NULL,
    group_jid TEXT NOT NULL,
    participant TEXT NOT NULL,
    reason TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (connection_id, group_jid) REFERENCES groups(connection_id, jid) ON DELETE CASCADE
  );
  CREATE INDEX warnings_lookup_idx ON warnings(connection_id, group_jid, participant);

  CREATE TABLE mod_log (
    id INTEGER PRIMARY KEY,
    connection_id INTEGER NOT NULL,
    group_jid TEXT NOT NULL,
    participant TEXT NOT NULL,
    action TEXT NOT NULL,
    reason TEXT NOT NULL,
    excerpt TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    FOREIGN KEY (connection_id, group_jid) REFERENCES groups(connection_id, jid) ON DELETE CASCADE
  );
  CREATE INDEX mod_log_group_idx ON mod_log(connection_id, group_jid, created_at);

  CREATE TABLE posts (
    id INTEGER PRIMARY KEY,
    connection_id INTEGER NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    kind TEXT NOT NULL,                 -- text | list | table | poll
    body TEXT NOT NULL,
    group_jids TEXT NOT NULL,           -- JSON: ["...@g.us"]
    schedule_type TEXT NOT NULL,        -- manual | once | weekly
    run_at INTEGER,                     -- once: data/hora (epoch ms)
    weekdays TEXT NOT NULL DEFAULT '[]',-- weekly: JSON [0..6], 0 = domingo
    time_of_day TEXT,                   -- weekly: "HH:MM"
    active INTEGER NOT NULL DEFAULT 1,
    last_run_key TEXT,
    last_run_at INTEGER,
    last_error TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX posts_connection_idx ON posts(connection_id);
  `,
];

export function openDatabase(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

  const { user_version: current } = db.prepare('PRAGMA user_version').get();
  for (let version = current; version < MIGRATIONS.length; version++) {
    transaction(db, () => {
      db.exec(MIGRATIONS[version]);
      db.exec(`PRAGMA user_version = ${version + 1}`);
    });
  }
  return db;
}

export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
