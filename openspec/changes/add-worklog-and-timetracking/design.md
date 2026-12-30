# Design: Jira 时间跟踪汇总与工作日志读写能力

## Context

`@jira-bridge/core` 面向 Jira REST API v2（Data Center v8.21.0 profile，并保留向 Cloud v3 扩展的 DTO 抽象）。Jira 的工作日志（`worklog`）与评论（`comment`）是相互独立的标准子资源：
- 汇总工时位于 Issue 字段 `fields.timetracking`（包含在 `*navigable` 中）；
- 工作日志明细位于 `GET /rest/api/2/issue/{key}/worklog`，登记位于 `POST /rest/api/2/issue/{key}/worklog`；
- 工作日志中的 `comment` 字段仅归属该条工作日志，**不会**创建 Issue 评论。

## Goals / Non-Goals

**Goals:**
- `getIssue` 在详情模式下自动解析并返回结构化的 `Issue.timeTracking`（若站点未开启或无工时数据则省略）。
- 提供 `getWorklogs` 与 `addWorklog` 两个标准服务方法及对应的 `jira_get_worklogs` / `jira_add_worklog` AI 工具。
- `addWorklog` 直接发起单次 `POST`，严禁在内部先发 `GET` 查询（避免多余请求）；在工具描述中亦明确告知 AI 可直接调用 `jira_add_worklog` 登记工时。
- 自动兼容 Jira DC v2 对 `started` 时间格式的严格要求，避免常见 400 错误。
- 工具返回结果统一经过 `redactToolValue` 脱敏，防止工作说明中误粘贴凭据泄漏给模型。

**Non-Goals:**
- 不提供 `updateWorklog` / `deleteWorklog` 写能力（遵循只增不删安全边界）。
- 不接入 Tempo Timesheets 等第三方工时插件 API。

## Decisions

### 1. 结构化 `Issue.timeTracking`（而非塞进 `Issue.fields`）

- `rawFields.timetracking` 是一个复合对象（`{ originalEstimate, remainingEstimate, timeSpent, originalEstimateSeconds, remainingEstimateSeconds, timeSpentSeconds }`）。
- 若将其放入通用 `fields` 记录，前端通用字段渲染器只能按未知对象序列化；因此直接提升为 `Issue` 上的一等可选字段 `timeTracking?: TimeTracking`。
- 当 `rawFields.timetracking` 为空对象或所有字段均为空时，`issue.timeTracking` 保持 `undefined`。

### 2. `addWorklog` 单次直写与参数归一化

- **单次 POST**：`POST /rest/api/2/issue/{issueKey}/worklog`，不预先拉取 issue 或 worklog 列表。
- **Query 参数**：
  - `adjustEstimate` 默认 `'auto'`，可选 `'auto' | 'leave' | 'new' | 'manual'`；
  - 仅当 `adjustEstimate === 'new'` 时附加 `newEstimate=<string>`（缺失则校验失败）；
  - 仅当 `adjustEstimate === 'manual'` 时附加 `reduceBy=<string>`（缺失则校验失败）。
- **Body 参数**：
  - `timeSpent`（非空字符串，如 `"2h 30m"`、`"1d"`）或 `timeSpentSeconds`（正整数秒）二选一；若同时传入或均未传入则在 schema/service 层拒绝。
  - `started`（可选）：接受标准 ISO-8601 字符串（如 `2026-12-29T11:00:00+08:00`、`2026-12-29T03:00:00Z` 或 `2026-12-29T11:00:00.000+0800`），由核心层工具函数 `formatJiraStartedTimestamp(raw)` 统一归一化为 Jira DC v2 要求的 `yyyy-MM-dd'T'HH:mm:ss.SSSZ`（如 `2026-12-29T11:00:00.000+0800`，不带时区冒号、末尾带毫秒）；若未提供 `started`，省略该字段由 Jira 服务端使用当前时间。
  - `comment`（可选）：长度 `1..32767`、非纯空白字符；透传至 body 的 `comment`（仅存为工作日志说明，不写评论）。
  - `visibility`（可选）：`{ type: 'group' | 'role', value: string }`。

### 3. `getWorklogs` 分页与上限保护

- 沿用 `getComments` 的安全上限模式：`GET /rest/api/2/issue/{key}/worklog?startAt=<n>&maxResults=<m>`，分页拉取最多 200 条（超限时记录 warn 日志并截断，避免超大 Issue 撑爆内存或上下文）。
- 归一化字段：`id`、`author`（`User`）、`updateAuthor?`（`User`）、`comment`（`string`）、`created`、`updated`、`started`、`timeSpent`、`timeSpentSeconds`、`visibility?`。

### 4. Profile Features 与工具描述

- `dcV821Profile` 声明 `worklog.read` 与 `worklog.write` 两个 feature。
- `jira_add_worklog` 的 tool description 明确说明：
  - 用于直接向 Jira Issue 登记工作日志（仅记录工时与工作说明，不会添加为 Issue 评论）；
  - 无需先调用 `jira_get_worklogs` 或 `jira_get_issue` 查询，已知 Issue Key 和耗时即可直接调用。

## Risks / Trade-offs

- **站点关闭时间跟踪或账号无 `Work On Issues` 权限**：Jira 会返回 `400` / `403` / `404`。核心层复用现有 `JiraError` 映射，AI 工具返回结构化错误，下游面板对 `getWorklogs` 失败静默降级。
- **时区偏移转换**：`formatJiraStartedTimestamp` 若输入带显式偏移（如 `+08:00`），应保留原偏移并仅去掉冒号、补齐 `.000`；若输入 `Z`，转为 `+0000`；非法日期直接抛校验错误。
