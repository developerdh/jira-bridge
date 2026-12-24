# jira-bridge

agent 无关的 Jira 能力层，含 `@jira-bridge/core` 与选装 `@jira-bridge/mcp-server` 两个独立包。core 零 dsh/agent 依赖，DSH 与 MCP 是同一核心之上的两个入口。

## 目录

- `docs/shared/`：**跨仓权威设计基线**（定位、决策台账 D-01~D-25、总体架构、配置归属与硬约束、架构图）
- `docs/core-design.md`、`docs/mcp-design.md`：本仓实现设计与接口契约
- `docs/environment.md`：环境前置、验证入口、跨仓依赖与联调方式
- `docs/reference-facts.md`：Jira API 与 MCP 规范事实
- `openspec/`：能力契约与任务清单（未归档在 `openspec/changes/`，已归档在 `openspec/specs/`）
- `AGENTS.md`：项目规则与跨仓引用约定

## 入口

- 规划基线：`docs/shared/README.md`、`docs/shared/02-decisions.md`
- 开发起点：`docs/environment.md`；当前变更与任务清单由 `openspec list` 查询

下游壳仓 `dsh-jira-panel` 通过 `D-xx` 引用本仓契约，不复制正文。
