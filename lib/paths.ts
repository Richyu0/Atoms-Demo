import path from "node:path";

export const ROOT = process.cwd();
export const WORKSPACES_DIR = path.join(ROOT, "workspaces");
export const DATA_DIR = path.join(ROOT, "data");

const APP_ID_RE = /^[a-z0-9]{8,40}$/;

export function isValidAppId(id: string): boolean {
  return APP_ID_RE.test(id);
}

export function appDir(appId: string): string {
  if (!isValidAppId(appId)) throw new Error(`非法 app_id：${appId}`);
  return path.join(WORKSPACES_DIR, appId);
}

export function planPath(appId: string): string {
  return path.join(appDir(appId), "plan.json");
}

export function isSafeRelPath(p: unknown): p is string {
  if (typeof p !== "string" || p.length === 0) return false;
  if (path.isAbsolute(p)) return false;
  if (/^[a-zA-Z]:/.test(p)) return false;
  if (p.includes("\0")) return false;
  const norm = path.posix.normalize(p.replace(/\\/g, "/"));
  if (norm === "." || norm.startsWith("../") || norm.startsWith("/")) return false;
  return true;
}

export function resolveInside(root: string, rel: string): string {
  if (!isSafeRelPath(rel)) throw new Error(`不安全的路径：${rel}`);
  const base = path.resolve(root);
  const abs = path.resolve(base, rel);
  if (abs !== base && !abs.startsWith(base + path.sep)) {
    throw new Error(`路径越界：${rel}`);
  }
  return abs;
}

export function appUrl(appId: string): string {
  return `/apps/${appId}`;
}

export function downloadUrl(appId: string): string {
  return `/api/download/${appId}`;
}
