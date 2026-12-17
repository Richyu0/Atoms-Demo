import { isSafeRelPath } from "./paths";
import type {
  AbstractType,
  GateIssue,
  GeneratedFile,
  HttpMethod,
  Plan,
  TechStack,
} from "./types";

const ABSTRACT_TYPES = new Set<string>(["string", "number", "boolean", "date", "json"]);
const METHODS = new Set<string>(["GET", "POST", "PUT", "DELETE"]);

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

export interface PlanValidation {
  plan: Plan | null;
  issues: GateIssue[];
}

export function validatePlan(raw: unknown, stack: TechStack): PlanValidation {
  const issues: GateIssue[] = [];

  if (!isObj(raw)) {
    issues.push({ gate: "G-S1", field: "plan", rule: "plan 必须是对象", value: typeof raw });
    return { plan: null, issues };
  }

  const stringFields = ["app_name", "app_type", "persistence"];
  const arrayFields = ["pages", "apis", "tables", "smoke"];
  for (const key of stringFields) {
    if (!isNonEmptyString(raw[key])) {
      issues.push({ gate: "G-S1", field: key, rule: `${key} 必须为非空字符串`, value: raw[key] });
    }
  }
  for (const key of arrayFields) {
    if (!Array.isArray(raw[key])) {
      issues.push({ gate: "G-S1", field: key, rule: `${key} 必须为数组`, value: raw[key] });
    }
  }
  if (issues.length > 0) return { plan: null, issues };

  const plan = raw as unknown as Plan;

  if (plan.pages.length === 0) {
    issues.push({ gate: "G-S2", field: "pages", rule: "pages 不能为空", value: plan.pages.length });
  }
  plan.pages.forEach((page, i) => {
    if (!isNonEmptyString(page?.file)) {
      issues.push({ gate: "G-S2", field: `pages[${i}].file`, rule: "page.file 必须为非空字符串", value: page?.file });
    }
  });

  const seenApi = new Set<string>();
  if (stack.serve_mode === "node_process" && plan.apis.length === 0) {
    issues.push({ gate: "G-S3", field: "apis", rule: "node_process 技术栈要求 apis 非空", value: 0 });
  }
  plan.apis.forEach((api, i) => {
    if (!METHODS.has(api?.method)) {
      issues.push({
        gate: "G-S3",
        field: `apis[${i}].method`,
        rule: "method 必须为 GET/POST/PUT/DELETE",
        value: api?.method,
      });
    }
    if (!isNonEmptyString(api?.path)) {
      issues.push({ gate: "G-S3", field: `apis[${i}].path`, rule: "path 必须为非空字符串", value: api?.path });
    }
    const key = `${api?.method} ${api?.path}`;
    if (seenApi.has(key)) {
      issues.push({ gate: "G-S3", field: `apis[${i}]`, rule: "(method, path) 必须唯一", value: key });
    }
    seenApi.add(key);
  });

  const expectsSqlite = plan.persistence === "sqlite";
  const stackHasSqlite = stack.sqlite_path.length > 0;
  if (expectsSqlite !== stackHasSqlite) {
    issues.push({
      gate: "G-S4",
      field: "persistence",
      rule: "persistence 必须与 tech_stack.sqlite_path 一致",
      value: plan.persistence,
    });
  }
  if (expectsSqlite) {
    if (plan.tables.length === 0) {
      issues.push({ gate: "G-S4", field: "tables", rule: "persistence=sqlite 时 tables 不能为空", value: 0 });
    }
    plan.tables.forEach((table, i) => {
      if (!isNonEmptyString(table?.name)) {
        issues.push({ gate: "G-S4", field: `tables[${i}].name`, rule: "表名必须为非空字符串", value: table?.name });
      }
      const cols = Array.isArray(table?.columns) ? table.columns : [];
      if (cols.length === 0) {
        issues.push({ gate: "G-S4", field: `tables[${i}].columns`, rule: "每张表至少一列", value: 0 });
      }
      const pkCount = cols.filter((c) => c?.pk === true).length;
      if (pkCount !== 1) {
        issues.push({ gate: "G-S4", field: `tables[${i}].columns`, rule: "每张表必须恰好一个主键列", value: pkCount });
      }
      cols.forEach((col, j) => {
        if (!ABSTRACT_TYPES.has(col?.type as AbstractType)) {
          issues.push({
            gate: "G-S4",
            field: `tables[${i}].columns[${j}].type`,
            rule: "type 必须为 string/number/boolean/date/json",
            value: col?.type,
          });
        }
      });
    });
  }

  if (plan.smoke.length === 0) {
    issues.push({ gate: "G-S5", field: "smoke", rule: "smoke 不能为空", value: 0 });
  }
  plan.smoke.forEach((c, i) => {
    if (!isNonEmptyString(c?.id)) {
      issues.push({ gate: "G-S5", field: `smoke[${i}].id`, rule: "id 必须为非空字符串", value: c?.id });
    }
    if (!isNonEmptyString(c?.req?.method) || !isNonEmptyString(c?.req?.path)) {
      issues.push({ gate: "G-S5", field: `smoke[${i}].req`, rule: "req.method 与 req.path 必须为非空字符串", value: c?.req });
    }
    if (typeof c?.expect?.status !== "number") {
      issues.push({ gate: "G-S5", field: `smoke[${i}].expect.status`, rule: "expect.status 必须为数字", value: c?.expect?.status });
    }
  });

  plan.pages.forEach((page, i) => {
    if (!isSafeRelPath(page?.file)) {
      issues.push({ gate: "G-S6", field: `pages[${i}].file`, rule: "页面路径必须为项目内相对路径", value: page?.file });
    }
  });
  plan.apis.forEach((api, i) => {
    if (!isSafeRelPath(api?.handler_file)) {
      issues.push({
        gate: "G-S6",
        field: `apis[${i}].handler_file`,
        rule: "处理器路径必须为项目内相对路径",
        value: api?.handler_file,
      });
    }
  });

  return { plan: issues.length === 0 ? plan : null, issues };
}

