"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

type Status =
  | "queued"
  | "running"
  | "repairing"
  | "succeeded"
  | "failed"
  | "gate_failed"
  | "timeout";

interface StageItem {
  stage: string;
  status: "started" | "finished" | "failed";
  detail?: string;
}

interface HistoryItem {
  taskId: string;
  prompt: string;
  status: Status;
  stage?: string;
  url?: string;
  packageUrl?: string;
  error?: string;
}

interface LiveItem {
  taskId: string;
  prompt: string;
  status: Status | "streaming";
  stages: StageItem[];
  repair?: { round: number; max: number };
  url?: string;
  packageUrl?: string;
  error?: string;
}

const STAGE_LABEL: Record<string, string> = {
  queued: "排队",
  parse: "解析需求",
  stack: "技术决策",
  plan: "生成 plan",
  code: "生成代码",
  build: "构建",
  deploy: "部署",
  smoke: "冒烟测试",
  repair: "自动修复",
  gate: "门禁",
  done: "完成",
};

const EXAMPLES = [
  "做一个待办清单，可以添加、勾选完成和删除条目",
  "做一个纯静态的计算器页面，支持加减乘除和清零",
  "做一个留言板，用 SQLite 存储留言并展示列表",
];

function stageLabel(stage: string): string {
  return STAGE_LABEL[stage] ?? stage;
}

function ResultCard({ url, packageUrl }: { url: string; packageUrl: string }) {
  return (
    <div className="card result">
      <div className="card-title">部署成功</div>
      <a className="link" href={url} target="_blank" rel="noreferrer">
        {url}
      </a>
      <div className="actions">
        <button
          className="btn"
          onClick={() => void navigator.clipboard.writeText(window.location.origin + url)}
        >
          复制链接
        </button>
        <a className="btn" href={url} target="_blank" rel="noreferrer">
          新窗口打开
        </a>
        <a className="btn" href={packageUrl}>
          下载部署包
        </a>
      </div>
      <iframe className="preview" src={url} title="应用预览" />
    </div>
  );
}

function FailureCard({
  error,
  prompt,
  onRegenerate,
}: {
  error: string;
  prompt: string;
  onRegenerate: (prompt: string) => void;
}) {
  return (
    <div className="card error">
      <div className="card-title">生成失败</div>
      <pre className="error-text">{error}</pre>
      <button className="btn" onClick={() => onRegenerate(prompt)}>
        重新生成
      </button>
    </div>
  );
}

function Progress({
  stages,
  repair,
}: {
  stages: StageItem[];
  repair?: { round: number; max: number };
}) {
  return (
    <div className="progress">
      {stages.map((item, index) => (
        <div key={`${item.stage}-${index}`} className={`stage ${item.status}`}>
          <span className="dot" />
          <span>{stageLabel(item.stage)}</span>
          {item.detail && <span className="stage-detail">{item.detail}</span>}
        </div>
      ))}
      {repair && (
        <div className="repair">
          自动修复中（第 {repair.round}/{repair.max} 轮）
        </div>
      )}
    </div>
  );
}

