import crypto from "node:crypto";
import { fixCode, generateCode, generatePlan, parsePrompt } from "../llm";
import { formatIssues, validateCode, validatePlan } from "../gates";
import { appUrl, downloadUrl } from "../paths";
import { selectStack } from "../stack";
import * as tasks from "../tasks";
import type { GateIssue, GeneratedFile, Plan, TechStack } from "../types";
import { buildApp } from "./build";
import { deployApp, stopProcess } from "./deploy";
import { resetProject, rewriteProjectHtml, writeMeta, writeProject } from "./fs-utils";
import { runSmoke } from "./smoke";

const MAX_REPAIR = 3;
const MAX_GATE_RETRY = 2;
const OVERALL_TIMEOUT_MS = 18 * 60 * 1000;

class TimeoutError extends Error {}

function emitStage(
  taskId: string,
  stage: string,
  status: "started" | "finished" | "failed",
  detail?: string,
): void {
  tasks.updateTask(taskId, { stage });
  tasks.emit(taskId, { event: "stage", data: { stage, status, detail } });
}

function withDeadline<T>(promise: Promise<T>, deadline: number, stage: string): Promise<T> {
  const remain = deadline - Date.now();
  if (remain <= 0) return Promise.reject(new TimeoutError(`阶段 ${stage} 超时`));
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TimeoutError(`阶段 ${stage} 超时`)), remain);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

async function planWithGate(
  taskId: string,
  prompt: string,
  stack: TechStack,
  deadline: number,
): Promise<{ plan?: Plan; issue?: GateIssue }> {
  let feedback: string[] = [];
  for (let attempt = 0; attempt <= MAX_GATE_RETRY; attempt += 1) {
    if (attempt > 0) {
      tasks.emit(taskId, {
        event: "gate_retry",
        data: { gate: "G-SKILL", attempt, max: MAX_GATE_RETRY },
      });
    }
    const raw = await withDeadline(generatePlan(prompt, stack, feedback), deadline, "plan").catch(
      (err: Error) => {
        feedback = [`上次输出无法解析：${err.message}。请只输出合法 JSON。`];
        return null;
      },
    );
    if (raw === null) {
      if (attempt === MAX_GATE_RETRY) {
        return {
          issue: {
            gate: "G-SKILL",
            field: "plan",
            rule: "plan 生成失败或 JSON 无法解析",
            value: feedback[0],
          },
        };
      }
      continue;
    }
    const { plan, issues } = validatePlan(raw, stack);
    if (plan) return { plan };
    feedback = issues.map((i) => `${i.field}: ${i.rule}（实际：${JSON.stringify(i.value)}）`);
    if (attempt === MAX_GATE_RETRY) return { issue: issues[0] };
  }
  return {};
}

async function codeWithGate(
  taskId: string,
  prompt: string,
  stack: TechStack,
  plan: Plan,
  deadline: number,
): Promise<{ files?: GeneratedFile[]; issue?: GateIssue }> {
  let feedback: string[] = [];
  for (let attempt = 0; attempt <= MAX_GATE_RETRY; attempt += 1) {
    if (attempt > 0) {
      tasks.emit(taskId, {
        event: "gate_retry",
        data: { gate: "G-5", attempt, max: MAX_GATE_RETRY },
      });
    }
    const files = await withDeadline(
      generateCode(prompt, stack, plan, feedback),
      deadline,
      "code",
    ).catch((err: Error) => {
      feedback = [`上次输出无法解析：${err.message}。请只输出合法 JSON。`];
      return null;
    });
    if (files === null) {
      if (attempt === MAX_GATE_RETRY) {
        return {
          issue: {
            gate: "G-5",
            field: "files",
            rule: "代码生成失败或 JSON 无法解析",
            value: feedback[0],
          },
        };
      }
      continue;
    }
    const issues = validateCode(files, stack, plan);
    if (issues.length === 0) return { files };
    feedback = issues.map((i) => `${i.field}: ${i.rule}（实际：${JSON.stringify(i.value)}）`);
    if (attempt === MAX_GATE_RETRY) return { issue: issues[0] };
  }
  return {};
}

interface AttemptResult {
  ok: boolean;
  stage: string;
  error: string;
}

async function attempt(
  taskId: string,
  appId: string,
  stack: TechStack,
  plan: Plan,
  deadline: number,
): Promise<AttemptResult> {
  emitStage(taskId, "build", "started");
  const build = await buildApp(appId, stack, Math.min(60_000, Math.max(1000, deadline - Date.now())));
  if (!build.ok) {
    emitStage(taskId, "build", "failed", build.error);
    return { ok: false, stage: "build", error: build.error };
  }
  emitStage(taskId, "build", "finished");

  emitStage(taskId, "deploy", "started");
  const dep = await deployApp(appId, stack, Math.min(60_000, Math.max(1000, deadline - Date.now())));
  if (!dep.ok) {
    emitStage(taskId, "deploy", "failed", dep.error);
    return { ok: false, stage: "deploy", error: dep.error };
  }
  tasks.updateTask(taskId, { port: dep.port });
  emitStage(taskId, "deploy", "finished", dep.port ? `端口 ${dep.port}` : "静态托管");

  emitStage(taskId, "smoke", "started");
  const smoke = await runSmoke(
    appId,
    plan,
    Math.min(30_000, Math.max(1000, deadline - Date.now())),
  );
  if (!smoke.ok) {
    emitStage(taskId, "smoke", "failed", smoke.error);
    return { ok: false, stage: "smoke", error: smoke.error };
  }
  emitStage(taskId, "smoke", "finished");
  return { ok: true, stage: "done", error: "" };
}

