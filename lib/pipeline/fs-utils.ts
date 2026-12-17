import fs from "node:fs";
import path from "node:path";
import { appDir, planPath, resolveInside } from "../paths";
import type { GeneratedFile, Plan, TechStack } from "../types";

export function resetProject(appId: string): void {
  fs.rmSync(appDir(appId), { recursive: true, force: true });
  fs.mkdirSync(appDir(appId), { recursive: true });
}

export function writeProject(appId: string, files: GeneratedFile[], plan: Plan): void {
  const root = appDir(appId);
  fs.mkdirSync(root, { recursive: true });
  for (const file of files) {
    const abs = resolveInside(root, file.path);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, file.content, "utf8");
  }
  fs.writeFileSync(planPath(appId), JSON.stringify(plan, null, 2), "utf8");
}

export function writeMeta(appId: string, stack: TechStack): void {
  fs.writeFileSync(
    path.join(appDir(appId), "app.meta.json"),
    JSON.stringify({ stack }, null, 2),
    "utf8",
  );
}

export function readMeta(appId: string): TechStack | null {
  const file = path.join(appDir(appId), "app.meta.json");
  if (!fs.existsSync(file)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as { stack?: TechStack };
    return parsed.stack ?? null;
  } catch {
    return null;
  }
}

export function listProjectFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string, rel: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(path.join(dir, entry.name), childRel);
      } else if (entry.isFile()) {
        out.push(childRel);
      }
    }
  };
  if (fs.existsSync(root)) walk(root, "");
  return out;
}

export function rewriteHtmlFile(file: string, appId: string): void {
  if (!fs.existsSync(file)) return;
  const html = fs.readFileSync(file, "utf8");
  const prefix = `/apps/${appId}/`;
  const rewritten = html.replace(
    /(\s(?:src|href)=["'])([^"']+)(["'])/g,
    (match, attr: string, url: string, quote: string) => {
      if (/^(#|https?:|mailto:|tel:|data:|javascript:|\/\/)/i.test(url)) return match;
      if (url.startsWith("/apps/")) return match;
      if (url.startsWith("/")) return `${attr}${prefix}${url.slice(1)}${quote}`;
      if (url.startsWith("./")) return `${attr}${prefix}${url.slice(2)}${quote}`;
      if (url.startsWith("../")) return match;
      return `${attr}${prefix}${url}${quote}`;
    },
  );
  if (rewritten !== html) fs.writeFileSync(file, rewritten, "utf8");
}

export function rewriteProjectHtml(appId: string, plan: Plan): void {
  const root = appDir(appId);
  for (const page of plan.pages) {
    if (typeof page.file === "string" && page.file.endsWith(".html")) {
      rewriteHtmlFile(resolveInside(root, page.file), appId);
    }
  }
}