export function validateCode(
  files: unknown,
  stack: TechStack,
  plan: Plan,
): GateIssue[] {
  const issues: GateIssue[] = [];
  if (!Array.isArray(files) || files.length === 0) {
    return [{ gate: "G-5", field: "files", rule: "files 必须为非空数组", value: files }];
  }

  const byPath = new Map<string, string>();
  for (const file of files as GeneratedFile[]) {
    if (!isObj(file) || !isNonEmptyString(file.path) || typeof file.content !== "string") {
      issues.push({ gate: "G-5", field: "files[]", rule: "每个文件需包含 path 与 content", value: file?.path });
      continue;
    }
    if (!isSafeRelPath(file.path)) {
      issues.push({ gate: "G-5", field: "files[].path", rule: "路径必须为项目内相对路径", value: file.path });
      continue;
    }
    if (byPath.has(file.path)) {
      issues.push({ gate: "G-5", field: "files[].path", rule: "路径不能重复", value: file.path });
      continue;
    }
    byPath.set(file.path, file.content);
  }

  if (stack.serve_mode === "node_process" && !byPath.has(stack.server_entry)) {
    issues.push({ gate: "G-5", field: "server_entry", rule: "缺少服务入口文件", value: stack.server_entry });
  }
  if (stack.serve_mode !== "node_process" && !byPath.has("index.html")) {
    issues.push({ gate: "G-5", field: "index.html", rule: "静态应用必须包含 index.html", value: null });
  }

  for (const page of plan.pages) {
    if (!byPath.has(page.file)) {
      issues.push({ gate: "G-5", field: "pages[].file", rule: "plan 引用的页面文件不存在", value: page.file });
    }
  }
  for (const api of plan.apis) {
    if (!byPath.has(api.handler_file)) {
      issues.push({ gate: "G-5", field: "apis[].handler_file", rule: "plan 引用的处理器文件不存在", value: api.handler_file });
    }
  }

  const pkg = byPath.get("package.json");
  if (pkg !== undefined) {
    try {
      const parsed = JSON.parse(pkg) as Record<string, unknown>;
      if (!isNonEmptyString(parsed.name) || !isNonEmptyString(parsed.version)) {
        issues.push({ gate: "G-5", field: "package.json", rule: "package.json 需包含 name 与 version", value: null });
      }
    } catch {
      issues.push({ gate: "G-5", field: "package.json", rule: "不是合法 JSON", value: null });
    }
  } else if (stack.serve_mode === "node_process") {
    issues.push({ gate: "G-5", field: "package.json", rule: "node_process 技术栈必须包含 package.json", value: null });
  }

  return issues;
}

export function formatIssues(issues: GateIssue[]): string {
  return issues
    .map((i) => `${i.gate} ${i.field}: ${i.rule}（实际值：${JSON.stringify(i.value)}）`)
    .join("\n");
}
