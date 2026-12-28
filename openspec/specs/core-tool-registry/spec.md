# core-tool-registry Specification

## Purpose

Defines a shared tool contract, error boundary, and registration policy so dsh and MCP shells expose an identical 14-tool set while allowing future selective tool enablement without changing core.

## Requirements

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

### Requirement: 注册策略扩展
系统 SHALL 支持全量与白名单两种注册模式，切换模式时工具定义与执行行为 MUST 保持一致。

#### Scenario: 切换白名单模式
- **WHEN** 注册策略从全量切换为白名单并列出指定工具
- **THEN** 仅列出的工具对外可见，未列出的工具不在选中集合中

### Requirement: 能力约束与稳定工具集
系统 SHALL 在宿主能力缺失时保持 `ToolRegistry` 全集为 17 个，调用受影响工具返回 `ok: false` 且 `error.code` 为 `capability_unavailable` 的 `ToolResult`。

#### Scenario: 无凭据能力的工具集
- **WHEN** 宿主未注入凭据能力且未提供直连凭据
- **THEN** 工具清单返回上述 17 个工具，调用任一需要认证的工具返回 `capability_unavailable`

### Requirement: 错误传播与结果模型
系统 SHALL 在业务/校验层抛出 `JiraBridgeError`，由 `ToolDefinition.execute` 捕获并返回 `ToolResult` 判别联合（`ok: true` 含 `value`；`ok: false` 含 `error: { code, message, detail? }`）；未分类异常 MUST 归一化为 `internal`；参数 JSON Schema 校验失败 MUST 产出 `validation` 的 `ToolResult`。

#### Scenario: 工具执行成功
- **WHEN** 调用参数合法且底层 Jira 请求成功
- **THEN** `execute` 返回 `{ ok: true, value }` 且不抛出未捕获异常

#### Scenario: 工具执行失败
- **WHEN** 调用参数不合法或底层业务校验失败
- **THEN** `execute` 捕获错误并返回 `{ ok: false, error }`，其中 `code` 为 `validation` 或底层归一化错误码

#### Scenario: 未分类异常兜底
- **WHEN** 工具执行过程中发生未分类内部异常
- **THEN** `execute` 返回 `error.code` 为 `internal` 的 `ToolResult`

### Requirement: AI 工具出口对 `environment` 字段执行结构化 Mock 脱敏
系统 SHALL 在 `@jira-bridge/core` 面向 AI 工具输出的脱敏管线中，对 `environment` 字段（包括 `Issue.environment` 与自描述 `Issue.fields` 中 `id === 'environment'` 的值）应用专用结构化 Mock 脱敏：既有高置信度密钥规则（PEM 私钥、`Authorization` 头、JWT、常见平台密钥前缀）MUST 全屏蔽为 `[REDACTED:...]` 且不保留首尾字符；URL/域名/IPv4/IPv6/端口/邮箱/账密对/非白名单英文或混合串及 `>= 6` 位纯数字串 MUST 执行固定 `***` 打码（长度 `>= 5` 仅保留首尾各 1 位字母或数字，长度 `< 5` 全屏蔽为 `***`）；无害环境词白名单与短版本号（如 `v2.3.1`、`128`）MUST 原样保留。该处理仅作用于 AI 工具输出，不修改 Jira 原始数据。

#### Scenario: 混合环境文本保留安全词并打码地址与账密
- **WHEN** `jira_get_issue` 返回的 `environment` 同时包含中文描述、安全环境词（如 `Windows`、`Chrome`、`128`）、带端口与路径的 HTTPS 地址、中文逗号分隔的内网 IPv4 及斜杠账密对与短数字密码
- **THEN** 工具返回值保留安全环境词，URL 在中文逗号处正确截断且不包含原始协议、域名、端口、路径、IP 或账密原文

#### Scenario: 高置信度密钥不留首尾直接全屏蔽
- **WHEN** `environment` 中包含 JWT、AWS Key、GitHub Token 或 PEM 私钥
- **THEN** 对应片段被替换为 `[REDACTED:JWT]`、`[REDACTED:AWS_KEY]`、`[REDACTED:GITHUB_TOKEN]` 或 `[REDACTED:PRIVATE_KEY]`，且不保留首尾字符

#### Scenario: URL 密码含 `@` 时正确定位 host
- **WHEN** `environment` 包含带内嵌凭据且密码本身含有 `@` 字符的 JDBC 连接串
- **THEN** 系统按 `authority.lastIndexOf('@')` 区分凭据与主机，输出中不包含原始用户名、密码、主机地址、端口或库名

#### Scenario: 短串与特殊符号边界全屏蔽
- **WHEN** `environment` 包含 `密码: A!9b` 或长度 `< 5` 的非白名单 token
- **THEN** 输出为 `***`（不输出 `A***b`，防止短密码泄露比例过高）

#### Scenario: 全角字符与空格拆分 IP 绕过防护
- **WHEN** `environment` 包含全角 ASCII 形式的 URL/IP/账密或空格拆分的 IPv4 地址（如 `10 . 12 . 34 . 56`）
- **THEN** 归一化与匹配规则将其正常识别并打码，输出中不包含原始地址与凭据
