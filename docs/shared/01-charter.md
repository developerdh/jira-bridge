# 项目定位与边界

## 目标

为 deepseek-harness（dsh）提供一个基于 Jira 的侧边栏面板与工具集，同时把 Jira 访问能力沉淀为与 agent 无关的 core，使 DSH 与 MCP 成为同一核心之上的两个入口。

## 两项目划分

| 项目 | 目录 | 内容 | 依赖 |
|---|---|---|---|
| `jira-bridge` | `jira-bridge/` | `@jira-bridge/core`、`@jira-bridge/mcp-server` 两个独立包；MCP 为选装 | 无 agent 依赖 |
| dsh 壳 | `dsh-jira-panel/` | dsh 插件 host + client 注入壳 | 仅 `@jira-bridge/core` |

- 包边界等同仓库边界：两个子目录是未来拆分为独立仓库的天然切分点，拆分不需要改架构。
- `@jira-bridge/core` 与 `@jira-bridge/mcp-server` 相互独立，MCP 按需要选装，core 不依赖 MCP。
- 未来扩展其它 agent 插件时，新增独立壳项目依赖 `@jira-bridge/core` 即可，core 不动。

## 范围

- 数据源：直连 Jira REST API。首期实装 Data Center v8.21.0（REST v2）；Cloud v3 仅预留 profile 接口与配置位。
- 能力：JQL 搜索、Issue 详情与评论、依赖查询闭环、添加评论、流转状态、指派。
- 界面：dsh 侧边栏页签式面板，按工作区绑定展示 Issue 列表并支持详情钻取与操作；配置页与面板内均可维护绑定。
- 入口：dsh 插件工具 + 可选 MCP server（Streamable HTTP）；工具定义归 core，外壳只做注册映射。

## 非目标

- 首期不实装 Jira Cloud v3（无验证环境）。
- 首期不实现创建 Issue，不提供 Agile Board/Sprint 视图。
- 不引入 Atlassian MCP 或任何中间层代理。

参见 `02-decisions.md` 获取完整决策台账。
