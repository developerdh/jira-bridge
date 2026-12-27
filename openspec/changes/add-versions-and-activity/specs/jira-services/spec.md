# Spec Delta

## ADDED Requirements

### Requirement: 项目发布版本列表查询
系统 SHALL 提供无状态的 `listVersions` 服务，校验项目 KEY 合法性后查询项目版本列表，并支持按状态（`unreleased`、`released`、`archived`、`all`）过滤与稳定排序。

#### Scenario: 按状态过滤未发布版本
- **WHEN** 调用 `listVersions` 传入合法 `projectKey` 与 `status: 'unreleased'`
- **THEN** 系统仅返回 `released === false && archived === false` 的版本列表

#### Scenario: 传非法项目 KEY 查询版本
- **WHEN** 调用 `listVersions` 传入空字符串或包含引号、反斜杠等非法字符的 `projectKey`
- **THEN** 系统抛出 `validation` 错误且不发起任何 Jira HTTP 请求

### Requirement: 版本 Issue 计数聚合查询
系统 SHALL 提供无状态的 `getVersionCounts` 服务，校验非空版本 ID 后聚合该版本的修复关联总数、未解决数、已解决数与影响版本数。

#### Scenario: 正常获取版本计数
- **WHEN** 调用 `getVersionCounts` 传入有效 `versionId`
- **THEN** 系统返回包含 `issuesFixedCount`、`issuesUnresolvedCount`、`issuesResolvedCount`（`max(0, issuesFixedCount - issuesUnresolvedCount)`）与 `issuesAffectedCount` 的 `VersionIssueCounts`

#### Scenario: 版本 ID 为空或不存在
- **WHEN** 传入空白 `versionId` 时抛出 `validation` 不发请求，或目标版本在 Jira 中不存在时
- **THEN** 空白输入返回 `validation`；不存在版本由底层归一化抛出 `not-found`

### Requirement: 近期活动流聚合查询
系统 SHALL 提供无状态的 `getActivity` 服务，基于共享 `QueryScope` 单批拉取近期更新的 Issue 及其 `changelog` 与评论，展平为带稳定事件 ID、按时间戳降序排列且去重的 `ActivityEvent[]`，并返回 `nextStartAt`、`watermark` 与 `hasMore` 供调用方翻批；同条历史记录中的多字段变更 MUST 聚合为单条事件。

#### Scenario: 展平创建、变更历史与评论并按时间倒序返回
- **WHEN** 调用 `getActivity` 传入合法 `scope` 及 `startAt`、`maxIssues`
- **THEN** 系统将本批 Issue 的创建、关键字段变更历史与评论展平并去重，按时间倒序返回 `ActivityPage`（含 `items`、`nextStartAt`、`watermark`、`hasMore`），且同一历史记录中的多字段改动合并为一条 `change` 事件

#### Scenario: 按事件类型过滤与条数上限截断
- **WHEN** 调用 `getActivity` 传入 `types` 过滤数组或 `maxEvents` 上限
- **THEN** 系统仅保留匹配类型的事件并在超过 `maxEvents` 时按降序截断返回，同时保留本批 `nextStartAt`、`watermark` 与 `hasMore` 供继续拉取

#### Scenario: 分页参数越界或 scope 非法
- **WHEN** 调用 `getActivity` 传入非法 `scope`、负数 `startAt` 或超出契约上限的 `maxIssues`
- **THEN** 系统抛出 `validation` 错误且不发起任何 Jira HTTP 请求
