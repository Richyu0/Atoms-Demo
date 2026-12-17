import { spawn, type ChildProcess } from "node:child_process";
import net from "node:net";
import { appDir } from "../paths";
import type { TechStack } from "../types";
import { summarize } from "../util";

interface ProcEntry {
  child: ChildProcess;
  port: number;
}

declare global {
  // eslint-disable-next-line no-var
  var __procs: Map<string, ProcEntry> | undefined;
  // eslint-disable-next-line no-var
  var __deployLocks: Map<string, Promise<DeployResult>> | undefined;
}

function registry(): Map<string, ProcEntry> {
  if (!globalThis.__procs) globalThis.__procs = new Map();
  return globalThis.__procs;
}

function locks(): Map<string, Promise<DeployResult>> {
  if (!globalThis.__deployLocks) globalThis.__deployLocks = new Map();
  return globalThis.__deployLocks;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      server.close(() => resolve(port));
    });
  });
}

export function getProcess(appId: string): ProcEntry | undefined {
  return registry().get(appId);
}

export function stopProcess(appId: string): void {
  const entry = registry().get(appId);
  if (!entry) return;
  const pid = entry.child.pid;
  try {
    if (process.platform === "win32" && pid) {
      spawn("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true });
    } else {
      entry.child.kill("SIGTERM");
    }
  } catch {
    // 进程可能已退出
  }
  registry().delete(appId);
}

export interface DeployResult {
  ok: boolean;
  baseUrl: string;
  port?: number;
  error: string;
}

export function ensureDeployed(
  appId: string,
  stack: TechStack,
  timeoutMs: number,
): Promise<DeployResult> {
  const baseUrl = `/apps/${appId}`;
  if (stack.serve_mode !== "node_process") {
    return Promise.resolve({ ok: true, baseUrl, error: "" });
  }
  const existing = getProcess(appId);
  if (existing) {
    return Promise.resolve({ ok: true, baseUrl, port: existing.port, error: "" });
  }
  const inflight = locks().get(appId);
  if (inflight) return inflight;
  const task = deployApp(appId, stack, timeoutMs).finally(() => {
    locks().delete(appId);
  });
  locks().set(appId, task);
  return task;
}

export async function deployApp(
  appId: string,
  stack: TechStack,
  timeoutMs: number,
): Promise<DeployResult> {
  const baseUrl = `/apps/${appId}`;
  if (stack.serve_mode !== "node_process") {
    return { ok: true, baseUrl, error: "" };
  }

  stopProcess(appId);
  const port = await freePort();
  const root = appDir(appId);
  const child = spawn("node", [stack.server_entry], {
    cwd: root,
    windowsHide: true,
    env: { ...process.env, PORT: String(port), BASE_PATH: baseUrl },
    stdio: ["ignore", "pipe", "pipe"],
  });
  registry().set(appId, { child, port });

  let logs = "";
  child.stdout?.on("data", (chunk) => {
    logs += String(chunk);
  });
  child.stderr?.on("data", (chunk) => {
    logs += String(chunk);
  });

  const healthUrl = `http://127.0.0.1:${port}${baseUrl}/`;
  const deadline = Date.now() + Math.min(timeoutMs, 15_000);
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      stopProcess(appId);
      return { ok: false, baseUrl, error: `进程退出（code ${child.exitCode}）：${summarize(logs)}` };
    }
    try {
      const res = await fetch(healthUrl, { signal: AbortSignal.timeout(1500) });
      if (res.status === 200) return { ok: true, baseUrl, port, error: "" };
    } catch {
      // 尚未就绪，继续轮询
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  stopProcess(appId);
  return { ok: false, baseUrl, error: `健康检查超时：${summarize(logs)}` };
}