export default function Home() {
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [live, setLive] = useState<LiveItem | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const esRef = useRef<EventSource | null>(null);

  const openStream = useCallback((taskId: string, prompt: string) => {
    esRef.current?.close();
    const es = new EventSource(`/api/stream/${taskId}`);
    esRef.current = es;
    let done = false;

    const finish = (patch: Partial<LiveItem>) => {
      if (done) return;
      done = true;
      es.close();
      setBusy(false);
      setLive((prev) => (prev ? { ...prev, ...patch } : prev));
    };

    es.addEventListener("status", (ev) => {
      const rec = JSON.parse((ev as MessageEvent).data) as {
        status: Status;
        url?: string;
        package_url?: string;
        error?: string;
      };
      if (rec.status === "succeeded") {
        finish({ status: "succeeded", url: rec.url, packageUrl: rec.package_url });
      } else if (
        rec.status === "failed" ||
        rec.status === "gate_failed" ||
        rec.status === "timeout"
      ) {
        finish({ status: rec.status, error: rec.error });
      }
    });
    es.addEventListener("stage", (ev) => {
      const data = JSON.parse((ev as MessageEvent).data) as StageItem;
      setLive((prev) => (prev ? { ...prev, stages: [...prev.stages, data] } : prev));
    });
    es.addEventListener("repair", (ev) => {
      const data = JSON.parse((ev as MessageEvent).data) as { round: number; max: number };
      setLive((prev) => (prev ? { ...prev, status: "repairing", repair: data } : prev));
    });
    es.addEventListener("gate_retry", (ev) => {
      const data = JSON.parse((ev as MessageEvent).data) as {
        gate: string;
        attempt: number;
        max: number;
      };
      setLive((prev) =>
        prev
          ? {
              ...prev,
              stages: [
                ...prev.stages,
                {
                  stage: `门禁 ${data.gate} 重试`,
                  status: "started",
                  detail: `${data.attempt}/${data.max}`,
                },
              ],
            }
          : prev,
      );
    });
    es.addEventListener("success", (ev) => {
      const data = JSON.parse((ev as MessageEvent).data) as { url: string; package: string };
      finish({ status: "succeeded", url: data.url, packageUrl: data.package });
    });
    es.addEventListener("failed", (ev) => {
      const data = JSON.parse((ev as MessageEvent).data) as { reason: string };
      finish({ status: "failed", error: data.reason });
    });
    es.addEventListener("gate_failed", (ev) => {
      const data = JSON.parse((ev as MessageEvent).data) as {
        gate: string;
        field: string;
        rule: string;
      };
      finish({ status: "gate_failed", error: `${data.gate} ${data.field}: ${data.rule}` });
    });
    es.addEventListener("timeout", () => finish({ status: "timeout", error: "流水线超时" }));
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/session")
      .then((res) => res.json())
      .then((data: { tasks?: Array<Record<string, unknown>> }) => {
        if (cancelled) return;
        const items: HistoryItem[] = (data.tasks ?? []).map((t) => ({
          taskId: String(t.task_id),
          prompt: String(t.prompt),
          status: t.status as Status,
          stage: (t.stage as string | undefined) ?? undefined,
          url: (t.url as string | undefined) ?? undefined,
          packageUrl: (t.package_url as string | undefined) ?? undefined,
          error: (t.error as string | undefined) ?? undefined,
        }));
        setHistory(items);
        const running = items
          .filter((i) => i.status === "queued" || i.status === "running" || i.status === "repairing")
          .at(-1);
        if (running) {
          setBusy(true);
          setLive({ taskId: running.taskId, prompt: running.prompt, status: "streaming", stages: [] });
          openStream(running.taskId, running.prompt);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [openStream]);

  const send = async () => {
    const prompt = input.trim();
    if (!prompt) return;
    if (prompt.length < 20 || prompt.length > 2000) {
      window.alert("描述长度需在 20-2000 字符之间");
      return;
    }
    setBusy(true);
    setInput("");
    setLive({ taskId: "", prompt, status: "streaming", stages: [] });
    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        window.alert(data.error ?? "生成请求失败");
        setBusy(false);
        setLive(null);
        return;
      }
      const data = (await res.json()) as { task_id: string };
      setLive((prev) => (prev ? { ...prev, taskId: data.task_id } : prev));
      openStream(data.task_id, prompt);
    } catch {
      window.alert("网络错误");
      setBusy(false);
      setLive(null);
    }
  };

  const newConversation = async () => {
    const hasContent = Boolean(live) || history.length > 0;
    if (
      hasContent &&
      !window.confirm("开始新对话？当前界面的对话将被清空，正在进行的生成会被放弃。")
    ) {
      return;
    }
    esRef.current?.close();
    esRef.current = null;
    try {
      await fetch("/api/session/new", { method: "POST" });
    } catch {
      // 忽略网络错误，前端仍然清空
    }
    setHistory([]);
    setLive(null);
    setInput("");
    setBusy(false);
  };

  return (
    <main className="chat">
      <header className="chat-head">
        <div className="head-row">
          <div>
            <h1>应用生成智能体</h1>
            <p>描述你想要的应用，我会生成、构建、部署并返回访问链接。</p>
          </div>
          <div className="head-actions">
            <Link className="btn" href="/records">
              应用记录
            </Link>
            <button className="btn" onClick={() => void newConversation()}>
              新对话
            </button>
          </div>
        </div>
      </header>

      <section className="messages">
        {history.map((item) => (
          <div className="turn" key={item.taskId}>
            <div className="bubble user">{item.prompt}</div>
            {item.status === "succeeded" && item.url && item.packageUrl ? (
              <ResultCard url={item.url} packageUrl={item.packageUrl} />
            ) : item.status === "failed" ||
              item.status === "gate_failed" ||
              item.status === "timeout" ? (
              <FailureCard
                error={item.error ?? "未知错误"}
                prompt={item.prompt}
                onRegenerate={setInput}
              />
            ) : (
              <div className="bubble assistant muted">
                状态：{stageLabel(item.stage ?? item.status)}
              </div>
            )}
          </div>
        ))}

        {live && (
          <div className="turn">
            <div className="bubble user">{live.prompt}</div>
            {live.status === "succeeded" && live.url && live.packageUrl ? (
              <ResultCard url={live.url} packageUrl={live.packageUrl} />
            ) : live.status === "failed" ||
              live.status === "gate_failed" ||
              live.status === "timeout" ? (
              <FailureCard
                error={live.error ?? "未知错误"}
                prompt={live.prompt}
                onRegenerate={setInput}
              />
            ) : (
              <div className="bubble assistant">
                <div className="generating">正在生成…</div>
                <Progress stages={live.stages} repair={live.repair} />
              </div>
            )}
          </div>
        )}
      </section>

      <footer className="composer">
        {!busy && (
          <div className="examples">
            {EXAMPLES.map((example) => (
              <button key={example} className="chip" onClick={() => setInput(example)}>
                {example}
              </button>
            ))}
          </div>
        )}
        <textarea
          className="input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
          placeholder={
            busy ? "生成中，请稍候…" : "描述你的应用（20-2000 字符）。回车发送，Shift+Enter 换行"
          }
          disabled={busy}
          rows={3}
        />
        <div className="composer-row">
          <span className="hint">{input.length}/2000</span>
          <button
            className="btn primary"
            onClick={() => void send()}
            disabled={busy || input.trim().length === 0}
          >
            发送
          </button>
        </div>
      </footer>
    </main>
  );
}
