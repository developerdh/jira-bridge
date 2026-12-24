# 总体架构

## 分层与依赖方向

```
                      ┌──────────────────────────────────────────┐
                      │        @jira-bridge/core（零宿主依赖）     │
                      │  profile │ ports │ query │ services │ tools │
                      └───────────▲──────────────────▲───────────┘
                                  │ 单向依赖          │ 单向依赖
                  ┌───────────────┴──────────┐  ┌────┴──────────────────────┐
                  │ dsh-jira-panel (dsh)     │  │ @jira-bridge/mcp-server   │
                  │ host + client + workspace│  │ transport + session + http│
                  │ binding + panel UI       │  │ (optional)                │
                  └──────────────────────────┘  └───────────────────────────┘
                              ▲                              ▲
                     dsh 运行时（侧栏/设置/工具）        MCP 客户端（远程/本机）
```

- 依赖方向严格为 `壳 → core`，core 源码不得 import 任何壳包或宿主类型（D-06、C-01）。
- core 导出类型、service、tool 定义与 port 接口供壳调用；壳实现 port 并注入，属于依赖倒置，不构成反向依赖。
- `mcp-server` 为独立可选包，与 `dsh-jira-panel` 无依赖关系。

## 核心链路

1. **查询链路**：壳解析出 `JiraQueryScope`（`{ projectKey? | jql? }`）→ core `normalizeScope` 校验与转义 → 按连接选择 `JiraApiProfile` → 路由到 DC v8.21 端点 → 归一化 DTO → 面板或工具消费（D-29、D-30、D-42、D-48、D-56）。
2. **工具链路**：core `ToolDefinition`（含规范 JSON Schema）+ `ToolRegistry` 提供 14 个首期工具定义与执行器，`execute` 统一捕获 `JiraBridgeError` 返回 `ToolResult`（D-51）→ 壳按 `ToolSelectionPolicy` 过滤（默认全量 14 个）→ dsh host 用 `ctx.tools.register` 注册全部 14 个 core 工具与 3 个 `jira_panel_*` 绑定工具，或 MCP `tools/list` 注册 → 调用统一进入 core service（D-28、D-31）。
3. **面板链路**：dsh 壳 host 向 dsh 注册右侧栏/全局侧栏/设置页/插件页入口（槽位不可用则跳过该入口并记录 warn，D-57）→ `workspaceRegistry` 解析当前工作区 → dsh 壳查 `workspaceBindings` → 有绑定才调用 core `searchIssues(scope)` → 页签式面板（面板内 `issues` tab）渲染 Issue 列表 → 点击行进入只读详情（wiki 受限 HTML 渲染消毒、附件与跳转链接）；写操作由 AI 经已注册的 core 写工具完成，成功后触发面板刷新（D-18、D-38、D-58、D-43）。
4. **凭据链路**：dsh 壳实现 `CredentialsProvider`/`ConfigStore`/`Logger`（或经 `CoreContext.credential` 直连旁路）→ core 在调用前解析认证信息构造 profile client；MCP 非回环每请求携带 `X-Jira-PAT` 不存会话，经 `CoreContext.credential.boundBaseUrl` 绑定会话连接地址，与 MCP 服务端 `Authorization` 分属两层独立通道（D-29、D-33、D-34、D-52）。

## 边界约定

| 边界 | core 侧 | 壳侧 |
|---|---|---|
| 查询范围 | `JiraQueryScope`（`projectKey`/`jql`）、`normalizeScope` | 工作区/分组 → scope 的映射与解析 |
| 连接与凭据 | `JiraConnectionConfig`、`JiraCredential`（含可选 `boundBaseUrl`）、`CoreContext`、异步 `CredentialsProvider.resolve(connectionName?, requestScope?)` | 连接持久化、credential-ref、MCP 会话连接地址 |
| 配置 | 无配置文件；仅类型定义 | 各自持久化与配置入口（见 `07`） |
| 工具 | 14 个定义、规范 JSON Schema、执行器、`ToolResult` | 注册策略、宿主注册与调用适配（dsh 注册 14 个 core 工具；MCP 派生 `tools/list`） |
| 版本差异 | `JiraApiProfile` + DTO 归一化 | 仅透传预留配置位，首期 UI 不暴露 |
| 会话（MCP） | 不感知会话；`requestScope` 不透明、凭据校验绑定地址 | mcp-server 持有 `session.ttlMs`/`maxSessions` 配置与 `Mcp-Session-Id` |

## 关键不变量

- core 零 dsh/agent 依赖，CI 硬校验依赖方向（C-01）。
- 三个 port 全可选；port 或凭据缺失时工具仍注册，调用返回 `capability_unavailable`（D-32）。
- 未绑定工作区不查询、不展示记录（C-05）。
- 工具注册策略首期全量，未来可切 allowlist，不改 core（C-04）；dsh 首期必须将 14 个 core 工具注册进宿主运行时。
- MCP 服务端鉴权与 Jira PAT 独立、强制会话下发；非回环每请求携带 `X-Jira-PAT` 且不存会话；PAT 绑定会话连接 `baseUrl`；条件 Origin 校验（D-34~D-37、D-52、D-53）。
- `settings.update` 不写 `workspaceBindings`；绑定唯一经 `bindings.update` 按 `workspaceId` 合并（D-55）。

对应决策：D-01~D-12、D-18、D-22、D-26~D-60。
