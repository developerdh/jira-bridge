# jira-services Specification (Delta)

## ADDED Requirements

### Requirement: Issue 详情归一化包含结构化时间跟踪汇总

`getIssue` 在详情模式下 SHALL 解析 Jira 返回的 `fields.timetracking` 对象并映射为 `Issue.timeTracking`（含 `originalEstimate`、`remainingEstimate`、`timeSpent` 及对应的秒数字段）；当 `timetracking` 缺失或所有子字段均为空时，`Issue.timeTracking` MUST 为 `undefined`。

#### Scenario: Issue 含有效工时数据时返回 timeTracking
- **WHEN** `getIssue` 获取一个已设置预估或已登记工时的 Issue
- **THEN** 返回的 `Issue.timeTracking` 包含非空的格式化耗时字符串与对应秒数

#### Scenario: Issue 无工时数据时省略 timeTracking
- **WHEN** Jira 返回的 `fields.timetracking` 为空对象 `{}` 或未返回
- **THEN** 返回的 `Issue.timeTracking` 为 `undefined`

### Requirement: 查询 Issue 工作日志列表

服务层 SHALL 提供 `getWorklogs(key, ctx, connection?)` 方法，调用 `GET /rest/api/2/issue/{key}/worklog` 并返回归一化后的 `Worklog[]` 列表（单次最多拉取 200 条，超限时截断并记录警告日志）。

#### Scenario: 正常拉取并归一化工作日志
- **WHEN** 调用 `getWorklogs('PROJ-1')`
- **THEN** 返回包含 `id`、`author`、`comment`、`started`、`created`、`updated`、`timeSpent`、`timeSpentSeconds` 的 `Worklog[]`

### Requirement: 直接登记 Issue 工作日志（无前置查询）

服务层 SHALL 提供 `addWorklog(key, input, ctx, connection?)` 方法，直接向 `POST /rest/api/2/issue/{key}/worklog` 提交单次写请求，MUST NOT 在提交前额外发起 `GET` 查询。方法 SHALL 校验：
- `timeSpent` 与 `timeSpentSeconds` 必须且只能提供其一；
- `adjustEstimate` 默认为 `'auto'`；为 `'new'` 时 `newEstimate` 必填；为 `'manual'` 时 `reduceBy` 必填；
- 若提供 `started`，SHALL 自动标准化为 Jira REST v2 兼容格式 `yyyy-MM-dd'T'HH:mm:ss.SSSZ`（如 `2026-12-29T11:00:00.000+0800`）。

#### Scenario: 仅凭 Key 与耗时直接登记工作日志
- **WHEN** 调用 `addWorklog('PROJ-1', { timeSpent: '2h 30m', comment: '排查缓存竞态' })`
- **THEN** 仅发起一次 `POST /rest/api/2/issue/PROJ-1/worklog?adjustEstimate=auto` 请求
- **AND** 返回新建的归一化 `Worklog` 对象

#### Scenario: ISO 带冒号时区自动转换为 Jira DC v2 格式
- **WHEN** 调用 `addWorklog` 传入 `started: '2026-12-29T11:00:00+08:00'`
- **THEN** 发送给 Jira 的请求体中 `started` 为 `'2026-12-29T11:00:00.000+0800'`

#### Scenario: 条件必填参数缺失时拒绝请求
- **WHEN** 调用 `addWorklog` 传入 `adjustEstimate: 'new'` 但未提供 `newEstimate`
- **THEN** 直接抛出参数校验错误，不发起网络请求
