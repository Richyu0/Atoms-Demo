import { rotateSessionId } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function POST() {
  const id = await rotateSessionId();
  return Response.json({ session_id: id });
}