function finishGateFailed(taskId: string, issue: GateIssue): void {
  tasks.updateTask(taskId, {
    status: "gate_failed",
    stage: "gate",
    error: `${issue.gate} ${issue.field}: ${issue.rule}`,
  });
  tasks.emit(taskId, { event: "gate_failed", data: issue });
}

export async function runPipeline(taskId: string): Promise<void> {
  const started = Date.now();
  const deadline = started + OVERALL_TIMEOUT_MS;
  const task = tasks.getTask(taskId);
  if (!task) return;
  const prompt = task.prompt;

  try {
    tasks.updateTask(taskId, { status: "running", stage: "parse" });
    emitStage(taskId, "parse", "started");
    const parsed = await withDeadline(parsePrompt(prompt), deadline, "parse");
    emitStage(taskId, "parse", "finished", `类型：${parsed.app_type}`);

    emitStage(taskId, "stack", "started");
    const { stack, reason } = selectStack(prompt);
    tasks.updateTask(taskId, { stack });
    emitStage(taskId, "stack", "finished", `${stack.preset_id}（${reason}）`);

    emitStage(taskId, "plan", "started");
    const planResult = await planWithGate(taskId, prompt, stack, deadline);
    if (!planResult.plan) {
      finishGateFailed(taskId, planResult.issue!);
      return;
    }
    const plan = planResult.plan;
    tasks.updateTask(taskId, { plan });
    emitStage(taskId, "plan", "finished", plan.app_name);

    const appId = crypto.randomBytes(8).toString("hex");
    tasks.updateTask(taskId, { app_id: appId });
    resetProject(appId);
    writeMeta(appId, stack);

    emitStage(taskId, "code", "started");
    const codeResult = await codeWithGate(taskId, prompt, stack, plan, deadline);
    if (!codeResult.files) {
      finishGateFailed(taskId, codeResult.issue!);
      return;
    }
    let files = codeResult.files;
    writeProject(appId, files, plan);
    rewriteProjectHtml(appId, plan);
    emitStage(taskId, "code", "finished", `${files.length} 个文件`);

    let outcome = await attempt(taskId, appId, stack, plan, deadline);
    let round = 0;
    while (!outcome.ok && round < MAX_REPAIR) {
      round += 1;
      tasks.updateTask(taskId, { status: "repairing", repair_round: round });
      tasks.emit(taskId, {
        event: "repair",
        data: { round, max: MAX_REPAIR, reason: outcome.stage },
      });
      emitStage(taskId, "repair", "started", `第 ${round}/${MAX_REPAIR} 轮`);
      try {
        const fixed = await withDeadline(
          fixCode(prompt, stack, plan, files, outcome.error),
          deadline,
          "repair",
        );
        if (fixed.length > 0) {
          files = fixed;
          writeProject(appId, files, plan);
          rewriteProjectHtml(appId, plan);
        }
      } catch (err) {
        outcome = { ok: false, stage: "repair", error: (err as Error).message };
        emitStage(taskId, "repair", "failed", outcome.error);
        continue;
      }
      emitStage(taskId, "repair", "finished", `第 ${round} 轮修复完成`);
      outcome = await attempt(taskId, appId, stack, plan, deadline);
    }

    if (outcome.ok) {
      const url = appUrl(appId);
      const pkg = downloadUrl(appId);
      tasks.updateTask(taskId, {
        status: "succeeded",
        stage: "done",
        url,
        package_url: pkg,
        error: undefined,
      });
      tasks.emit(taskId, { event: "success", data: { url, package: pkg } });
      return;
    }

    stopProcess(appId);
    tasks.updateTask(taskId, {
      status: "failed",
      stage: outcome.stage,
      error: outcome.error,
    });
    tasks.emit(taskId, {
      event: "failed",
      data: { stage: outcome.stage, reason: outcome.error, rounds: MAX_REPAIR },
    });
  } catch (err) {
    const current = tasks.getTask(taskId);
    if (err instanceof TimeoutError) {
      tasks.updateTask(taskId, { status: "timeout", error: err.message });
      tasks.emit(taskId, { event: "timeout", data: { elapsed: Date.now() - started } });
      return;
    }
    const message = (err as Error).message || String(err);
    tasks.updateTask(taskId, { status: "failed", error: message });
    tasks.emit(taskId, {
      event: "failed",
      data: {
        stage: current?.stage ?? "unknown",
        reason: message,
        rounds: current?.repair_round ?? 0,
      },
    });
  }
}
