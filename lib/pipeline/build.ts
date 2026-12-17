import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { appDir, resolveInside } from "../paths";
import { rewriteHtmlFile } from "./fs-utils";
import type { TechStack } from "../types";
import { summarize } from "../util";

export interface CommandResult {
  code: number;
  stdout: string;
  stderr: string;
}

export function runCommand(
  command: string,
  cwd: string,
  timeoutMs: number,
  env?: Record<string, string>,
): Promise<CommandResult> {
  return new Promise((resolve) => {
    const child = spawn(command, {
      cwd,
      shell: true,
      windowsHide: true,
      env: { ...process.env, ...env },
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // 进程可能已退出
      }
    }, timeoutMs);
    child.stdout?.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr?.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr });
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: stderr + String(err) });
    });
  });
}

export interface BuildResult {
  ok: boolean;
  outputDir: string;
  error: string;
}

export async function buildApp(
  appId: string,
  stack: TechStack,
  timeoutMs: number,
): Promise<BuildResult> {
  const root = appDir(appId);
  const outDir =
    stack.output_dir && stack.output_dir !== "."
      ? resolveInside(root, stack.output_dir)
      : root;
  if (!stack.build_command.trim()) {
    if (!fs.existsSync(outDir)) {
      return { ok: false, outputDir: "", error: `产物目录不存在：${stack.output_dir}` };
    }
    if (stack.serve_mode !== "node_process") {
      rewriteHtmlFile(path.join(outDir, "index.html"), appId);
    }
    return { ok: true, outputDir: outDir, error: "" };
  }
  const res = await runCommand(stack.build_command, root, timeoutMs);
  if (res.code !== 0) {
    return { ok: false, outputDir: "", error: summarize(res.stdout + "\n" + res.stderr) };
  }
  if (!fs.existsSync(outDir)) {
    return { ok: false, outputDir: "", error: `构建成功但产物目录不存在：${stack.output_dir}` };
  }
  if (stack.serve_mode !== "node_process") {
    rewriteHtmlFile(path.join(outDir, "index.html"), appId);
  }
  return { ok: true, outputDir: outDir, error: "" };
}
