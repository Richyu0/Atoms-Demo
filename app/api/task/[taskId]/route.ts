import { ensureSessionId } from "@/lib/session";
import { loadTask } from "@/lib/tasks";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ taskId: string }> },
) {
  await ensureSessionId();
  const { taskId } = await ctx.params;
  const task = loadTask(taskId);
  if (!task) return new Response("task not found", { status: 404 });
  return Response.json(task);
}
