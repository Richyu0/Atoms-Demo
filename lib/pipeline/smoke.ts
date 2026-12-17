import type { Plan } from "../types";

export interface SmokeResult {
  ok: boolean;
  failed?: { id: string; assertion: string };
  error: string;
}

export async function runSmoke(
  appId: string,
  plan: Plan,
  timeoutMs: number,
): Promise<SmokeResult> {
  const appPort = process.env.APP_PORT ?? "3000";
  const base = `http://127.0.0.1:${appPort}/apps/${appId}`;

  for (const testCase of plan.smoke) {
    const url = base + (testCase.req.path === "/" ? "" : testCase.req.path);
    const method = (testCase.req.method || "GET").toUpperCase();
    const hasBody =
      testCase.req.body !== undefined && method !== "GET" && method !== "HEAD";
    try {
      const res = await fetch(url, {
        method,
        headers: hasBody ? { "content-type": "application/json" } : undefined,
        body: hasBody ? JSON.stringify(testCase.req.body) : undefined,
        signal: AbortSignal.timeout(Math.min(timeoutMs, 5000)),
      });
      if (res.status !== testCase.expect.status) {
        return {
          ok: false,
          failed: { id: testCase.id, assertion: `期望状态 ${testCase.expect.status}，实际 ${res.status}` },
          error: `冒烟用例 ${testCase.id} 失败：期望状态 ${testCase.expect.status}，实际 ${res.status}`,
        };
      }
      if (testCase.expect.contains) {
        const text = await res.text();
        if (!text.includes(testCase.expect.contains)) {
          return {
            ok: false,
            failed: { id: testCase.id, assertion: `响应不包含 "${testCase.expect.contains}"` },
            error: `冒烟用例 ${testCase.id} 失败：响应不包含 "${testCase.expect.contains}"`,
          };
        }
      }
    } catch (err) {
      return {
        ok: false,
        failed: { id: testCase.id, assertion: `请求异常：${(err as Error).message}` },
        error: `冒烟用例 ${testCase.id} 请求异常：${(err as Error).message}`,
      };
    }
  }
  return { ok: true, error: "" };
}
