# 配置归属与不可违背约束

## 配置字段归属

| 项目 | 配置项 | 说明 |
|---|---|---|
| `dsh-jira-panel` | `connections[]` | 命名连接列表：`name`、URL、`authRef`、`timeoutMs`、`deploymentMode?`、`apiVersion?`；配置页首期只呈现单连接，模型支持多连接 |
| `dsh-jira-panel` | `defaultConnection` | 默认连接名 |
| `dsh-jira-panel` | `workspaceBindings` | `Record<workspaceId, { projectKey? \| jql? }>`，仅 dsh 壳持有；按 `workspaceId` 合并写入 |
| `dsh-jira-panel` | `panel.defaultWidth` | 面板默认宽度 |
| `dsh-jira-panel` | `panel.refreshIntervalMs` | 面板可见时刷新间隔 |
| `dsh-jira-panel` | token | 走 `ctx.credentials` credential-ref，不进 Config |
| `@jira-bridge/mcp-server` | `host` / `port` | 默认 `127.0.0.1`；服务器模式需 TLS 反代 |
| `@jira-bridge/mcp-server` | `auth` | `type: 'bearer'`、`tokens: Array<{ token, label? }>`、`allowedOrigins: string[]`（默认空）；非回环强制鉴权 |
| `@jira-bridge/mcp-server` | `connections` | 回环模式传给 core 的 Jira 连接配置；服务器模式仅作命名连接地址白名单（只读取 `name`/`baseUrl`/`timeoutMs`/`apiVersion`/`deploymentMode`，凭据字段忽略），未传 `X-Jira-Connection` 取首项（D-52） |
| `@jira-bridge/mcp-server` | `session` | `ttlMs?: number`（活动会话空闲过期窗口，滑动续期，默认 `1800000`，范围 `60000~86400000`）；`maxSessions?: number`（活动会话数上限，默认 `100`，范围 `1~10000`）；均为整数，越界或非整数拒绝启动（D-54） |
| `@jira-bridge/mcp-server` | `toolPolicy` | `mode: 'all' \| 'allowlist'` + `enabledTools`，首期服务器全局粒度 |
| `@jira-bridge/core` | **无** | 仅定义 `JiraConnectionConfig`、`JiraQueryScope`、`CoreContext` 类型与 port 接口，不持有配置文件 |

连接配置预留 `apiVersion/deploymentMode` 字段，首期 UI 不暴露（D-03）。

## 不可违背约束

| ID | 约束 | 校验要点 |
|---|---|---|
| C-01 | core 零 dsh/agent 依赖，依赖方向仅 `壳 → core` | `packages/core/package.json` 无壳依赖；CI 依赖方向硬检查 |
| C-02 | core 不含工作区/分组/会话等壳概念 | core 源码与 DTO 中无 `workspaceId`、`sessionId`、`ctx.workspaceRegistry`；`requestScope` 为不透明值 |
| C-03 | 三个 port 全可选；缺失不抛初始化异常，工具仍注册 | 部分注入/全不注入构造单测；调用返回 `capability_unavailable`（D-32、D-51） |
| C-04 | 工具注册首期全量，不设写工具默认关闭开关；dsh 壳将 core 14 工具注册进宿主工具运行时 | 注册策略默认 `mode:'all'`；保留 `allowlist` 切换接口；dsh 壳 host 从 core `ToolRegistry` 取 14 工具注册（D-28、D-38） |
| C-05 | 未绑定工作区不查询、不展示 Issue 记录 | 无全局默认 JQL 回落；面板显示未绑定空态 |
| C-06 | `projectKey` 与 `jql` 互斥且经 core 统一转义 | `normalizeScope` / `escapeJqlLiteral` 为唯一入口；非法 `projectKey` 固定拒绝（D-12） |
| C-07 | 自定义字段不写死 `customfield_*` ID | 经 `/field` 映射解析；按 `schemaType` 归一化；`fields` 动态白名单见 D-56 |
| C-08 | 写操作所需候选由 core 只读查询提供，调用方先查后写；写操作不重复预查 | 评论写不预查；指派仅 `toCurrentUser` 解析 `/myself`；`jira_transition_issue` 内部读取一次 transitions 元数据做本地校验（D-39、D-50） |
| C-09 | MCP 非回环监听强制鉴权，Origin 条件校验 | 默认 `127.0.0.1`；非回环 `Authorization` 必填；带 Origin 须命中 `auth.allowedOrigins`，无 Origin 经鉴权放行；回环 `Authorization` 可缺省、携带须命中 `auth.tokens` 否则 401（D-36、D-53） |
| C-10 | 配置页与面板内绑定入口共用同一读写函数；绑定写入唯一经 `bindings.update` 按 `workspaceId` 合并 | 不维护两份绑定状态；`settings.update` 不含 `workspaceBindings`（D-47、D-55） |
| C-11 | dsh 插件 ID / 槽位 key / 快捷键与已装插件隔离 | 避让 `dsh-jenkins-panel`、`dsh-jira-tasks`；快捷键组合见 D-46 |
| C-12 | MCP 服务端鉴权与 Jira PAT 独立，强制会话下发 | `Authorization` 仅 MCP 令牌；非回环每请求携带 `X-Jira-PAT` 且不存会话/不落日志；`Mcp-Session-Id` 必下发并校验（D-34、D-35、D-52） |
| C-13 | 服务器模式禁用共享 Jira PAT，会话 PAT 绑定连接 `baseUrl` | 非回环监听 `connections` 仅作地址白名单；非回环客户端须每请求提供自有 `X-Jira-PAT`；凭据 `boundBaseUrl` 与选定连接不一致返回 `validation`（D-37、D-52） |
| C-14 | 面板只读 + 跳转链接，写操作由 AI 经 core 工具完成 | 详情无写操作入口；附件与 wiki 附件语法均为完整链接文本（D-38、D-43、D-58） |
| C-15 | 契约、决策台账与约束表随 core 包发布，壳 CI 校验仅警告不阻断 | prepack 复制三份文件；壳 `package.json` 精确依赖为版本锚点；依赖方向硬检查保留；契约与 `D-xx` 锚点校验 exit 0（D-27、D-60） |

对应决策：D-03、D-06~D-12、D-14、D-18、D-22、D-26~D-60。
