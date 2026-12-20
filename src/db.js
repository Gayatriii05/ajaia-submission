const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false;
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, hash] = parts;
  if (!salt || !/^[0-9a-f]+$/i.test(hash) || hash.length !== 64) return false;
  const expected = Buffer.from(hash, 'hex');
  const candidate = crypto.scryptSync(password, salt, 32);
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

const SEED_USERS = [
  { email: 'alice@ajaia.test', name: 'Alice Johnson' },
  { email: 'bob@ajaia.test', name: 'Bob Martinez' },
  { email: 'carol@ajaia.test', name: 'Carol Singh' },
];
const SEED_PASSWORD = 'password123';

function openDb(path = ':memory:') {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      expires_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+7 days'))
    );
    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT 'Untitled document',
      content TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    CREATE TABLE IF NOT EXISTS shares (
      document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('viewer','editor')),
      PRIMARY KEY (document_id, user_id)
    );
  `);

  // Migrate older databases that predate sessions.expires_at.
  const sessionCols = db.prepare('PRAGMA table_info(sessions)').all();
  if (!sessionCols.some((c) => c.name === 'expires_at')) {
    db.exec('ALTER TABLE sessions ADD COLUMN expires_at TEXT');
    db.exec("UPDATE sessions SET expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+7 days') WHERE expires_at IS NULL");
  }

  const count = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (count === 0) {
    const ins = db.prepare('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)');
    for (const u of SEED_USERS) ins.run(u.email, u.name, hashPassword(SEED_PASSWORD));
    const alice = db.prepare('SELECT id FROM users WHERE email = ?').get('alice@ajaia.test').id;
    db.prepare('INSERT INTO documents (owner_id, title, content) VALUES (?, ?, ?)').run(
      alice,
      'Welcome to Ajaia Docs',
      '<h1>Welcome</h1><p>This is a <strong>sample</strong> document owned by Alice. Try <em>formatting</em>, lists, and sharing it with Bob.</p><ul><li>Bold, italic, underline</li><li>Headings and lists</li><li>Import a .txt, .md or .docx file from the dashboard</li></ul>'
    );
  }
  return db;
}

module.exports = { openDb, verifyPassword, SEED_PASSWORD };
