# Design

## Context

两个独立包（`@jira-bridge/core`、选装 `@jira-bridge/mcp-server`）从零建立。核心硬约束见 `docs/shared/07-config-and-constraints.md`（C-01~C-15）：core 零 dsh/agent 依赖，单向 `壳 → core`，首期仅实装 Jira DC v8.21.0 / REST v2；对外契约唯一事实源见随包发布的 `core-contract.md`。

## Goals / Non-Goals

**Goals**
- 一处实现 Jira 能力，dsh 与 MCP 两个入口复用同一套服务与 14 工具定义。
- 版本差异收敛在 profile 边界，新增 Cloud v3 不改动上层。
- 传输与会话一次定到位，后续增加 stdio 或服务器部署不引发架构重构。
- 错误模型、公开类型与工具 JSON Schema 有唯一事实源。

**Non-Goals**
- 首期不实装 Cloud v3、创建 Issue 执行能力、取消指派（Unassign）、JSON-RPC Batch 数组、stdio 传输、工作区绑定存储、附件代理。
- core 不持有任何配置文件，不提供 UI 或宿主适配逻辑。

## Decisions

1. **版本策略、安全重定向与归一化**
   - `JiraApiProfile` 接口 + 统一 DTO 归一化；差异切面固定五项；HTTP 客户端强制 `redirect: 'manual'` 禁止跨源自动重定向防 PAT 泄露，3xx/非 JSON SSO 登录页归一化为 `unauthorized` 或带诊断细节的 `server-error`/`network`；状态按系统 `statusCategory` 映射（未知归 `UNKNOWN`），状态名原样透传；字段按 `schemaType` 归一化并声明 `Comment` 无 `attachments`。
   - 备选：在 service 层按版本分支或允许默认自动跟随重定向。否决原因会让业务层随版本数线性膨胀，且 302 跳转至第三方 SSO 存在 PAT 泄露风险。
2. **连接上下文、可选 port、唯一降级与错误模型**
   - `CoreContext` 携带可选连接、凭据（含 `boundBaseUrl`）与不透明 `requestScope`；异步 `CredentialsProvider.resolve(connectionName?, requestScope?)`；三 port 全可选；port 或凭据缺失时仍注册工具、调用返回 `capability_unavailable`；直连旁路优先于 port。
   - 业务/校验层 throw `JiraBridgeError`，`ToolDefinition.execute` 捕获并返回 `ToolResult`，壳只做包装；规范化公开类型与工具 Schema 唯一存于契约。
   - 备选：强制注入全部依赖或各层各自 try/catch。否决原因会使非 dsh 壳被迫实现无关配置系统，或导致错误分类在壳间分叉。
3. **查询范围归一化、双轨字段与服务边界**
   - `projectKey` 与 `jql` 互斥、非法项目 KEY 固定拒绝、POST body、`fields` 动态白名单采用并集语义（按规范化 `baseUrl` 缓存 + 15 分钟 TTL + 并发单飞，不因非法字段击穿缓存）与搜索超时 `min(30000, timeoutMs)` 统一在 core，两壳仅传参。
   - 列表与详情双轨默认：`searchIssues` 默认仅 9 项轻量字段（不拉 `description`/`attachment`）、默认 `maxResults` 30、`Page<T>` 含 `hasMore`；`getIssue` 支持可选 `fields`，默认拉 `*navigable` 并过滤空值与 LexoRank，保留 11 项基础 + 8 项非空扩展系统字段 + 全部非空自定义字段；`Issue.fields` 采用自描述 `IssueFieldValue` 并补充 Sprint/parent/issuelinks 归一化；`searchUsers` 透传 `maxResults`（默认 20）；`getComments` 内部翻页硬上限 200 条；`addComment` 限 1~32767 且非纯空白；`assignIssue` 首期不支持取消指派。
   - 备选：列表默认拉全量描述与附件，或 `Issue.fields` 仅存裸值无字段名。否决原因会导致 AI Token 膨胀、列表轮询过重，以及前端与 AI 每次需额外查 `/field` 翻译字段 ID。
4. **工具注册表、策略与带字段流转**
   - 首期 14 工具全量注册，统一可选 `connection`；`jira_transition_issue` 内部读取一次 transitions 元数据后做本地 schema 前置校验（`hasDefaultValue` 豁免、`fields` 限定在 `screenFields`、`FieldMeta` 含 `schemaItems`/`schemaSystem`、扩展支持类型清单含 `resolution`/`priority`/`version`/`component` 与 `allowedValues` 兼容比对），校验失败不发 `POST /transitions`；validator 400 归一化为含原始明细的 `validation`。
   - 备选：把元数据作为工具入参由调用方透传或仅放行 6 类基础类型。否决原因会增加 AI 负担或误杀流转屏幕常见的解决原因/版本等必填字段。
5. **MCP 传输、会话与两层鉴权**
   - `TransportAdapter` + `SessionStore` 抽象；Streamable HTTP 强制下发 `Mcp-Session-Id`；GET 固定 405；`Authorization` 仅服务端令牌（常量时间比对，回环可缺省、携带须命中）；非回环 `initialize`/`tools/call` 必填 `X-Jira-PAT`（`DELETE`/`tools/list`/`notifications/initialized`/`ping` 豁免）且不存会话，`tools/call` 同步注入 `CoreContext.connectionName = session.connectionName` 与 `boundBaseUrl`；服务器模式 `connections` 仅作地址白名单；未授权 Origin 返回 403，白名单非空时支持 `OPTIONS` CORS 预检；POST 上限 1 MiB（413）与协议错误码明确；`session.ttlMs`/`session.maxSessions` 可配置（默认 1800000/100），满员拒绝新初始化。
   - 备选：会话存 PAT 或 `DELETE` 强制要求 PAT。否决原因：会话驻留凭据且过期/轮换需换会话，或导致客户端退出会话被 400 阻断。
6. **随包规范文件与仅警告校验（C-15）**
   - `docs/core-contract.md` 与 `docs/shared/07-config-and-constraints.md` 两份规范文件经 prepack 复制随 `@jira-bridge/core` 同版本发布（初始 `0.1.0`），壳以 `package.json` 精确依赖为版本锚点；壳 CI 契约校验仅警告不阻断，依赖方向检查（C-01）为硬约束。

## Risks / Trade-offs

- [Cloud v3 未验证] → 仅保留 profile 接口与配置位，选择未实装 profile 时返回 `capability_unavailable`，不向未验证版本发请求。
- [工作流 validator 必填字段可能不在元数据中] → 本地 schema 校验 + `hasDefaultValue` 豁免 + validator 400 归一化为含原始明细的 `validation` 错误，进入 AI 自愈闭环。
- [HTTP 暴露面大于 stdio] → 默认绑定回环，非回环强制鉴权与条件 Origin 校验，服务器模式禁用共享 PAT 且每请求 PAT 不存会话、绑定 `baseUrl`，建议 TLS 反代。
- [会话容量与内存增长] → `session.ttlMs`/`session.maxSessions` 可配置，过期清理后仍满拒绝新初始化；`SessionStore` 接口预留外部存储。
- [每次请求携带 PAT 的日志风险] → 契约固定 `X-Jira-PAT` 不落日志、错误 `detail`、不写会话；HTTPS 保护传输链路。
- [跨仓文档漂移] → 随包两份规范文件（`core-contract.md` + `07-config-and-constraints.md`）+ 壳精确版本依赖 + CI 警告提醒（C-15）。

## Migration Plan

新建仓库，无既有数据迁移。core 契约稳定后下游壳按精确版本接入；新增 profile 或传输以追加实现为主，不改动既有对外契约。
