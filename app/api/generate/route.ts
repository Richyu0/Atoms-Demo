import crypto from "node:crypto";
import { appendMessage } from "@/lib/db";
import { runPipeline } from "@/lib/pipeline";
import { ensureSessionId } from "@/lib/session";
import { createTask, updateTask } from "@/lib/tasks";
import type { TaskRecord } from "@/lib/types";

export const dynamic = "force-dynamic";

const MIN_LEN = 20;
const MAX_LEN = 2000;
const BLOCKED = ["制作炸弹", "钓鱼网站", "木马病毒", "黑客工具", "phishing", "ransomware"];

export async function POST(req: Request) {
  const { id } = await ensureSessionId();

  let body: { prompt?: unknown };
  try {
    body = (await req.json()) as { prompt?: unknown };
  } catch {
    return Response.json({ error: "请求体必须为 JSON" }, { status: 400 });
  }

  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (prompt.length < MIN_LEN || prompt.length > MAX_LEN) {
    return Response.json(
      { error: `描述长度需在 ${MIN_LEN}-${MAX_LEN} 字符之间` },
      { status: 400 },
    );
  }

  const lower = prompt.toLowerCase();
  if (BLOCKED.some((word) => lower.includes(word.toLowerCase()))) {
    return Response.json({ error: "该描述不符合使用规范" }, { status: 400 });
  }

  const now = Date.now();
  const taskId = crypto.randomUUID();
  const record: TaskRecord = {
    task_id: taskId,
    session_id: id,
    prompt,
    status: "queued",
    stage: "queued",
    repair_round: 0,
    gate_attempts: {},
    created_at: now,
    updated_at: now,
  };
  createTask(record);
  appendMessage(id, "user", prompt, taskId);

  void runPipeline(taskId).catch((err) => {
    updateTask(taskId, { status: "failed", error: (err as Error).message });
  });

  return Response.json({ task_id: taskId });
}
