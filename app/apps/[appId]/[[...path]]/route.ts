import fs from "node:fs";
import path from "node:path";
import { appDir, isValidAppId, resolveInside } from "@/lib/paths";
import { ensureDeployed, getProcess } from "@/lib/pipeline/deploy";
import { readMeta } from "@/lib/pipeline/fs-utils";

export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

function contentType(file: string): string {
  return TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream";
}

async function handle(req: Request, appId: string, segments: string[] | undefined) {
  if (!isValidAppId(appId)) return new Response("invalid app id", { status: 400 });
  const meta = readMeta(appId);
  if (!meta) return new Response("not found", { status: 404 });

  const rel = (segments ?? []).filter((s) => s.length > 0).join("/");

  if (meta.serve_mode === "node_process") {
    let proc = getProcess(appId);
    if (!proc) {
      const started = await ensureDeployed(appId, meta, 15_000);
      if (!started.ok) {
        return new Response(`应用启动失败：${started.error}`, { status: 503 });
      }
      proc = getProcess(appId);
    }
    if (!proc) return new Response("应用未运行", { status: 503 });
    const target = `http://127.0.0.1:${proc.port}/apps/${appId}/${rel}`;
    const headers = new Headers();
    const contentTypeHeader = req.headers.get("content-type");
    if (contentTypeHeader) headers.set("content-type", contentTypeHeader);
    const accept = req.headers.get("accept");
    if (accept) headers.set("accept", accept);

    const method = req.method.toUpperCase();
    const init: RequestInit & { duplex?: "half" } = { method, headers };
    if (method !== "GET" && method !== "HEAD") {
      init.body = req.body;
      init.duplex = "half";
    }
    try {
      const res = await fetch(target, init);
      return new Response(res.body, { status: res.status, headers: res.headers });
    } catch (err) {
      return new Response(`代理失败：${(err as Error).message}`, { status: 502 });
    }
  }

  const root =
    meta.output_dir && meta.output_dir !== "."
      ? resolveInside(appDir(appId), meta.output_dir)
      : appDir(appId);
  let fileRel = rel;
  if (!fileRel || fileRel.endsWith("/")) fileRel += "index.html";
  let abs = resolveInside(root, fileRel);
  if (!fs.existsSync(abs) && meta.serve_mode === "spa" && !path.extname(fileRel)) {
    fileRel = "index.html";
    abs = resolveInside(root, fileRel);
  }
  if (!fs.existsSync(abs)) return new Response("not found", { status: 404 });

  return new Response(fs.readFileSync(abs), {
    headers: { "content-type": contentType(abs) },
  });
}

type Ctx = { params: Promise<{ appId: string; path?: string[] }> };

export async function GET(req: Request, ctx: Ctx) {
  const { appId, path: segments } = await ctx.params;
  return handle(req, appId, segments);
}
export async function POST(req: Request, ctx: Ctx) {
  const { appId, path: segments } = await ctx.params;
  return handle(req, appId, segments);
}
export async function PUT(req: Request, ctx: Ctx) {
  const { appId, path: segments } = await ctx.params;
  return handle(req, appId, segments);
}
export async function DELETE(req: Request, ctx: Ctx) {
  const { appId, path: segments } = await ctx.params;
  return handle(req, appId, segments);
}
export async function PATCH(req: Request, ctx: Ctx) {
  const { appId, path: segments } = await ctx.params;
  return handle(req, appId, segments);
}
