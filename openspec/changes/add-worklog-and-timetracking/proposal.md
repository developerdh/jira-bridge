# Proposal: 新增 Jira 时间跟踪汇总与工作日志读写能力

## Why

Jira 原生内置了标准的时间跟踪（Time Tracking）与工作日志（Worklog）功能，用于记录 Issue 的预估工时、剩余估算与已登记工作明细。目前 `@jira-bridge/core` 存在两处缺口：

1. `getIssue` 在详情归一化阶段通过系统字段白名单过滤了 `timetracking`，导致调用方与下游面板无法看到 Issue 的工时汇总；
2. 尚未封装标准 Worklog REST API（`GET/POST /rest/api/2/issue/{key}/worklog`），AI 无法直接查询或登记工作日志。

本次变更在 `@jira-bridge/core` 中补齐时间跟踪 DTO、工作日志查询/新增服务与 AI 工具（并自动通过 MCP 暴露），供 AI 对话登记工时及下游 `dsh-jira-panel` 只读展示。

## What Changes

- **DTO 与详情工时汇总**：在 `packages/core/src/dto/types.ts` 新增 `TimeTracking`、`Worklog`、`WorklogVisibility`、`AddWorklogInput`；在 `normalizers.ts` 详情模式下将 `rawFields.timetracking` 归一化为结构化的 `Issue.timeTracking`。
- **Worklog 查询与新增服务**：在 `dcV821Profile.ts` 与 `jiraServices.ts` 中新增 `getWorklogs(key, ctx)`（`GET /rest/api/2/issue/{key}/worklog`，上限 200 条）与 `addWorklog(key, input, ctx)`（直接 `POST /rest/api/2/issue/{key}/worklog`，**不做额外前置查询**，自动将 `started` 标准化为 Jira DC v2 要求的 `yyyy-MM-dd'T'HH:mm:ss.SSSZ` 格式）。
- **AI 工具注册与校验**：在 `tools/registry.ts` 与 `tools/schemas.ts` 中新增：
  - `jira_get_worklogs`（`read` 组）：查询指定 Issue 的工作日志列表，结果经 `redactToolValue` 脱敏；
  - `jira_add_worklog`（`write` 组）：直接登记工作日志（无需预先查询），支持 `timeSpent` / `timeSpentSeconds`（二选一）、`started`、`comment`、`adjustEstimate`（`auto` / `leave` / `new` / `manual`）及条件必填的 `newEstimate` / `reduceBy`、`visibility`。
- **明确边界**：仅支持查询与新增，不提供修改或删除工作日志的写工具（延续 `jira_add_comment` 的只增不删安全边界）。

## Capabilities

### Modified Capabilities

- `jira-services`: 扩展 `Issue` 详情结构化 `timeTracking` 字段，新增 `getWorklogs` 与 `addWorklog` 服务方法及对应 profile features（`worklog.read`、`worklog.write`）。
- `core-tool-registry`: 注册 `jira_get_worklogs` 与 `jira_add_worklog` 两个核心工具及 JSON Schema 校验规则，并明确 AI 直接登记无需先查。

## Impact

- **受影响文件**：
  - `packages/core/src/dto/types.ts`
  - `packages/core/src/profile/normalizers.ts`
  - `packages/core/src/profile/dcV821Profile.ts`
  - `packages/core/src/services/jiraServices.ts`
  - `packages/core/src/tools/schemas.ts`
  - `packages/core/src/tools/registry.ts`
  - `packages/core/src/index.ts`
  - `docs/core-contract.md`、`README.md`、`CHANGELOG.md`
  - `packages/core/test/` 对应单元测试
- **向下游交付**：`@jira-bridge/core` 发布新版本（如 `0.1.2`）供 `dsh-jira-panel` 依赖接入。
