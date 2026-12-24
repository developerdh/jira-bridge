# Spec Delta

## Purpose

Defines a shared tool contract, error boundary, and registration policy so dsh and MCP shells expose an identical 14-tool set while allowing future selective tool enablement without changing core.

## ADDED Requirements

### Requirement: 工具定义契约
系统 SHALL 以统一契约描述每个工具的名称、分组、描述、所需能力（仅 `'credentials'`）、所需 profile 特性、规范 JSON Schema 输入结构（`inputSchema`）与执行器 `execute`；全部工具统一支持可选 `connection?: string`（D-28、D-30、D-31、D-51）。

#### Scenario: 读取工具定义
- **WHEN** 外壳查询可用工具定义
- **THEN** 返回包含上述元数据的 14 个工具清单，每个工具均含 `inputSchema`（`type: 'object'`、`additionalProperties: false`）与可选 `connection`

### Requirement: 首期 14 工具全集与默认全量注册
系统 SHALL 默认全量注册以下 14 个工具且不得设置写工具默认关闭开关：`jira_search_issues`、`jira_get_issue`、`jira_get_comments`、`jira_add_comment`、`jira_get_transitions`、`jira_transition_issue`、`jira_assign_issue`、`jira_search_users`、`jira_get_myself`、`jira_list_projects`、`jira_list_statuses`、`jira_list_fields`、`jira_list_issuetypes`、`jira_get_createmeta`；创建 Issue 不在此集合（D-28、D-10）。

#### Scenario: 默认注册
- **WHEN** 宿主未指定注册策略
- **THEN** 恰好注册上述 14 个工具（含三项写工具，不含创建 Issue）

### Requirement: 注册策略扩展
系统 SHALL 支持全量与白名单两种注册模式，切换模式时工具定义与执行行为 MUST 保持一致（D-08）。

#### Scenario: 切换白名单模式
- **WHEN** 注册策略从全量切换为白名单并列出指定工具
- **THEN** 仅列出的工具对外可见，未列出的工具不在选中集合中

### Requirement: 能力约束与稳定工具集
系统 SHALL 在宿主能力缺失时保持 `ToolRegistry` 全集为 14 个，调用受影响工具返回 `ok: false` 且 `error.code` 为 `capability_unavailable` 的 `ToolResult`（D-32、D-51）。

#### Scenario: 无凭据能力的工具集
- **WHEN** 宿主未注入凭据能力且未提供直连凭据
- **THEN** 工具清单返回上述 14 个工具，调用任一需要认证的工具返回 `capability_unavailable`

### Requirement: 错误传播与结果模型
系统 SHALL 在业务/校验层抛出 `JiraBridgeError`，由 `ToolDefinition.execute` 捕获并返回 `ToolResult` 判别联合（`ok: true` 含 `value`；`ok: false` 含 `error: { code, message, detail? }`）；未分类异常 MUST 归一化为 `internal`；参数 JSON Schema 校验失败 MUST 产出 `validation` 的 `ToolResult`（D-49、D-51）。

#### Scenario: 工具执行成功
- **WHEN** 调用参数合法且底层 Jira 请求成功
- **THEN** `execute` 返回 `{ ok: true, value }` 且不抛出未捕获异常

#### Scenario: 工具执行失败
- **WHEN** 调用参数不合法或底层业务校验失败
- **THEN** `execute` 捕获错误并返回 `{ ok: false, error }`，其中 `code` 为 `validation` 或底层归一化错误码

#### Scenario: 未分类异常兜底
- **WHEN** 工具执行过程中发生未分类内部异常
- **THEN** `execute` 返回 `error.code` 为 `internal` 的 `ToolResult`
