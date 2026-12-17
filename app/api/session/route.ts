import { listMessages } from "@/lib/db";
import { ensureSessionId } from "@/lib/session";
import { listTasks } from "@/lib/tasks";

export const dynamic = "force-dynamic";

export async function GET() {
  const { id } = await ensureSessionId();
  return Response.json({
    session_id: id,
    messages: listMessages(id),
    tasks: listTasks(id),
  });
}
