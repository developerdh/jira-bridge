## ADDED Requirements

### Requirement: 附件上传工具与组合附件参数
`ToolRegistry` SHALL 注册统一附件工具 `jira_issue_attachment`（支持 `action: 'add' | 'list' | 'delete'`，默认 `'add'`，使核心工具全集达到 20 个并保持默认 `mode: 'all'` 全量注册），并为 `jira_add_comment` 与 `jira_transition_issue` 的规范 JSON Schema 增加可选 `attachments`（`minItems: 1`、`maxItems: 10`）与 `appendAttachmentRefs` 属性；共享校验器 `validateToolInput` MUST 支持数组 `minItems` 与 `maxItems` 约束。

#### Scenario: 注册表暴露 20 个工具且含 jira_issue_attachment
- **WHEN** 外壳以默认全量策略读取 `core.tools.list()` 与 `TOOL_INPUT_SCHEMAS`
- **THEN** 返回恰好 20 个工具定义（含 `jira_issue_attachment`），每个工具均含 `additionalProperties: false` 与可选 `connection`

#### Scenario: 空附件数组或超限附件数组被 Schema 拒绝
- **WHEN** 调用 `jira_issue_attachment`、`jira_add_comment` 或 `jira_transition_issue` 传入空 `attachments: []`、超过 10 项的数组或与 `action` 冲突的参数
- **THEN** `ToolDefinition.execute` 返回 `ok: false` 且 `error.code === 'validation'`，不发起 Jira 请求
