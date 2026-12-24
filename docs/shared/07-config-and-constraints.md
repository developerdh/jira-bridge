# 配置归属与不可违背约束

## 配置字段归属

| 项目 | 配置项 | 说明 |
|---|---|---|
| `dsh-jira-panel` | `connections[]` | 命名连接列表：`name`、URL、`auth`、超时；配置页首期只呈现单连接，模型支持多连接 |
| `dsh-jira-panel` | `defaultConnection` | 默认连接名 |
| `dsh-jira-panel` | `workspaceBindings` | `Record<workspaceId, { projectKey? \| jql? }>`，仅 dsh 壳持有 |
| `dsh-jira-panel` | `panel.defaultWidth` | 面板默认宽度 |
| `dsh-jira-panel` | `panel.refreshIntervalMs` | 面板可见时刷新间隔 |
| `dsh-jira-panel` | token | 走 `ctx.credentials` credential-ref，不进 Config |
| `@jira-bridge/mcp-server` | `host` / `port` | 默认 `127.0.0.1`；服务器模式需 TLS 反代 |
| `@jira-bridge/mcp-server` | `auth` | 非回环强制鉴权配置 |
| `@jira-bridge/mcp-server` | `connections` | 传给 core 的 Jira 连接配置 |
| `@jira-bridge/mcp-server` | `toolPolicy` | `mode: 'all' \| 'allowlist'` + `enabledTools` |
| `@jira-bridge/core` | **无** | 仅定义 `JiraConnectionConfig`、`JiraQueryScope` 类型与 port 接口，不持有配置文件 |

连接配置预留 `apiVersion/deploymentMode` 字段，首期 UI 不暴露（D-03）。

## 不可违背约束

| ID | 约束 | 校验要点 |
|---|---|---|
| C-01 | core 零 dsh/agent 依赖，依赖方向仅 `壳 → core` | `packages/core/package.json` 无壳依赖；CI 依赖方向检查 |
| C-02 | core 不含工作区/分组/会话等壳概念 | core 源码与 DTO 中无 `workspaceId`、`sessionId`、`ctx.workspaceRegistry` |
| C-03 | 三个 port 全可选；缺失不抛初始化异常 | 部分注入/全不注入的构造单测；受影响能力降级 |
| C-04 | 工具注册首期全量，不设写工具默认关闭开关 | 注册策略默认 `mode:'all'`；保留 `allowlist` 切换接口 |
| C-05 | 未绑定工作区不查询、不展示 Issue 记录 | 无全局默认 JQL 回落；面板显示未绑定空态 |
| C-06 | `projectKey` 与 `jql` 互斥且经 core 统一转义 | `normalizeScope` / `escapeJqlLiteral` 为唯一入口；两壳不得各自拼接 |
| C-07 | 自定义字段不写死 `customfield_*` ID | 经 `/field` 映射解析 |
| C-08 | 写操作先查依赖只读查询 | 流转先查 `transitions`；指派先查 `user/search`；评论先查 issue/comment |
| C-09 | MCP 非回环监听必须鉴权并校验 `Origin` | 默认 `127.0.0.1`；服务器模式强制校验 |
| C-10 | 配置页与面板内绑定入口共用同一读写函数 | 不维护两份绑定状态 |
| C-11 | dsh 插件 ID / 槽位 key / 快捷键与已装插件隔离 | 避让 `dsh-jenkins-panel`、`dsh-jira-tasks` |

对应决策：D-03、D-06~D-10、D-12、D-14、D-18、D-22。
