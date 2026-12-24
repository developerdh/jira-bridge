# Proposal

## Why

Jira 访问能力需要同时支撑 dsh 面板与未来的 MCP 入口，且必须与具体 agent 解耦，避免同一能力在多入口重复实现与重复修复。以 Jira Data Center v8.21.0 为已验证基线建立 agent 无关的 core 与选装 MCP server，是两仓并行推进的前提。

## What Changes

- 建立 `@jira-bridge/core`：零 dsh/agent 依赖，单向被壳依赖（D-01、D-06）。
- 建立 `JiraApiProfile` 抽象与 `dc-v8.21` 实装；Cloud v3 仅预留接口与配置位（D-02、D-03）。
- 定义三个全可选宿主 port 与缺失降级语义：不抛初始化异常，受影响能力不注册或返回 `capability_unavailable`（D-07）。
- 建立 `JiraQueryScope` 归一化与 JQL 安全转义，供两壳共用（D-12）。
- 建立只读查询闭环与写操作服务：评论、流转、指派；创建 Issue 仅留接口（D-09~D-11）。
- 建立 `ToolDefinition`/`ToolRegistry`/`ToolSelectionPolicy`，首期全量注册、预留 allowlist（D-08）。
- 建立选装 `@jira-bridge/mcp-server`：Streamable HTTP、`TransportAdapter` + `SessionStore`、会话与鉴权、可配 host 支持服务器部署、参数直传 scope（D-13~D-15）。
- core 包发布时附带决策台账，供下游壳按版本核对锚点（D-24）。

## Capabilities

### New Capabilities

- `jira-api-profile`: Jira API 版本 profile 抽象、DC v8.21 实装、Cloud v3 扩展位与错误归一化
- `core-ports`: 宿主能力 port 定义与缺失时的优雅降级行为
- `jira-query`: 查询范围、JQL 特殊字符与注入防护、Issue 搜索
- `jira-services`: Issue/评论/流转/指派与依赖只读查询闭环、创建元数据查询
- `core-tool-registry`: 工具定义元数据、注册表与注册策略
- `mcp-transport`: MCP 传输与会话抽象、Streamable HTTP 端点、鉴权与部署配置
- `mcp-tool-exposure`: MCP 工具列表与调用映射、参数校验与 scope 传递

### Modified Capabilities

None.

## Impact

- 新增 `packages/core`、`packages/mcp-server` 两个独立包；MCP 选装，core 不依赖 MCP。
- 依赖 `@jira-bridge/core` 的下游壳（含 `dsh-jira-panel`）通过决策编号 `D-xx` 引用本仓契约。
- 不引入 Atlassian MCP 或任何中间层代理。
