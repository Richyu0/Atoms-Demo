import type { GeneratedFile, Plan, TechStack } from "./types";

const STATIC_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>计数器</title>
  <style>
    body { font-family: system-ui, sans-serif; display: grid; place-items: center; height: 100vh; margin: 0; background: #f6f7fb; }
    .card { background: #fff; padding: 32px 48px; border-radius: 12px; box-shadow: 0 6px 24px rgba(0,0,0,.08); text-align: center; }
    button { font-size: 32px; padding: 12px 28px; border-radius: 10px; border: 1px solid #d6d9e0; background: #5b8cff; color: #fff; cursor: pointer; }
  </style>
</head>
<body>
  <div class="card">
    <h1>计数器</h1>
    <button id="counter" type="button">0</button>
    <p>点击按钮累加</p>
  </div>
  <script>
    let n = 0;
    const btn = document.getElementById('counter');
    btn.addEventListener('click', () => { n += 1; btn.textContent = String(n); });
  </script>
</body>
</html>
`;

const SPA_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>单页应用</title>
</head>
<body>
  <div id="root">单页应用已加载</div>
</body>
</html>
`;

function nodeServer(withSqlite: boolean): string {
  const sqliteInit = withSqlite
    ? `
const { DatabaseSync } = require('node:sqlite');
const dbPath = path.join(__dirname, '..', 'data', 'app.db');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL)');

function retry(fn) {
  let last;
  for (let i = 0; i < 3; i += 1) {
    try { return fn(); } catch (err) { last = err; if (i < 2) { const until = Date.now() + 100; while (Date.now() < until) {} } }
  }
  throw last;
}
`
    : `
const memory = [];
`;

  const listNotes = withSqlite
    ? "retry(() => db.prepare('SELECT id, text FROM notes ORDER BY id DESC').all())"
    : "memory";
  const addNote = withSqlite
    ? "retry(() => db.prepare('INSERT INTO notes (text) VALUES (?)').run(text))"
    : "memory.push({ id: memory.length + 1, text })";

  return `const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const BASE = process.env.BASE_PATH || '';
const PORT = Number(process.env.PORT || 0);
${sqliteInit}
function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(body);
}

const server = http.createServer((req, res) => {
  let url = req.url || '/';
  if (BASE && url.startsWith(BASE)) url = url.slice(BASE.length) || '/';
  const pathname = url.split('?')[0];

  if (pathname === '/' || pathname === '/index.html') {
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(html);
    return;
  }

  if (pathname === '/api/notes' && req.method === 'GET') {
    sendJson(res, 200, { notes: ${listNotes} });
    return;
  }

  if (pathname === '/api/notes' && req.method === 'POST') {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      let text = '';
      try { text = String(JSON.parse(raw || '{}').text || ''); } catch { text = ''; }
      if (!text) { sendJson(res, 400, { error: 'text required' }); return; }
      ${addNote};
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('not found');
});

server.listen(PORT, '127.0.0.1', () => {
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : PORT;
  console.log('[mock-server] listening on ' + port);
});
`;
}

function nodeIndexHtml(): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>留言板</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 560px; margin: 40px auto; padding: 0 16px; }
    form { display: flex; gap: 8px; }
    input { flex: 1; padding: 8px; }
    ul { padding-left: 20px; }
  </style>
</head>
<body>
  <h1>留言板</h1>
  <form id="form">
    <input id="text" placeholder="说点什么" autocomplete="off" />
    <button type="submit">提交</button>
  </form>
  <ul id="list"></ul>
  <script>
    const base = (window.__BASE_PATH__ || '');
    const list = document.getElementById('list');
    async function load() {
      const res = await fetch(base + '/api/notes');
      const data = await res.json();
      list.innerHTML = '';
      for (const note of data.notes || []) {
        const li = document.createElement('li');
        li.textContent = note.text;
        list.appendChild(li);
      }
    }
    document.getElementById('form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const input = document.getElementById('text');
      if (!input.value.trim()) return;
      await fetch(base + '/api/notes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: input.value }) });
      input.value = '';
      load();
    });
    load();
  </script>
</body>
</html>
`;
}

export function mockParse() {
  return {
    app_type: "轻量应用",
    features: ["核心交互"],
    stack_hint: null,
    ambiguous: false,
    clarification: null,
  };
}

export function mockPlan(stack: TechStack): Plan {
  if (stack.serve_mode === "static") {
    return {
      app_name: "counter-demo",
      app_type: "静态计数器",
      persistence: "none",
      pages: [{ path: "/", file: "index.html", title: "计数器" }],
      apis: [],
      tables: [],
      smoke: [{ id: "T-1", req: { method: "GET", path: "/" }, expect: { status: 200, contains: "计数器" } }],
    };
  }
  if (stack.serve_mode === "spa") {
    return {
      app_name: "spa-demo",
      app_type: "单页应用",
      persistence: "none",
      pages: [{ path: "/", file: "index.html", title: "单页应用" }],
      apis: [],
      tables: [],
      smoke: [{ id: "T-1", req: { method: "GET", path: "/" }, expect: { status: 200, contains: "单页应用" } }],
    };
  }
  const sqlite = stack.sqlite_path.length > 0;
  return {
    app_name: "notes-demo",
    app_type: "留言板",
    persistence: sqlite ? "sqlite" : "local_storage",
    pages: [{ path: "/", file: "index.html", title: "留言板" }],
    apis: [
      { method: "GET", path: "/api/notes", handler_file: "server/index.js", req: {}, res: { notes: [] } },
      { method: "POST", path: "/api/notes", handler_file: "server/index.js", req: { text: "string" }, res: { ok: true } },
    ],
    tables: sqlite
      ? [
          {
            name: "notes",
            columns: [
              { name: "id", type: "number", pk: true, nullable: false },
              { name: "text", type: "string", pk: false, nullable: false },
            ],
          },
        ]
      : [],
    smoke: [
      { id: "T-1", req: { method: "GET", path: "/" }, expect: { status: 200, contains: "留言板" } },
      { id: "T-2", req: { method: "GET", path: "/api/notes" }, expect: { status: 200 } },
    ],
  };
}

export function mockCode(stack: TechStack, plan: Plan): GeneratedFile[] {
  if (process.env.MOCK_FAIL === "1" && stack.serve_mode === "static") {
    return [
      {
        path: "index.html",
        content: "<!doctype html><title>broken</title><h1>broken</h1>",
      },
    ];
  }
  if (stack.serve_mode === "static") {
    return [{ path: "index.html", content: STATIC_HTML }];
  }
  if (stack.serve_mode === "spa") {
    return [
      { path: "index.html", content: SPA_HTML },
      {
        path: "package.json",
        content: JSON.stringify(
          { name: plan.app_name, version: "1.0.0", private: true, scripts: { build: "node build.js" } },
          null,
          2,
        ),
      },
      {
        path: "build.js",
        content:
          "const fs = require('node:fs');\nfs.rmSync('dist', { recursive: true, force: true });\nfs.mkdirSync('dist');\nfs.copyFileSync('index.html', 'dist/index.html');\n",
      },
    ];
  }
  const sqlite = stack.sqlite_path.length > 0;
  return [
    { path: "index.html", content: nodeIndexHtml() },
    {
      path: "package.json",
      content: JSON.stringify(
        {
          name: plan.app_name,
          version: "1.0.0",
          private: true,
          scripts: { start: "node server/index.js" },
        },
        null,
        2,
      ),
    },
    { path: "server/index.js", content: nodeServer(sqlite) },
  ];
}
