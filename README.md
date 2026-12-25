# jira-bridge

面向 Jira Data Center（REST API v2）的能力层，提供 JQL 搜索、Issue 详情与评论、带必填字段校验的状态流转、指派，以及用户/项目/状态/字段/问题类型/创建元数据只读查询。`@jira-bridge/core` 统一提供 14 个工具与稳定对外契约，选装 `@jira-bridge/mcp-server` 提供 Streamable HTTP MCP 入口；dsh 插件与 MCP 共用同一核心，内置 PAT 鉴权、多连接与凭据地址隔离。

## 目录

- `docs/shared/`：**跨仓权威设计基线**（定位、总体架构、配置归属与 `C-01`~`C-15` 硬约束、架构图）
- `docs/core-contract.md`：随 `@jira-bridge/core` 同版本发布的对外契约（DTO、Ports、CoreContext、公开类型、错误模型、14 工具规范 JSON Schema、错误码、数值上限）
- `docs/core-design.md`、`docs/mcp-design.md`：本仓实现设计
- `docs/environment.md`：环境前置、验证入口、跨仓依赖与联调方式（Node >= 22、pnpm >= 10）
- `docs/reference-facts.md`：Jira API 与 MCP 规范事实
- `openspec/`：能力规格与任务清单（未归档在 `openspec/changes/`，已归档在 `openspec/specs/`）
- `AGENTS.md`：项目规则与跨仓引用约定

## 入口

- 权威基线与契约：`docs/shared/README.md`、`docs/core-contract.md`、`docs/shared/07-config-and-constraints.md`
- 开发起点：`docs/environment.md`；当前变更与任务清单由 `openspec list` 查询

下游壳仓 `dsh-jira-panel` 以其 `package.json` 精确依赖的 `@jira-bridge/core` 版本为锚点，随包核对 `core-contract.md` 与 `07-config-and-constraints.md` 两份规范文件，不复制正文（C-15）。
