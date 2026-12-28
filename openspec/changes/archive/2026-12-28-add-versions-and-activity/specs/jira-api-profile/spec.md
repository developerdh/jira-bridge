# Spec Delta

## ADDED Requirements

### Requirement: 版本列表与计数端点归一化
系统 SHALL 在 `dc-v8.21` API profile 中提供项目发布版本列表与版本 Issue 计数端点访问，将 Jira REST v2 响应归一化为统一的 `ProjectVersion` 与 `VersionIssueCounts` 结构；缺失可选日期或描述字段时保持为 `undefined`。

#### Scenario: 获取项目版本列表
- **WHEN** profile 请求某项目的版本列表
- **THEN** 系统调用 `GET /rest/api/2/project/{projectIdOrKey}/versions` 并返回按字段归一化后的 `ProjectVersion[]`（含 `id`、`name`、`released`、`archived`、`overdue` 及可选 `description`、`startDate`、`releaseDate`）

#### Scenario: 聚合版本关联与未解决 Issue 计数
- **WHEN** profile 请求某版本的 Issue 计数
- **THEN** 系统并发调用 `GET /rest/api/2/version/{id}/relatedIssueCounts` 与 `GET /rest/api/2/version/{id}/unresolvedIssueCount`，并将结果归一化为 `VersionIssueCounts`（`issuesResolvedCount` 为非负差值）

### Requirement: 带 changelog 展开的活动批量检索
系统 SHALL 在 `dc-v8.21` API profile 中提供带 `expand: ["changelog"]` 的单批活动检索能力，固定请求活动聚合所需的最小系统字段集合并按 `updated DESC` 排序，供上层无状态展平活动事件。

#### Scenario: 批量拉取含变更历史与评论的 Issue
- **WHEN** profile 按给定 JQL、起始偏移与单批 Issue 上限执行活动检索
- **THEN** 系统调用 `POST /rest/api/2/search` 传入 `expand: ["changelog"]` 及活动所需系统字段，返回该批 Issue 的基础信息、变更历史与评论原始归一化数据及精确总数
