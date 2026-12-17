export type ServeMode = "node_process" | "static" | "spa";
export type ProxyMode = "reverse_proxy" | "static_host";
export type Persistence = "sqlite" | "local_storage" | "none";
export type HttpMethod = "GET" | "POST" | "PUT" | "DELETE";
export type AbstractType = "string" | "number" | "boolean" | "date" | "json";

export interface TechStack {
  preset_id: string;
  language: string;
  framework: string;
  serve_mode: ServeMode;
  server_entry: string;
  build_command: string;
  output_dir: string;
  sqlite_path: string;
  proxy_mode: ProxyMode;
  base_path_config: string;
  package_manager: string;
}

export interface PageDef {
  path: string;
  file: string;
  title: string;
}

export interface ApiDef {
  method: HttpMethod;
  path: string;
  handler_file: string;
  req: Record<string, unknown>;
  res: Record<string, unknown>;
}

export interface ColumnDef {
  name: string;
  type: AbstractType;
  pk: boolean;
  nullable: boolean;
}

export interface TableDef {
  name: string;
  columns: ColumnDef[];
}

export interface SmokeCase {
  id: string;
  req: { method: string; path: string; body?: unknown };
  expect: { status: number; contains?: string };
}

export interface Plan {
  app_name: string;
  app_type: string;
  persistence: Persistence;
  pages: PageDef[];
  apis: ApiDef[];
  tables: TableDef[];
  smoke: SmokeCase[];
}

export interface GateIssue {
  gate: string;
  field: string;
  rule: string;
  value: unknown;
}

export interface GeneratedFile {
  path: string;
  content: string;
}

export type TaskStatus =
  | "queued"
  | "running"
  | "repairing"
  | "succeeded"
  | "failed"
  | "gate_failed"
  | "timeout";

export interface TaskRecord {
  task_id: string;
  session_id: string;
  prompt: string;
  status: TaskStatus;
  stage: string;
  repair_round: number;
  gate_attempts: Record<string, number>;
  app_id?: string;
  stack?: TechStack;
  plan?: Plan;
  port?: number;
  error?: string;
  url?: string;
  package_url?: string;
  created_at: number;
  updated_at: number;
}

export type SseEvent =
  | { event: "stage"; data: { stage: string; status: "started" | "finished" | "failed"; detail?: string } }
  | { event: "repair"; data: { round: number; max: number; reason: string } }
  | { event: "gate_retry"; data: { gate: string; attempt: number; max: number } }
  | { event: "success"; data: { url: string; package: string } }
  | { event: "failed"; data: { stage: string; reason: string; rounds: number } }
  | { event: "gate_failed"; data: GateIssue }
  | { event: "timeout"; data: { elapsed: number } }
  | { event: "message"; data: { role: "assistant"; content: string } }
  | { event: "status"; data: TaskRecord };
