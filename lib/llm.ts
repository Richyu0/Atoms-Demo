import { loadConfig } from "./config";
import { mockCode, mockParse, mockPlan } from "./mock";
import type { GeneratedFile, Plan, TechStack } from "./types";

export interface ParseResult {
  app_type: string;
  features: string[];
  stack_hint: string | null;
  ambiguous: boolean;
  clarification: string | null;
}

function endpoint(baseUrl: string): string {
  const base = baseUrl.replace(/\/+$/, "");
  return /\/v1$/.test(base) ? `${base}/chat/completions` : `${base}/v1/chat/completions`;
}

async function chat(
  system: string,
  user: string,
  model: string,
  maxTokens: number,
  timeoutMs: number,
): Promise<string> {
  const config = loadConfig();
  if (config.mock) throw new Error("mock 模式不应发起网络请求");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(endpoint(config.baseUrl), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: maxTokens,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`LLM 请求失败 ${res.status}: ${text.slice(0, 400)}`);
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: unknown } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== "string") {
      throw new Error("LLM 返回缺少 choices[0].message.content");
    }
    return content;
  } finally {
    clearTimeout(timer);
  }
}

export function extractJson(text: string): unknown {
  let s = text.trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  const start = s.indexOf("{");
  const end = s.lastIndexOf("}");
  if (start >= 0 && end > start) s = s.slice(start, end + 1);
  s = s.replace(/,\s*([}\]])/g, "$1");
  return JSON.parse(s);
}

const PARSE_SYSTEM = `你是应用需求分析师。只输出 JSON，不要解释，不要 markdown 代码块。
输出结构：
{"app_type": string, "features": string[], "stack_hint": string|null, "ambiguous": boolean, "clarification": string|null}
- ambiguous 为 true 时，clarification 给出一次简短的澄清问题。
- stack_hint 只能取 "static-html" | "vite-react-static" | "node-express-localstorage" | "node-express-sqlite" | null。`;

export async function parsePrompt(prompt: string): Promise<ParseResult> {
  const config = loadConfig();
  if (config.mock) return mockParse();

  const raw = await chat(PARSE_SYSTEM, `用户需求：${prompt}`, config.parseModel, 600, 30_000);
  try {
    const parsed = extractJson(raw) as Record<string, unknown>;
    return {
      app_type: typeof parsed.app_type === "string" ? parsed.app_type : "轻量应用",
      features: Array.isArray(parsed.features) ? parsed.features.map(String) : [],
      stack_hint: typeof parsed.stack_hint === "string" ? parsed.stack_hint : null,
      ambiguous: parsed.ambiguous === true,
      clarification: typeof parsed.clarification === "string" ? parsed.clarification : null,
    };
  } catch {
    return { app_type: "轻量应用", features: [], stack_hint: null, ambiguous: false, clarification: null };
  }
}

const PLAN_SYSTEM = `你是应用架构师。只输出 JSON，不要解释，不要 markdown 代码块。
输出结构：
{"app_name": string, "app_type": string, "persistence": "sqlite"|"local_storage"|"none",
 "pages":[{"path": string, "file": string, "title": string}],
 "apis":[{"method":"GET"|"POST"|"PUT"|"DELETE", "path": string, "handler_file": string, "req": object, "res": object}],
 "tables":[{"name": string, "columns":[{"name": string, "type":"string"|"number"|"boolean"|"date"|"json", "pk": boolean, "nullable": boolean}]}],
 "smoke":[{"id": string, "req":{"method": string, "path": string, "body": object}, "expect":{"status": number, "contains": string}}]}
硬性约束：
- serve_mode 为 static/spa 时 apis 可为空；为 node_process 时 apis 必须非空。
- persistence 为 sqlite 时 tables 必须非空，每张表恰好一个 pk 列。
- smoke 至少一条，expect.status 为数字，断言必须可机器执行。
- 所有 file 与 handler_file 都是项目内相对路径，禁止 .. 与绝对路径。`;

export async function generatePlan(
  prompt: string,
  stack: TechStack,
  feedback: string[],
): Promise<unknown> {
  const config = loadConfig();
  if (config.mock) return mockPlan(stack);

  const feedbackBlock =
    feedback.length > 0 ? `\n上次输出未通过门禁，必须修正以下问题：\n${feedback.join("\n")}` : "";
  const user = `技术栈：${JSON.stringify(stack)}\n用户需求：${prompt}${feedbackBlock}`;
  const raw = await chat(PLAN_SYSTEM, user, config.codeModel, 4000, 120_000);
  return extractJson(raw);
}

const CODE_SYSTEM = `你是全栈工程师。只输出 JSON，不要解释，不要 markdown 代码块。
输出结构：{"files":[{"path": string, "content": string}]}
规则：
- path 为项目内相对路径，禁止 .. 与绝对路径。
- node_process：必须包含 server/index.js；读取 process.env.BASE_PATH 作为子路径前缀；读取 process.env.PORT 监听 127.0.0.1；前端请求使用 BASE_PATH 前缀。
- persistence 为 sqlite：使用 node:sqlite，开启 WAL，写入失败重试 3 次（间隔 100ms），数据库路径由 tech_stack.sqlite_path 指定。
- 静态应用：必须包含 index.html，资源使用相对路径。
- 必须包含 package.json，含合法 name 与 version。
- 只输出 plan 中声明的页面与接口，不要扩展范围。`;

export async function generateCode(
  prompt: string,
  stack: TechStack,
  plan: Plan,
  feedback: string[],
  previous?: GeneratedFile[],
): Promise<GeneratedFile[]> {
  const config = loadConfig();
  if (config.mock) return mockCode(stack, plan);

  const parts = [
    `技术栈：${JSON.stringify(stack)}`,
    `plan：${JSON.stringify(plan)}`,
    `用户需求：${prompt}`,
  ];
  if (previous && previous.length > 0) {
    parts.push(`上一次生成的文件：${JSON.stringify(previous)}`);
  }
  if (feedback.length > 0) {
    parts.push(`必须修复以下问题：\n${feedback.join("\n")}`);
  }
  const raw = await chat(CODE_SYSTEM, parts.join("\n\n"), config.codeModel, 16000, 180_000);
  const parsed = extractJson(raw) as { files?: unknown };
  return Array.isArray(parsed.files) ? (parsed.files as GeneratedFile[]) : [];
}

export async function fixCode(
  prompt: string,
  stack: TechStack,
  plan: Plan,
  previous: GeneratedFile[],
  errorSummary: string,
): Promise<GeneratedFile[]> {
  return generateCode(prompt, stack, plan, [errorSummary], previous);
}
