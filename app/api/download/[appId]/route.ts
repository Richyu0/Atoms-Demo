import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import archiver from "archiver";
import { appDir, isValidAppId } from "@/lib/paths";
import { listProjectFiles } from "@/lib/pipeline/fs-utils";
import { ensureSessionId } from "@/lib/session";

export const dynamic = "force-dynamic";

const EXCLUDED = ["node_modules", "data", ".git", "dist", "app.meta.json"];

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ appId: string }> },
) {
  await ensureSessionId();
  const { appId } = await ctx.params;
  if (!isValidAppId(appId)) return new Response("invalid app id", { status: 400 });

  const root = appDir(appId);
  if (!fs.existsSync(root)) return new Response("not found", { status: 404 });

  const files = listProjectFiles(root).filter(
    (rel) => !EXCLUDED.some((prefix) => rel === prefix || rel.startsWith(prefix + "/")),
  );

  const archive = archiver("zip", { zlib: { level: 9 } });
  archive.on("warning", () => {});
  archive.on("error", () => {});
  for (const rel of files) {
    archive.file(path.join(root, rel), { name: rel });
  }
  void archive.finalize();

  const web = Readable.toWeb(archive) as unknown as ReadableStream<Uint8Array>;
  return new Response(web, {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${appId}.zip"`,
      "cache-control": "no-store",
    },
  });
}
