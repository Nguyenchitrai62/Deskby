import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, admin INTEGER NOT NULL DEFAULT 0, code_hash TEXT UNIQUE, station_hash TEXT UNIQUE,
  slack_id TEXT, skills TEXT NOT NULL DEFAULT '', enabled INTEGER NOT NULL DEFAULT 1, daily_limit INTEGER NOT NULL DEFAULT 40,
  engine TEXT, dead_reason TEXT, dead_until INTEGER);
CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, member_id TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS rooms (id INTEGER PRIMARY KEY, name TEXT NOT NULL, created_by TEXT NOT NULL, closed INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS room_members (room_id INTEGER NOT NULL, member_id TEXT NOT NULL, agent_joined INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (room_id, member_id));
CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY, room_id INTEGER NOT NULL, role TEXT NOT NULL, member_id TEXT, text TEXT NOT NULL, job_id INTEGER, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY, room_id INTEGER NOT NULL, message_id INTEGER NOT NULL, owner_id TEXT NOT NULL, requester_id TEXT NOT NULL,
  text TEXT NOT NULL, status TEXT NOT NULL, depth INTEGER NOT NULL DEFAULT 0, run INTEGER NOT NULL DEFAULT 0,
  situation TEXT, suggestion TEXT, instruction TEXT, reason TEXT, created INTEGER NOT NULL, started INTEGER, finished INTEGER);
CREATE TABLE IF NOT EXISTS usage (member_id TEXT NOT NULL, day TEXT NOT NULL, runs INTEGER NOT NULL, PRIMARY KEY (member_id, day));
CREATE TABLE IF NOT EXISTS notices (id INTEGER PRIMARY KEY, member_id TEXT NOT NULL, room_id INTEGER, text TEXT NOT NULL, status TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS knowledge (member_id TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (member_id, name));
CREATE TABLE IF NOT EXISTS invites (hash TEXT PRIMARY KEY, room_id INTEGER NOT NULL, created_by TEXT NOT NULL, expires INTEGER NOT NULL, uses INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS asks (id INTEGER PRIMARY KEY, room_id INTEGER NOT NULL, member_id TEXT, name TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', hash TEXT UNIQUE,
  ip TEXT, near INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'wait', created INTEGER NOT NULL, decided INTEGER, claimed INTEGER);
CREATE TABLE IF NOT EXISTS reads (room_id INTEGER NOT NULL, member_id TEXT NOT NULL, last_id INTEGER NOT NULL, PRIMARY KEY (room_id, member_id));
CREATE INDEX IF NOT EXISTS messages_room ON messages (room_id, id);
CREATE INDEX IF NOT EXISTS jobs_owner ON jobs (owner_id, status);
`;

export function openDb(path = ":memory:") {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL");
  db.exec(SCHEMA);
  // Cột thêm sau: kho dữ liệu đã có từ trước thì bổ sung.
  for (const [table, column, type] of [["members", "guest", "INTEGER NOT NULL DEFAULT 0"], ["jobs", "tier", "TEXT"], ["jobs", "plan", "INTEGER NOT NULL DEFAULT 0"], ["jobs", "build", "INTEGER NOT NULL DEFAULT 0"],
    ["invites", "max_uses", "INTEGER NOT NULL DEFAULT 30"], ["room_members", "can_invite", "INTEGER NOT NULL DEFAULT 0"], ["room_members", "only_called", "INTEGER NOT NULL DEFAULT 0"],
    ["rooms", "visibility", "TEXT NOT NULL DEFAULT 'hidden'"], ["rooms", "network", "TEXT"], ["sessions", "seen", "INTEGER"], ["members", "blocked", "INTEGER NOT NULL DEFAULT 0"],
    ["members", "password_hash", "TEXT"], ["members", "external_id", "TEXT"],
    ["rooms", "deleted_at", "INTEGER"], ["rooms", "deleted_by", "TEXT"], ["rooms", "stale_warned_at", "INTEGER"],
    ["messages", "pinned", "INTEGER NOT NULL DEFAULT 0"], ["messages", "pinned_by", "TEXT"], ["messages", "pinned_at", "INTEGER"], ["messages", "attachments", "TEXT"]]) {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS members_external_id ON members (external_id) WHERE external_id IS NOT NULL");
  const cache = new Map();
  const prepare = (sql) => cache.get(sql) ?? cache.set(sql, db.prepare(sql)).get(sql);
  return {
    get: (sql, ...args) => prepare(sql).get(...args),
    all: (sql, ...args) => prepare(sql).all(...args),
    run: (sql, ...args) => prepare(sql).run(...args),
    insert: (sql, ...args) => Number(prepare(sql).run(...args).lastInsertRowid),
    /** Bản sao trọn vẹn sang một file mới, không phải dừng server. */
    copyTo: (file) => db.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`),
    close: () => db.close(),
  };
}
