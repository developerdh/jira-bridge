# @jira-bridge/mcp-server 设计

MCP 入口为选装独立包，仅依赖 `@jira-bridge/core`，与 dsh 壳无依赖。core 对外契约与硬约束见随包发布的 `core-contract.md` 与 `07-config-and-constraints.md`（C-15）。

## 传输与会话抽象

```ts
interface TransportAdapter {
  start(options: ServerOptions): Promise<void>;
  stop(): Promise<void>;
}

interface CreateSessionInput {
  protocolVersion: string;
  connectionName: string;
  baseUrl: string;              // 初始化时解析并规范化（去尾斜杠）
}

interface SessionStore {
  get(id: string): Promise<McpSession | undefined>;
  create(input: CreateSessionInput): Promise<McpSession>;
  delete(id: string): Promise<void>;
}

interface McpSession {
  id: string;
  protocolVersion: string;
  connectionName: string;
  baseUrl: string;
  createdAt: number;
  lastActiveAt: number;         // 滑动续期
}
```

- 首期实装 Streamable HTTP（MCP 2025-06-18），后续可增 stdio adapter，不改 core 与工具定义。
- **强制下发并校验 `Mcp-Session-Id`**：初始化必返回，后续请求必须携带；失效返回 404 后客户端重新初始化；客户端退出可 `DELETE` 终止；首期不提供无会话模式。
- 校验 `MCP-Protocol-Version`（缺失默认 `2025-03-26`，非法返回 400）。
- `SessionStore` 首期为 in-memory 实现；配置项 `session.ttlMs`（滑动续期空闲窗口，默认 `1800000`，范围 `60000~86400000`）与 `session.maxSessions`（活动会话数上限，默认 `100`，范围 `1~10000`），非整数或越界启动失败。活动会话数按已创建且未过期、未 `DELETE` 的会话计，非 HTTP 请求并发数。
- **会话不保存 PAT**：非回环模式每次请求携带 `X-Jira-PAT`，仅在该次请求生命周期内存中使用；会话只保存连接名与 `baseUrl`。

## Streamable HTTP 端点

- 单端点支持 POST、DELETE、OPTIONS 与 GET：POST 接收单条 JSON-RPC 消息，客户端 `Accept` 含 `application/json` 与 `text/event-stream`；响应为 JSON 或 SSE 流；通知/响应返回 202 Accepted。GET 固定返回 405 Method Not Allowed，首期不提供 SSE 推送流。
- 请求体与协议保护：POST 请求体上限默认 1 MiB（超限返回 HTTP 413）；非 `application/json` 返回 HTTP 415；非法 JSON 返回 HTTP 400 + JSON-RPC `-32700`；首期不支持 JSON-RPC Batch 数组，收到数组返回 HTTP 400 + JSON-RPC `-32600`。
- 支持断线重连与 `Last-Event-ID` 重放的扩展位（规范 MAY 级）。
- `tools/list` 与 `tools/call` 从 core `ToolRegistry` + `ToolSelectionPolicy` 派生，与 dsh 侧共用同一套工具定义。
- 活动会话已满（先清理过期会话后仍达 `maxSessions`）时拒绝新 `initialize`：HTTP 503 + JSON-RPC error `-32000`，不创建会话、不返回 `Mcp-Session-Id`，现有会话不受影响。

## 两层鉴权、凭据与部署安全

| 层 | 通道 | 作用 |
|---|---|---|
| 传输层 | `Authorization: Bearer <MCP-TOKEN>` | 控制谁能连接 MCP HTTP 端点，不含 Jira 身份；服务端比对 `auth.tokens` 白名单。非回环缺失或不匹配返回 401；回环可缺省，携带须命中 `auth.tokens` 否则 401（`auth.tokens` 为空时携带亦 401） |
| 业务层 | 回环：服务端 `connections` PAT；服务器模式：每请求 `X-Jira-PAT` | 决定以哪个 Jira 用户身份查询/写入；不落盘、不进工具参数、日志或错误 `detail` |

