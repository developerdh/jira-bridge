# 项目定位与边界

## 目标

为 deepseek-harness（dsh）提供一个基于 Jira 的侧边栏面板与工具集，同时把 Jira 访问能力沉淀为与 agent 无关的 core，使 DSH 与 MCP 成为同一核心之上的两个入口。

## 仓库与包划分

| 仓库 | 内容 | 依赖 |
|---|---|---|
| `jira-bridge/` | 两个独立包：`@jira-bridge/core`、`@jira-bridge/mcp-server`（选装） | 无 agent 依赖 |
| `dsh-jira-panel/` | dsh 插件 host + client 注入壳 | 仅 `@jira-bridge/core` |

- 仓库边界：`jira-bridge/` 与 `dsh-jira-panel/` 是两个独立 git 仓。
- 包边界：`jira-bridge/` 内部的 core 与 mcp-server 是两个独立包，MCP 选装，core 不依赖 MCP。
- 依赖方向严格 `壳 → core`；core 零 dsh/agent 依赖，不感知工作区/分组/会话（C-01、C-02）。
- 未来扩展其它 agent 插件时，新增独立壳仓依赖 `@jira-bridge/core` 即可，core 不动。

## 范围

- 数据源：直连 Jira REST API。首期实装 Data Center v8.21.0（REST v2）；Cloud v3 仅预留 profile 接口与配置位。
- 能力：JQL 搜索、Issue 详情与评论、依赖查询闭环、添加评论、带必填字段（含本地 schema 前置校验）的状态流转、指派。
- 界面：dsh 侧边栏页签式面板，按工作区绑定展示 Issue 列表、详情只读展示与跳转 Jira 页面；配置页与面板内均可维护绑定。写操作由 AI agent 经 core 工具完成。
- 入口：dsh 插件工具（host 将 core 17 个工具注册进宿主工具运行时）+ 选装 MCP server（Streamable HTTP，每请求携带 `X-Jira-PAT`）；工具定义归 core，外壳只做注册映射。

## 非目标

- 首期不实装 Jira Cloud v3（无验证环境）。
- 首期不实现创建 Issue、面板写操作入口、富文本编辑框、Agile Board/Sprint 视图、附件代理/上传/下载。
- 不引入 Atlassian MCP 或任何中间层代理。

对外契约见 `docs/core-contract.md`，硬约束见 `07-config-and-constraints.md`，能力行为以各仓 `openspec/` 规格为准。
