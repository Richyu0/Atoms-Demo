import Link from "next/link";
import { listAllApps } from "@/lib/tasks";

export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<string, string> = {
  succeeded: "已部署",
  failed: "失败",
  gate_failed: "门禁终止",
  timeout: "超时",
  running: "进行中",
  repairing: "修复中",
  queued: "排队",
};

export default function RecordsPage() {
  const apps = listAllApps();

  return (
    <main className="chat records">
      <header className="chat-head">
        <div className="head-row">
          <div>
            <h1>应用记录</h1>
            <p>生成过的应用都会留在这里，可随时打开链接或下载部署包。</p>
          </div>
          <Link className="btn" href="/">
            返回对话
          </Link>
        </div>
      </header>

      {apps.length === 0 ? (
        <p className="empty">还没有生成过应用。</p>
      ) : (
        <ul className="record-list">
          {apps.map((app) => (
            <li className="record" key={app.app_id}>
              <div className="record-main">
                <div className="record-title">{app.app_name}</div>
                <div className="record-meta">
                  <span>{app.preset_id || "未知栈"}</span>
                  <span>{new Date(app.created_at).toLocaleString("zh-CN")}</span>
                  <span className={`badge ${app.status}`}>
                    {STATUS_LABEL[app.status] ?? app.status}
                  </span>
                </div>
                <div className="record-prompt">{app.prompt}</div>
              </div>
              <div className="record-actions">
                {app.status === "succeeded" && app.url ? (
                  <>
                    <a className="btn primary" href={app.url} target="_blank" rel="noreferrer">
                      打开应用
                    </a>
                    <a className="btn" href={app.package_url ?? "#"}>
                      下载部署包
                    </a>
                  </>
                ) : (
                  <span className="muted">不可用</span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
