# @jira-bridge/mcp-server 设计

MCP 入口为选装独立包，仅依赖 `@jira-bridge/core`，与 dsh 壳无依赖。对应 D-05、D-12~D-15、D-22。

## 传输与会话抽象

```ts
interface TransportAdapter {
  start(options: ServerOptions): Promise<void>;
  stop(): Promise<void>;
}

interface SessionStore {
  get(id: string): Promise<McpSession | undefined>;
  create(init: InitializeRequest): Promise<McpSession>;
  delete(id: string): Promise<void>;
}

interface McpSession {
  id: string;
  protocolVersion: string;
  connectionName?: string;
  credentials?: JiraCredential;
  createdAt: number;
  lastActiveAt: number;
}
```

- 首期实装 Streamable HTTP（MCP 2025-06-18），后续可增 stdio adapter，不改 core 与工具定义。
- 会话管理按规范：初始化时可选下发 `Mcp-Session-Id`，后续请求携带并校验；失效返回 404 后客户端重新初始化；客户端退出可 `DELETE` 终止。
- 校验 `MCP-Protocol-Version`（缺失默认 `2025-03-26`，非法返回 400）。
- 按客户端/会话隔离 Jira 连接与凭据，不设全局共享连接状态；`SessionStore` 首期可为 in-memory 实现，接口预留外部存储扩展。

## Streamable HTTP 端点

- 单端点同时支持 POST 与 GET：POST 接收单条 JSON-RPC 消息，客户端 `Accept` 含 `application/json` 与 `text/event-stream`；响应为 JSON 或 SSE 流；通知/响应返回 202 Accepted。GET 可开 SSE 流或返回 405 Method Not Allowed。
- 支持断线重连与 `Last-Event-ID` 重放的扩展位（规范 MAY 级）。
- `tools/list` 与 `tools/call` 从 core `ToolRegistry` + `ToolSelectionPolicy` 派生，与 dsh 侧共用同一套工具定义。

## 部署与安全

| 项 | 要求 |
|---|---|
| `host` | 默认 `127.0.0.1`；服务器模式设 `0.0.0.0`，置于 TLS 反向代理之后 |
| `port` | 可配，避免与 dsh web 端口冲突 |
| `auth` | 非回环监听强制鉴权（如 bearer token / 反向代理鉴权），按身份隔离凭据 |
| `Origin` | 校验所有入站连接 `Origin`，防 DNS rebinding |
| 凭据 | 会话或请求作用域内解析，不落明文日志；core `CredentialsProvider` 由本壳实现 |

## 查询参数与注入防护

- MCP 工具参数用 JSON Schema 严格约束类型；`projectKey` 与 `jql` 互斥，不参与任何字符串拼接。
- 所有 `JiraQueryScope` 经 core `normalizeScope` / `escapeJqlLiteral` 统一处理；`jql` 仅走 POST body，设长度上限、禁控制字符、`fields` 白名单、`maxResults` 与超时上限。
- 不预置工作区/分组绑定存储；调用方在工具参数直接传 scope，或由本壳自身分组概念解析后传入 core（D-15）。

## 接口契约附录

### HTTP 请求头与鉴权

| 头 | 要求 |
|---|---|
| `Accept` | 必须包含 `application/json` 与 `text/event-stream` |
| `MCP-Protocol-Version` | 协商版本，缺失默认 `2025-03-26`，非法返回 400 |
| `Mcp-Session-Id` | 初始化下发后，后续请求必须携带；失效返回 404 |
| `Authorization` | 非回环监听必填，按配置校验 bearer token |

### 工具映射

- `tools/list` 返回 core `ToolRegistry` 经 `ToolSelectionPolicy` 过滤后的工具定义，`name`、`description`、`inputSchema` 与 core 一致。
- `tools/call` 参数 `{ name, arguments }`；执行结果映射为 MCP 内容块，core 归一化错误映射为 MCP 工具错误，错误码与文案见 `core-design.md` 接口契约附录。
- 工具参数中的 `scope` 由调用方直接提供 `{ projectKey? | jql? }`，经 core `normalizeScope` 校验后执行；MCP 壳不维护工作区或分组绑定表。