- `auth` 结构：`type: 'bearer'`、`tokens: Array<{ token, label? }>`（带 `label` 便于按客户端吊销与审计；比对使用 `crypto.timingSafeEqual` 防时序攻击）、`allowedOrigins: string[]`（默认空）。
- `host` 默认 `127.0.0.1`；服务器模式设 `0.0.0.0`，置于 TLS 反向代理之后，非回环 `Authorization` 必填，服务器模式禁用共享 `connections` PAT。
- `Origin` 条件校验与 CORS：仅非回环监听；携带 Origin 时须命中 `auth.allowedOrigins` 白名单，未命中固定返回 HTTP 403；未携带 Origin 的非浏览器客户端在通过 `Authorization` 鉴权后放行；回环监听不校验 Origin。`auth.allowedOrigins` 非空时，`OPTIONS` 预检命中白名单返回 204 并附 `Access-Control-Allow-Origin`、`Access-Control-Allow-Methods: POST, DELETE, OPTIONS`、`Access-Control-Allow-Headers: Content-Type, Accept, Authorization, Mcp-Session-Id, MCP-Protocol-Version, X-Jira-PAT, X-Jira-Connection`、`Access-Control-Expose-Headers: Mcp-Session-Id` 与 `Vary: Origin`；正常响应命中白名单时同步输出允许与暴露头。
- 服务器模式 `connections` 仅作命名连接地址白名单：只读取 `name`、`baseUrl`、`timeoutMs`、`apiVersion`、`deploymentMode`；凭据/`authRef` 字段忽略且不参与认证。
- `X-Jira-Connection` 仅 `initialize` 生效，决定会话 `connectionName` 与规范化 `baseUrl`；未传取 `connections[0]`；连接名不存在或 `connections` 为空在 `initialize` 返回 HTTP 400 + JSON-RPC `-32602`（`data.code: 'validation'`），不创建会话；后续请求携带的 `X-Jira-Connection` 一律忽略。
- 非回环模式下 `X-Jira-PAT` 在 `initialize` 与 `tools/call` 必须携带且非空（`DELETE`、`notifications/initialized`、`tools/list`、`ping` 不访问 Jira，豁免 `X-Jira-PAT` 但仍须通过 `Authorization` 与 `Mcp-Session-Id` 校验）；缺失/空值返回 HTTP 400 + JSON-RPC `-32602`（`data.code: 'validation'`），`initialize` 不创建会话、`tools/call` 不调用 Jira。回环模式忽略客户端 `X-Jira-PAT`，PAT 取自服务端 `connections` 对应连接。
- 每次 `tools/call` 必须同时向 core 传入 `CoreContext.connectionName = session.connectionName` 与 `CoreContext.credential = { type: 'pat', token: 本次请求 X-Jira-PAT, boundBaseUrl: session.baseUrl }`；若工具参数显式指定了不同 `baseUrl` 的 `connection`，core 校验 `boundBaseUrl` 不一致后返回 `validation` 且不发 HTTP 请求。
- `toolPolicy` 首期保持服务器全局粒度（`mode: 'all' | 'allowlist'`），写工具权限以当前请求 PAT 自身权限为界。

## 核心接线

- `mcp-server` 实现 `ConfigStore`：`getConnection(name)` 返回服务器 `connections` 中同名的 `JiraConnectionConfig`（`url` 来源字段统一为 `baseUrl` 语义）；`listConnections()` 返回全部；`getDefaultConnectionName()` 返回 `connections[0]?.name`（无则 `undefined`）。
- 不依赖 `CredentialsProvider` 保存会话凭据；逐次 `tools/call` 以 `CoreContext.credential` 直连旁路。
- `initialize` 流程：鉴权（含回环规则）→ 解析 `X-Jira-Connection`（服务器模式同时要求 `X-Jira-PAT` 非空）→ 清理过期会话并检查容量 → 创建会话并返回 `Mcp-Session-Id`。

## 查询参数与注入防护

- MCP 工具参数用 `core-contract.md` 的规范 JSON Schema 严格校验（与 `TOOL_INPUT_SCHEMAS` 一致）；`projectKey` 与 `jql` 互斥，不参与任何字符串拼接。
- 所有 `JiraQueryScope` 经 core `normalizeScope` / `escapeJqlLiteral` 统一处理；非法 `projectKey` 固定拒绝；`jql` 仅走 POST body，上限与动态 `fields` 白名单见 `core-contract.md`。
- 不预置工作区/分组绑定存储；调用方在工具参数直接传 scope，或由本壳自身分组概念解析后传入 core。

## 接口契约附录

### HTTP 请求头

| 头 | 要求 |
|---|---|
| `Accept` | POST 必须包含 `application/json` 与 `text/event-stream` |
| `MCP-Protocol-Version` | 协商版本，缺失默认 `2025-03-26`，非法返回 400 |
| `Mcp-Session-Id` | 初始化必下发，后续请求必携带；失效返回 404 |
| `Authorization` | MCP 服务端令牌；非回环必填，不匹配 401；回环可缺省，携带须命中 `auth.tokens` 否则 401 |
| `X-Jira-PAT` | 非回环 `initialize` 与 `tools/call` 必带（`DELETE`/`notifications/initialized`/`tools/list`/`ping` 豁免），仅本次请求使用不存会话，缺失/空值返回 400 + JSON-RPC `-32602`；回环忽略 |
| `X-Jira-Connection` | 仅 `initialize` 生效，指定 `connections` 中连接名；未传取首项，无效返回 400 + `-32602` |

### 工具映射与结果序列化

- `tools/list` 返回 core `ToolRegistry` 中 17 个核心定义经 `ToolSelectionPolicy` 过滤后的工具集（默认全量 17 个），`name`、`description`、`inputSchema`（规范 JSON Schema）与 `core-contract.md` 一致。
- `tools/call` 参数 `{ name, arguments }`；成功结果映射为内容块，`void` 结果映射为空文本 content block；core `ToolResult.ok === false` 映射为 `isError: true` 的 text content block（含 `code`、`message`、`detail?`），错误码见 `core-contract.md`；MCP 层不重复分类异常。
