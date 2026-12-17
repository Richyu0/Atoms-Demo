const BASE = process.env.BASE_URL_APP ?? "http://127.0.0.1:3000";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const prompt =
    process.argv[2] ?? "做一个纯静态的计算器页面，支持加减乘除和清零";
  const marker = process.argv[3] ?? "";

  const sessionRes = await fetch(`${BASE}/api/session`);
  const cookie = (sessionRes.headers.getSetCookie?.() ?? [])
    .map((c) => c.split(";")[0])
    .join("; ");

  const genRes = await fetch(`${BASE}/api/generate`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ prompt }),
  });
  if (!genRes.ok) {
    console.log("generate failed:", genRes.status, await genRes.text());
    process.exitCode = 1;
    return;
  }
  const { task_id } = await genRes.json();

  let task = null;
  for (let i = 0; i < 900; i += 1) {
    const res = await fetch(`${BASE}/api/task/${task_id}`, { headers: { cookie } });
    task = await res.json();
    if (!["queued", "running", "repairing"].includes(task.status)) break;
    await sleep(1000);
  }

  console.log("status:", task?.status, "stage:", task?.stage);
  console.log("stack:", task?.stack?.preset_id);
  if (task?.error) console.log("error:", task.error);
  if (task?.status !== "succeeded") {
    process.exitCode = 1;
    return;
  }

  const appRes = await fetch(`${BASE}${task.url}`);
  const html = await appRes.text();
  console.log(
    "app:",
    appRes.status,
    marker ? `contains "${marker}": ${html.includes(marker)}` : `bytes: ${html.length}`,
  );

  const zipRes = await fetch(`${BASE}${task.package_url}`);
  const buf = Buffer.from(await zipRes.arrayBuffer());
  console.log("zip:", zipRes.status, buf.length, "bytes");

  const sseRes = await fetch(`${BASE}/api/stream/${task_id}`, { headers: { cookie } });
  const reader = sseRes.body.getReader();
  const first = await reader.read();
  const chunk = new TextDecoder().decode(first.value ?? new Uint8Array());
  console.log("sse:", sseRes.headers.get("content-type"), "has status event:", chunk.includes("event: status"));
  await reader.cancel();
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
