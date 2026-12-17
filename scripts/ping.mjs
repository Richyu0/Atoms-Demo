const base = (process.env.BASE_URL ?? "").replace(/\/+$/, "");
const url = /\/v1$/.test(base) ? `${base}/chat/completions` : `${base}/v1/chat/completions`;

const maxTokens = Number(process.argv[2] ?? 2000);
const extra = process.argv[3] ? JSON.parse(process.argv[3]) : {};

const res = await fetch(url, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    authorization: `Bearer ${process.env.API_KEY}`,
  },
  body: JSON.stringify({
    model: process.env.MODEL,
    messages: [
      { role: "user", content: '只输出 JSON，不要解释：{"ok":true,"msg":"你好"}' },
    ],
    max_tokens: maxTokens,
    ...extra,
  }),
});

const text = await res.text();
console.log("status:", res.status);
try {
  const data = JSON.parse(text);
  const message = data.choices?.[0]?.message ?? {};
  console.log("finish_reason:", data.choices?.[0]?.finish_reason);
  console.log("message keys:", Object.keys(message));
  console.log("content:", JSON.stringify(message.content)?.slice(0, 400));
  console.log("reasoning len:", typeof message.reasoning === "string" ? message.reasoning.length : "n/a");
  console.log("usage:", data.usage);
} catch {
  console.log(text.slice(0, 600));
}
