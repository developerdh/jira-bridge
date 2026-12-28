# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: 首期 14 工具全集与默认全量注册`
- TO: `### Requirement: 核心 17 工具全集与默认全量注册`

## MODIFIED Requirements

### Requirement: 工具定义契约
系统 SHALL 以统一契约描述每个工具的名称、分组、描述、所需能力（仅 `'credentials'`）、所需 profile 特性、规范 JSON Schema 输入结构（`inputSchema`）与执行器 `execute`；全部工具统一支持可选 `connection?: string`。

#### Scenario: 读取工具定义
- **WHEN** 外壳查询可用工具定义
- **THEN** 返回包含上述元数据的 17 个工具清单，每个工具均含 `inputSchema`（`type: 'object'`、`additionalProperties: false`）与可选 `connection`

### Requirement: 核心 17 工具全集与默认全量注册
系统 SHALL 默认全量注册以下 17 个工具且不得设置写工具默认关闭开关：`jira_search_issues`、`jira_get_issue`、`jira_get_comments`、`jira_add_comment`、`jira_get_transitions`、`jira_transition_issue`、`jira_assign_issue`、`jira_search_users`、`jira_get_myself`、`jira_list_projects`、`jira_list_statuses`、`jira_list_fields`、`jira_list_issuetypes`、`jira_get_createmeta`、`jira_list_versions`、`jira_get_version_counts`、`jira_get_activity`；创建 Issue 不在此集合。

#### Scenario: 默认注册
- **WHEN** 宿主未指定注册策略
- **THEN** 恰好注册上述 17 个工具（含三项写工具与三项新增版本/活动只读工具，不含创建 Issue）

#### Scenario: 通过工具分页查询近期活动
- **WHEN** 调用 `jira_get_activity` 传入合法 `scope` 与分页参数（`startAt`、`maxIssues`、`maxEvents`、`types`）
- **THEN** 返回包含 `items`、`nextStartAt`、`watermark`、`hasMore` 的 `ToolResult`，后续调用可传入 `nextStartAt` 继续翻批

### Requirement: 能力约束与稳定工具集
系统 SHALL 在宿主能力缺失时保持 `ToolRegistry` 全集为 17 个，调用受影响工具返回 `ok: false` 且 `error.code` 为 `capability_unavailable` 的 `ToolResult`。

#### Scenario: 无凭据能力的工具集
- **WHEN** 宿主未注入凭据能力且未提供直连凭据
- **THEN** 工具清单返回上述 17 个工具，调用任一需要认证的工具返回 `capability_unavailable`
