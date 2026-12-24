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

- 依赖方向严格为 `壳 → core`，core 源码不得 import 任何壳包或宿主类型（D-06）。
- core 导出类型、service、tool 定义与 port 接口供壳调用；壳实现 port 并注入，属于依赖倒置，不构成反向依赖。
- `mcp-server` 为独立可选包，与 `dsh-jira-panel` 无依赖关系。

## 核心链路

1. **查询链路**：壳解析出 `JiraQueryScope`（`{ projectKey? | jql? }`）→ core `normalizeScope` 校验与转义 → `JiraApiProfile` 路由到 DC v8.21 端点 → 归一化 DTO → 面板或工具消费。
2. **工具链路**：core `ToolDefinition` + `ToolRegistry` 提供定义与执行器 → 壳按 `ToolSelectionPolicy` 过滤 → dsh `ctx.tools.register` 或 MCP `tools/list` 注册 → 调用统一进入 core service。
3. **面板链路**：dsh `workspaceRegistry` 解析当前工作区 → dsh 壳查 `workspaceBindings` → 有绑定才调用 core `searchIssues(scope)` → 页签式面板渲染 Issue 列表 → 点击行进入详情 → 详情操作先查依赖只读查询再执行写操作。
4. **凭据链路**：壳实现 `CredentialsProvider` → core 在调用前解析认证信息构造 profile client → token 不进 core 配置、不进 DTO 日志。

## 边界约定

| 边界 | core 侧 | 壳侧 |
|---|---|---|
| 查询范围 | `JiraQueryScope`（`projectKey`/`jql`） | 工作区/分组 → scope 的映射与解析 |
| 配置 | 无配置文件；仅类型定义 | 各自持久化与配置入口（见 `07`） |
| 凭据 | `CredentialsProvider` 接口 | credential-ref 或服务器凭据存储 |
| 工具 | 定义、元数据、执行器 | 注册策略与宿主适配 |
| 版本差异 | `JiraApiProfile` + DTO 归一化 | 仅透传预留配置位，首期 UI 不暴露 |

## 关键不变量

- core 零 dsh/agent 依赖，CI 校验依赖方向。
- 三个 port 全可选；缺失时 core 不抛错、能力降级。
- 未绑定工作区不查询、不展示记录。
- 工具注册策略首期全量，未来可切 allowlist，不改 core。

对应决策：D-01~D-08、D-18、D-22。
