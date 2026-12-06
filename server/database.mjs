import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

export const DEFAULT_STATION = Object.freeze({
  name: 'MasjiOmar',
  mosqueName: 'Masjid Omar Bin Khatwaab',
  tagline: 'Redio ya mtandaoni',
  timezone: 'Africa/Dar_es_Salaam',
  streamUrl: '',
  streamEnabled: false,
  commentsOpen: true,
  announcement: '',
  program: { category: 'Darsa na mawaidha', title: 'Karibu MasjiOmar', subtitle: 'Masjid Omar Bin Khatwaab' }
});

export function openDatabase(dbPath) {
  const memory = dbPath === ':memory:';
  const file = memory ? dbPath : resolve(dbPath);
  if (!memory) mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA trusted_schema = OFF;');
  if (!memory) db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (version > 1) { db.close(); throw new Error('Database schema is newer than this application.'); }
  if (version < 1) {
    db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE admins (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'super_admin' CHECK(role = 'super_admin'),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY,
        admin_id TEXT NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
        csrf_token TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );
      CREATE INDEX sessions_admin ON sessions(admin_id);
      CREATE INDEX sessions_expiry ON sessions(expires_at);
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE schedule (
        id TEXT PRIMARY KEY, title TEXT NOT NULL, speaker TEXT NOT NULL DEFAULT '',
        start TEXT NOT NULL, end TEXT NOT NULL,
        recurrence TEXT NOT NULL CHECK(recurrence IN ('daily','weekly','date')),
        weekdays TEXT NOT NULL DEFAULT '[]', date TEXT NOT NULL DEFAULT '',
        enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE INDEX schedule_start ON schedule(start);
      CREATE TABLE comments (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, text TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE INDEX comments_status_created ON comments(status, created_at DESC);
      CREATE TABLE audit (
        id TEXT PRIMARY KEY, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
        actor TEXT NOT NULL, created_at TEXT NOT NULL
      );
      CREATE INDEX audit_created ON audit(created_at DESC);
      CREATE TABLE rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires_at INTEGER NOT NULL);
      CREATE INDEX rate_limits_expiry ON rate_limits(expires_at);
      PRAGMA user_version = 1;
      COMMIT;`);
  }
  db.prepare("INSERT OR IGNORE INTO settings (key,value,updated_at) VALUES ('station',?,?)").run(JSON.stringify(DEFAULT_STATION), new Date().toISOString());
  if (!memory) chmodSync(file, 0o600);
  return db;
}

export function getStation(db) {
  return JSON.parse(db.prepare("SELECT value FROM settings WHERE key='station'").get().value);
}

export function writeAudit(db, action, detail, actor) {
  db.prepare('INSERT INTO audit (id,action,detail,actor,created_at) VALUES (?,?,?,?,?)').run(randomUUID(), action, detail, actor, new Date().toISOString());
}

export function transaction(db, operation) {
  db.exec('BEGIN IMMEDIATE');
  try { const value = operation(); db.exec('COMMIT'); return value; }
  catch (error) { db.exec('ROLLBACK'); throw error; }
}

export function scheduleRow(row) {
  if (!row) return null;
  return { id: row.id, title: row.title, speaker: row.speaker, start: row.start, end: row.end, recurrence: row.recurrence, weekdays: JSON.parse(row.weekdays), date: row.date, enabled: Boolean(row.enabled), createdAt: row.created_at, updatedAt: row.updated_at };
}

export function commentRow(row, isPublic = false) {
  if (!row) return null;
  const value = { id: row.id, name: row.name, text: row.text, createdAt: row.created_at };
  if (!isPublic) Object.assign(value, { status: row.status, updatedAt: row.updated_at });
  return value;
}

export function auditRows(db, limit = 30) {
  return db.prepare('SELECT * FROM audit ORDER BY created_at DESC, rowid DESC LIMIT ?').all(limit).map(row => ({ id: row.id, action: row.action, detail: row.detail, actor: row.actor, createdAt: row.created_at }));
}
