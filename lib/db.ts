import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DATA_DIR } from "./paths";

export type Db = DatabaseSync;

declare global {
  // eslint-disable-next-line no-var
  var __agentDb: Db | undefined;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  task_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id, id);
CREATE TABLE IF NOT EXISTS tasks (
  task_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  prompt TEXT NOT NULL,
  status TEXT NOT NULL,
  stage TEXT,
  app_id TEXT,
  stack_json TEXT,
  plan_json TEXT,
  port INTEGER,
  repair_round INTEGER NOT NULL DEFAULT 0,
  gate_attempts_json TEXT,
  error TEXT,
  url TEXT,
  package_url TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tasks_session ON tasks(session_id, created_at);
`;

function open(): Db {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(path.join(DATA_DIR, "agent.db"));
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA busy_timeout = 3000;");
  db.exec(SCHEMA);
  return db;
}

export function getDb(): Db {
  if (!globalThis.__agentDb) globalThis.__agentDb = open();
  return globalThis.__agentDb;
}

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export function withRetry<T>(fn: () => T): T {
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return fn();
    } catch (err) {
      last = err;
      if (attempt < 2) sleepSync(100);
    }
  }
  throw last;
}

export function ensureSession(id: string): void {
  withRetry(() =>
    getDb()
      .prepare("INSERT OR IGNORE INTO sessions (id, created_at) VALUES (?, ?)")
      .run(id, Date.now()),
  );
}

export interface StoredMessage {
  role: string;
  content: string;
  task_id: string | null;
  created_at: number;
}

export function appendMessage(
  sessionId: string,
  role: string,
  content: string,
  taskId?: string,
): void {
  withRetry(() =>
    getDb()
      .prepare(
        "INSERT INTO messages (session_id, role, content, task_id, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(sessionId, role, content, taskId ?? null, Date.now()),
  );
}

export function listMessages(sessionId: string): StoredMessage[] {
  return withRetry(
    () =>
      getDb()
        .prepare(
          "SELECT role, content, task_id, created_at FROM messages WHERE session_id = ? ORDER BY id ASC",
        )
        .all(sessionId) as unknown as StoredMessage[],
  );
}
