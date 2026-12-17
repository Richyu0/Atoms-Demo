import { ensureSessionId } from "@/lib/session";
import { isLive, loadTask, subscribe } from "@/lib/tasks";
import type { SseEvent } from "@/lib/types";

export const dynamic = "force-dynamic";

const TERMINAL = new Set(["succeeded", "failed", "gate_failed", "timeout"]);

export async function GET(
  req: Request,
  ctx: { params: Promise<{ taskId: string }> },
) {
  await ensureSessionId();
  const { taskId } = await ctx.params;
  const task = loadTask(taskId);
  if (!task) return new Response("task not found", { status: 404 });

  const encoder = new TextEncoder();
  let closed = false;
  let unsubscribe: () => void = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (ev: SseEvent) => {
        if (closed) return;
        controller.enqueue(
          encoder.encode(`event: ${ev.event}\ndata: ${JSON.stringify(ev.data)}\n\n`),
        );
      };
      const finish = () => {
        if (closed) return;
        closed = true;
        unsubscribe();
        try {
          controller.close();
        } catch {
          // 已关闭
        }
      };

      send({ event: "status", data: task });

      if (!isLive(taskId) || TERMINAL.has(task.status)) {
        finish();
        return;
      }

      unsubscribe = subscribe(taskId, (ev) => {
        send(ev);
        if (
          ev.event === "success" ||
          ev.event === "failed" ||
          ev.event === "gate_failed" ||
          ev.event === "timeout"
        ) {
          finish();
        }
      });
      req.signal.addEventListener("abort", finish);
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}
