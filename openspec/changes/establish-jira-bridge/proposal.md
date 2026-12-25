# Proposal

## Why

Jira 访问能力需要同时支撑 dsh 面板与选装 MCP 入口，且必须与具体 agent 解耦，避免同一能力在多入口重复实现与重复修复。以 Jira Data Center v8.21.0 为目标基线（端到端验证待具备实例后执行）建立 agent 无关的 core 与选装 MCP server，是两仓并行推进的前提。

## What Changes

- `@jira-bridge/core`（初始版本 `0.1.0`）SHALL 保持零 dsh/agent 依赖并仅被壳单向依赖（C-01）。
- 系统 SHALL 提供 `JiraApiProfile` 抽象与 `dc-v8.21` 实装，强制 `redirect: 'manual'` 并将 3xx/非 JSON SSO 响应归一化；Cloud v3 仅预留接口与配置位，首期 MUST NOT 实装未验证请求逻辑。
- core SHALL 定义 `JiraConnectionConfig`、`JiraCredential`（含 `boundBaseUrl`）、`CoreContext`、公开类型与三个全可选异步 port；业务/校验层抛出 `JiraBridgeError`、工具执行器返回 `ToolResult`；port 或凭据缺失时工具仍注册，调用 MUST 返回 `capability_unavailable`。
- core SHALL 提供 `JiraQueryScope` 归一化与 JQL 安全规则，非法 `projectKey` MUST 固定拒绝；`fields` 动态白名单采用并集语义并以规范化 `baseUrl` 缓存（TTL 15 分钟 + 并发单飞，不因单个非法字段击穿），列表默认 9 项轻量字段（不拉 `description`/`attachment`）、默认 `maxResults` 30 且 `Page<T>` 含 `hasMore`。
- core SHALL 提供只读查询闭环与写操作服务：`getIssue` 支持可选 `fields`，默认返回 11 项详情基础字段 + 8 个非空扩展系统字段 + 全部非空自定义字段（过滤 LexoRank），`Issue.fields` 为自描述 `IssueFieldValue`；`searchUsers` 支持 `maxResults`（默认 20，1~50），`getComments` 内部翻页上限 200 条，`addComment` 限 1~32767 字符且非纯空白，带必填字段的完整状态流转含 `schemaItems`/扩展支持类型清单与本地前置校验，`assignIssue` 首期不支持取消指派；创建 Issue 仅 service 声明。
- core SHALL 提供 `ToolDefinition`/`ToolRegistry`/`ToolSelectionPolicy` 与 14 工具规范 JSON Schema，首期 14 工具全量注册、预留 allowlist。
- 选装 `@jira-bridge/mcp-server` SHALL 提供 Streamable HTTP、强制会话下发、两层独立鉴权（`auth.tokens` 常量时间比对）、非回环 `initialize`/`tools/call` 强制 `X-Jira-PAT`（`DELETE`/`tools/list`/`notifications/initialized`/`ping` 豁免）且不存会话、`tools/call` 同步注入 `session.connectionName` 与 `boundBaseUrl`、可选配置 `session.ttlMs`/`session.maxSessions`、条件 Origin 校验（403）与 CORS 预检、请求体上限（1 MiB/413）与协议容错。
- core 对外契约（`docs/core-contract.md`）与硬约束表（`docs/shared/07-config-and-constraints.md`）MUST 经 prepack 随 `@jira-bridge/core` 同版本发布；壳 CI 契约校验仅警告不阻断（C-15）。

## Capabilities

### New Capabilities

- `jira-api-profile`: Jira API 版本 profile 抽象、DC v8.21 实装、Cloud v3 扩展位与错误/状态/字段归一化
- `core-ports`: 宿主能力 port 定义、连接上下文、凭据地址校验与唯一降级行为
- `jira-query`: 查询范围、JQL 特殊字符与注入防护、动态字段白名单与 Issue 搜索
- `jira-services`: Issue/评论/带字段流转/指派与依赖只读查询闭环、创建元数据查询
- `core-tool-registry`: 14 工具定义元数据与规范 JSON Schema、错误传播模型、注册表与注册策略
- `mcp-transport`: MCP 传输与会话抽象、Streamable HTTP 端点、两层鉴权与会话配置
- `mcp-tool-exposure`: MCP 工具列表与调用映射、参数校验、scope 传递与结果序列化

### Modified Capabilities

None.

## Impact

- 新增 `packages/core`、`packages/mcp-server` 两个独立包；MCP 选装，core 不依赖 MCP。
- 依赖 `@jira-bridge/core` 的下游壳（含 `dsh-jira-panel`）以壳 `package.json` 精确依赖版本对齐，并核对随包两份规范文件（`core-contract.md` 与 `07-config-and-constraints.md`，C-15）。
- 不引入 Atlassian MCP 或任何中间层代理。
