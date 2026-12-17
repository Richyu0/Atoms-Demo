# 轻量应用智能体 Web 网站 — SKILL 规格文档（精简版）
# 版本：v1.8 精简版 | 文档编号：PRD-02

## 1. 设计原则

- 只约束产物契约与门禁断言，不约束实现手段。
- 一次 LLM 调用产出一份 `plan`，不再拆分多文档。
- 门禁全部为局部断言；不存在跨文档引用，因此不设一致性规则。
- 技术栈由支持矩阵提供，LLM 只读不生成。
- 语言相关决策全部收敛到 preset，`plan` 结构与门禁跨语言不变。

## 2. 技术栈（支持矩阵，非生成物）

技术栈在技术决策阶段从支持矩阵按预设选取，写入 `tech_stack` 后只读。LLM 不参与生成，因此该阶段不产生 LLM 调用。

字段：

    tech_stack:
      preset_id: string
      language: string
      framework: string
      serve_mode: node_process | static | spa
      server_entry: string        # node_process 必填，如 "server/index.js"
      build_command: string
      output_dir: string
      sqlite_path: string         # 相对项目根，如 "data/app.db"；纯静态为空
      proxy_mode: reverse_proxy | static_host
      base_path_config: string    # 子路径注入方式
      package_manager: string

支持矩阵：

| preset_id | serve_mode | server_entry | build_command | output_dir | sqlite_path | proxy_mode | base_path_config |
|---|---|---|---|---|---|---|---|
| node-express-sqlite | node_process | server/index.js | npm install | . | data/app.db | reverse_proxy | BASE_PATH 环境变量 |
| node-express-localstorage | node_process | server/index.js | npm install | . | — | reverse_proxy | BASE_PATH 环境变量 |
| static-html | static | — | — | . | — | static_host | 相对路径 |
| vite-react-static | spa | — | npm install && npm run build | dist | — | static_host | Vite base 配置 |

规则：

- R0-1 技术决策阶段从支持矩阵选取并写入 `tech_stack`，后续阶段只读不改。
- R0-2 `serve_mode` 为 `node_process` 时，`server_entry`、`sqlite_path` 必填，`proxy_mode` 必须为 `reverse_proxy`。
- R0-3 `serve_mode` 为 `static`/`spa` 时，`proxy_mode` 必须为 `static_host`，`sqlite_path` 为空，`persistence` 只能为 `local_storage` 或 `none`。
- R0-4 `base_path_config` 为空且部署路径含子路径时，门禁失败。

## 3. plan 结构

单次 LLM 调用产出一个 JSON，顶层仅含 `plan` 一个字段。

    plan:
      app_name: string
      app_type: string
      persistence: sqlite | local_storage | none
      pages:
        - path: string            # 如 "/"
          file: string            # 相对项目根
          title: string
      apis:
        - method: GET | POST | PUT | DELETE
          path: string            # 如 "/api/todos"
          handler_file: string    # 相对项目根
          req: object             # 请求体形状，可为 {}
          res: object             # 响应体形状
      tables:                     # persistence 为 sqlite 时必填
        - name: string
          columns:
            - name: string
              type: string        # string | number | boolean | date | json
              pk: boolean
              nullable: boolean
      smoke:                      # G-6 的唯一来源
        - id: string              # T-1
          req:
            method: string
            path: string
            body: object          # 可选
          expect:
            status: number        # 期望 HTTP 状态码
            contains: string      # 可选，响应体需包含的片段

说明：

- `pages.file`、`apis.handler_file` 均为相对项目根路径。
- `req`/`res` 只描述形状，不要求 JSON Schema，也不要求逐字段校验规则。
- 不再保留 feature id、interaction point、priority、component props、state schema、error case、coverage summary。

## 4. 门禁 G-SKILL

六条局部断言，每条独立可判定，不依赖其他文档。

| 编号 | 断言 | 失败定位 |
|---|---|---|
| G-S1 | JSON 可解析；顶层含 `plan`；七个字段齐全且类型正确 | 缺失字段名 |
| G-S2 | `pages` 非空；每个 `page.file` 非空 | `pages[i].file` |
| G-S3 | `apis` 非空；`method` ∈ {GET, POST, PUT, DELETE}；`(method, path)` 唯一 | `apis[i].method` / `apis[i].path` |
| G-S4 | `persistence` 为 `sqlite` 时 `tables` 非空；每表 ≥1 列、恰好一个 `pk`；`type` 在抽象类型集合内 | `tables[i]` |
| G-S5 | `smoke` 非空；每条含 `id`、`req.method`、`req.path`、`expect.status` | `smoke[i]` |
| G-S6 | `pages.file` 与 `apis.handler_file` 规范化后位于项目根内，不以 `/` 开头，不含 `..` | 路径字段 |

失败处理：

- 回灌信息精确到"门禁 + 字段路径 + 违反规则 + 实际值"，结构固定：

      {"gate":"G-S3","field":"apis[2].method","rule":"method ∈ {GET,POST,PUT,DELETE}","value":"FETCH"}

- 门禁失败触发独立重生成，上限 2 次，不消耗修复轮次（对应 F-17）。

## 5. 一次调用产出方式

- 输入：用户提示词 + `tech_stack`（只读）。
- 输出：单个 JSON，顶层仅 `plan`。
- 输出 token 上限按 3000 配置；轻量应用典型 300–800。
- 解析容错顺序：去 markdown 代码围栏 → 去尾随逗号 → 仍失败才进入重生成。
- 不做分阶段或分文档调用。

## 6. 跨语言适配

| plan 元素 | 语言无关 | preset 驱动 |
|---|---|---|
| `pages` | 路由、页面职责 | `file` 的目录约定 |
| `apis` | 方法、路径、请求/响应形状 | `handler_file` 的入口约定 |
| `tables` | 抽象类型 | 映射到目标数据库类型（SQLite 为 TEXT/INTEGER/REAL） |
| `smoke` | HTTP 断言 | 无 |

新增技术栈 = 支持矩阵加一行 preset，`plan` 结构与门禁规则不变。

## 7. 与完整四文档版的对照（仅作实验）

精简版为默认路径。完整四文档版只在对照实验中保留，用于回答"SKILL 是否有效"这一验证问题。

对照指标：

| 指标 | 精简版 | 完整版 |
|---|---|---|
| 首次构建通过率 | 主指标 | 对照 |
| 端到端 P50 耗时 | 主指标 | 对照 |
| G-SKILL 失败率 | 主指标 | 对照 |
| spec 体积 / 代码体积 | ≈ 1:5 | ≈ 1:1 |

采纳判据：精简版首次构建通过率不低于完整版的 90%，且 P50 快 2 分钟以上，则以精简版为唯一路径。

## 8. 相对 v1.7 的变化

- 四份文档合并为单份 `plan`，`requirement_spec` / `route_design` / `contract` / `test_traceability` 取消。
- `tech_stack` 改为支持矩阵 preset，不再由 LLM 生成；技术决策阶段不再有 LLM 调用。
- 删除全部跨文档引用规则（原 R1-1 ~ R4-5），门禁由十余条缩减为 6 条局部断言。
- 删除 feature id、interaction point、priority、component props、state schema、error case、coverage summary。
- 输出体积从 3–6K token 降到 300–800 token。
- 冒烟测试仍是 G-6 的唯一来源，`smoke` 保留为一级字段。
