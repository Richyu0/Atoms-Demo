import { getDb, withRetry } from "./db";
import type { SseEvent, TaskRecord } from "./types";

interface Runtime {
  record: TaskRecord;
  subscribers: Set<(ev: SseEvent) => void>;
}

declare global {
  // eslint-disable-next-line no-var
  var __tasks: Map<string, Runtime> | undefined;
}

function store(): Map<string, Runtime> {
  if (!globalThis.__tasks) globalThis.__tasks = new Map();
  return globalThis.__tasks;
}

function persist(r: TaskRecord): void {
  withRetry(() =>
    getDb()
      .prepare(
        `INSERT INTO tasks (task_id, session_id, prompt, status, stage, app_id, stack_json, plan_json, port, repair_round, gate_attempts_json, error, url, package_url, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(task_id) DO UPDATE SET
           status = excluded.status,
           stage = excluded.stage,
           app_id = excluded.app_id,
           stack_json = excluded.stack_json,
           plan_json = excluded.plan_json,
           port = excluded.port,
           repair_round = excluded.repair_round,
           gate_attempts_json = excluded.gate_attempts_json,
           error = excluded.error,
           url = excluded.url,
           package_url = excluded.package_url,
           updated_at = excluded.updated_at`,
      )
      .run(
        r.task_id,
        r.session_id,
        r.prompt,
        r.status,
        r.stage,
        r.app_id ?? null,
        r.stack ? JSON.stringify(r.stack) : null,
        r.plan ? JSON.stringify(r.plan) : null,
        r.port ?? null,
        r.repair_round,
        JSON.stringify(r.gate_attempts),
        r.error ?? null,
        r.url ?? null,
        r.package_url ?? null,
        r.created_at,
        r.updated_at,
      ),
  );
}

export function createTask(record: TaskRecord): void {
  store().set(record.task_id, { record, subscribers: new Set() });
  persist(record);
}

export function getTask(taskId: string): TaskRecord | undefined {
  return store().get(taskId)?.record;
}

export function updateTask(taskId: string, patch: Partial<TaskRecord>): TaskRecord {
  const rt = store().get(taskId);
  if (!rt) throw new Error(`任务不存在：${taskId}`);
  rt.record = { ...rt.record, ...patch, updated_at: Date.now() };
  persist(rt.record);
  return rt.record;
}

export function emit(taskId: string, ev: SseEvent): void {
  const rt = store().get(taskId);
  if (!rt) return;
  for (const fn of rt.subscribers) {
    try {
      fn(ev);
    } catch {
      // 单个订阅者异常不影响其他订阅者
    }
  }
}

export function subscribe(taskId: string, fn: (ev: SseEvent) => void): () => void {
  const rt = store().get(taskId);
  if (!rt) return () => {};
  rt.subscribers.add(fn);
  return () => {
    rt.subscribers.delete(fn);
  };
}

export function isLive(taskId: string): boolean {
  return store().has(taskId);
}

interface TaskRow {
  task_id: string;
  session_id: string;
  prompt: string;
  status: string;
  stage: string;
  app_id: string | null;
  stack_json: string | null;
  plan_json: string | null;
  port: number | null;
  repair_round: number;
  gate_attempts_json: string | null;
  error: string | null;
  url: string | null;
  package_url: string | null;
  created_at: number;
  updated_at: number;
}

function rowToRecord(row: TaskRow): TaskRecord {
  return {
    task_id: row.task_id,
    session_id: row.session_id,
    prompt: row.prompt,
    status: row.status as TaskRecord["status"],
    stage: row.stage,
    repair_round: row.repair_round,
    gate_attempts: row.gate_attempts_json ? (JSON.parse(row.gate_attempts_json) as Record<string, number>) : {},
    app_id: row.app_id ?? undefined,
    stack: row.stack_json ? (JSON.parse(row.stack_json) as TaskRecord["stack"]) : undefined,
    plan: row.plan_json ? (JSON.parse(row.plan_json) as TaskRecord["plan"]) : undefined,
    port: row.port ?? undefined,
    error: row.error ?? undefined,
    url: row.url ?? undefined,
    package_url: row.package_url ?? undefined,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function loadTask(taskId: string): TaskRecord | undefined {
  const live = getTask(taskId);
  if (live) return live;
  const row = withRetry(() =>
    getDb().prepare("SELECT * FROM tasks WHERE task_id = ?").get(taskId),
  ) as unknown as TaskRow | undefined;
  return row ? rowToRecord(row) : undefined;
}

export function listTasks(sessionId: string): TaskRecord[] {
  const rows = withRetry(() =>
    getDb()
      .prepare("SELECT * FROM tasks WHERE session_id = ? ORDER BY created_at ASC")
      .all(sessionId),
  ) as unknown as TaskRow[];
  return rows.map(rowToRecord);
}

export interface AppRecord {
  app_id: string;
  task_id: string;
  app_name: string;
  prompt: string;
  preset_id: string;
  status: string;
  url: string | null;
  package_url: string | null;
  created_at: number;
}

interface AppRow {
  app_id: string;
  task_id: string;
  prompt: string;
  stack_json: string | null;
  plan_json: string | null;
  status: string;
  url: string | null;
  package_url: string | null;
  created_at: number;
}

export function listAllApps(): AppRecord[] {
  const rows = withRetry(() =>
    getDb()
      .prepare(
        "SELECT app_id, task_id, prompt, stack_json, plan_json, status, url, package_url, created_at FROM tasks WHERE app_id IS NOT NULL ORDER BY created_at DESC",
      )
      .all(),
  ) as unknown as AppRow[];

  return rows.map((row) => {
    let appName = "";
    try {
      appName = (JSON.parse(row.plan_json ?? "{}") as { app_name?: string }).app_name ?? "";
    } catch {
      appName = "";
    }
    let presetId = "";
    try {
      presetId = (JSON.parse(row.stack_json ?? "{}") as { preset_id?: string }).preset_id ?? "";
    } catch {
      presetId = "";
    }
    return {
      app_id: row.app_id,
      task_id: row.task_id,
      app_name: appName || row.app_id,
      prompt: row.prompt,
      preset_id: presetId,
      status: row.status,
      url: row.url,
      package_url: row.package_url,
      created_at: row.created_at,
    };
  });
}
