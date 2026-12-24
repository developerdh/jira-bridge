# Proposal

## Why

Jira 访问能力需要同时支撑 dsh 面板与选装 MCP 入口，且必须与具体 agent 解耦，避免同一能力在多入口重复实现与重复修复。以 Jira Data Center v8.21.0 为目标基线（端到端验证待具备实例后执行）建立 agent 无关的 core 与选装 MCP server，是两仓并行推进的前提。

## What Changes

- 建立 `@jira-bridge/core`（初始版本 `0.1.0`，D-60）：零 dsh/agent 依赖，单向被壳依赖（D-01、D-06）。
- 建立 `JiraApiProfile` 抽象与 `dc-v8.21` 实装；Cloud v3 仅预留接口与配置位（D-02、D-03、D-48）。
- 定义 `JiraConnectionConfig`、`JiraCredential`（含 `boundBaseUrl`）、`CoreContext`、公开类型与三个全可选异步 port；错误由业务层 throw `JiraBridgeError`、工具执行器返回 `ToolResult`；port 或凭据缺失时工具仍注册，调用返回 `capability_unavailable`（D-29、D-31~D-33、D-51、D-52）。
- 建立 `JiraQueryScope` 归一化与 JQL 安全规则，非法 `projectKey` 固定拒绝；`fields` 动态白名单、默认 11 项系统字段与搜索超时关系见契约（D-12、D-42、D-56）。
- 建立只读查询闭环与写操作服务：评论、带必填字段的完整状态流转（内部读一次元数据做本地校验，`hasDefaultValue` 豁免、`screenFields` 限定）、指派；创建 Issue 仅 service 声明（D-09~D-11、D-38~D-40、D-42、D-50、D-59）。
- 建立 `ToolDefinition`/`ToolRegistry`/`ToolSelectionPolicy` 与 14 工具规范 JSON Schema，首期 14 工具全量注册、预留 allowlist（D-08、D-28、D-30、D-51）。
- 建立选装 `@jira-bridge/mcp-server`：Streamable HTTP、强制会话下发、两层独立鉴权、每请求 `X-Jira-PAT` 不存会话、会话凭据绑定 `baseUrl`、可选配置 `session.ttlMs`/`session.maxSessions`、条件 Origin 校验、可配 host 支持服务器部署（D-13~D-15、D-34~D-37、D-49、D-52~D-54）。
- core 对外契约、决策台账与约束表经 prepack 随 `@jira-bridge/core` 同版本发布；壳 CI 校验仅警告（D-26、D-27、D-60）。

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
- 依赖 `@jira-bridge/core` 的下游壳（含 `dsh-jira-panel`）以 `D-xx` 引用、以壳 `package.json` 精确依赖版本核对随包契约、决策台账与约束表（D-60）。
- 不引入 Atlassian MCP 或任何中间层代理。
