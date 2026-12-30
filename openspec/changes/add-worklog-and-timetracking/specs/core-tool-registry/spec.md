# core-tool-registry Specification (Delta)

## ADDED Requirements

### Requirement: 注册工作日志查询与新增 AI 工具

核心工具注册表 SHALL 注册以下两个工具并随 `@jira-bridge/mcp-server` 自动暴露：
1. `jira_get_worklogs`（`group: 'read'`，`requiredProfileFeatures: ['worklog.read']`）：按 `key` 查询 Issue 的工作日志列表，返回结果 MUST 经 `redactToolValue` 脱敏。
2. `jira_add_worklog`（`group: 'write'`，`requiredProfileFeatures: ['worklog.write']`）：直接向指定 Issue 登记工作日志（无需先调用查询工具），返回结果 MUST 经 `redactToolValue` 脱敏。

注册表 MUST NOT 在本次变更中暴露修改或删除工作日志的写工具。

#### Scenario: 通过 jira_add_worklog 直接登记工时
- **WHEN** 模型调用 `jira_add_worklog` 并传入 `{ key: 'PROJ-1', timeSpent: '1h', comment: '完成联调' }`
- **THEN** 工具校验参数后直接调用 `services.addWorklog`，返回 `{ ok: true, value: <Worklog> }`
- **AND** 若 `comment` 中包含敏感凭据，返回值中对应字段已被脱敏

#### Scenario: 通过 jira_get_worklogs 查询工作日志
- **WHEN** 模型调用 `jira_get_worklogs` 并传入 `{ key: 'PROJ-1' }`
- **THEN** 工具调用 `services.getWorklogs` 并返回经脱敏的 `{ ok: true, value: <Worklog[]> }`
