# jira-api-profile Specification

## Purpose

Provides a version-independent boundary for Jira REST API access, so capabilities and downstream shells can operate without knowing deployment-specific endpoint, authentication, or payload differences.

## Requirements

### Requirement: 版本差异边界
系统 SHALL 将所有 Jira 版本与部署形态差异收敛在可替换的 API profile 边界之后，使上层查询与工具能力不感知具体版本；profile 实例按连接配置构造并接收 `CoreContext`。

#### Scenario: 切换版本 profile
- **WHEN** 连接配置指定某个已实装的 API profile
- **THEN** 上层查询返回统一的数据结构，调用方无需更改任何代码

### Requirement: 首期 DC v8.21 契约
系统 SHALL 对 Jira Data Center v8.21.0 使用 REST v2 与 Bearer PAT 认证，搜索采用 offset 分页并返回精确总数。

#### Scenario: DC 搜索
- **WHEN** 对 DC v8.21 连接执行搜索
- **THEN** 请求使用 REST v2 搜索端点与 Bearer 认证，响应包含精确总数与当前分页信息

### Requirement: Cloud v3 扩展位
系统 SHALL 允许新增 Cloud v3 profile 而不改动上层能力；首期 MUST NOT 实装未经环境验证的 Cloud v3 请求逻辑。

#### Scenario: 配置版本字段
- **WHEN** 连接配置中预留版本或部署形态字段
- **THEN** 系统接受并保存该字段，首期界面不暴露版本选择

#### Scenario: 选择未实装 profile
- **WHEN** 连接指定未实装的 profile
- **THEN** 系统返回 `capability_unavailable`，不向 Jira 发送任何 HTTP 请求

### Requirement: 状态与字段归一化
系统 SHALL 将 DC 的 `statusCategory.key` 映射为 `new→TODO`、`indeterminate→IN_PROGRESS`、`done→DONE`，未知或缺失归 `UNKNOWN` 并保留原始 `statusCategoryKey`；`Status.name` MUST 原样透传；状态列表按 `status.id` 去重；`Issue.fields` 按 `Field.schemaType` 归一化。

#### Scenario: 自定义状态名称
- **WHEN** Jira 返回自定义状态名称「待评审」且其 `statusCategory.key` 为 `indeterminate`
- **THEN** DTO 保留名称「待评审」并将 `statusCategory` 设为 `IN_PROGRESS`

#### Scenario: 未知状态类别
- **WHEN** Jira 返回的状态缺少 `statusCategory` 或包含未知 key
- **THEN** DTO 将 `statusCategory` 设为 `UNKNOWN` 并保留原始 `statusCategoryKey`

#### Scenario: 按问题类型分组的状态列表
- **WHEN** 从 `/project/{key}/statuses` 获取按 issueType 分组的状态
- **THEN** 返回按 `status.id` 去重后的扁平 `Status[]`

#### Scenario: 自定义字段按类型归一化
- **WHEN** `Issue.fields` 中字段的 `Field.schemaType` 为 `number`、`option`、`array` 或 `user`
- **THEN** 对应值分别归一化为 `number`、`FieldOption`、`string[]` 或 `User`，未识别类型原值透传

#### Scenario: 附件相对地址绝对化
- **WHEN** Jira 返回的 `Attachment.content` 为相对路径
- **THEN** DTO 的 `content` 为基于连接 `baseUrl` 解析后的完整绝对 URL

#### Scenario: 评论 DTO 不含附件
- **WHEN** 归一化 Jira 评论响应
- **THEN** 返回的 `Comment` 不含 `attachments` 字段

### Requirement: 错误归一化与重定向防护
系统 SHALL 将各版本的 HTTP 与网络错误归一化为统一错误码，并分离用户可读文案与诊断细节；HTTP 客户端 MUST 使用 `redirect: 'manual'` 禁止自动跨源重定向以防 PAT 泄露，3xx 跳转与非 JSON（如 HTML SSO 登录页）响应 MUST 归一化为 `unauthorized` 或带诊断细节的 `server-error`/`network` 而非 `internal`；未分类内部异常归 `internal`。

#### Scenario: 认证失败
- **WHEN** Jira 返回 401
- **THEN** 系统抛出 `JiraBridgeError` 且 `code` 为 `unauthorized`，用户文案不含凭据内容

#### Scenario: 权限不足
- **WHEN** Jira 返回 403
- **THEN** 系统抛出 `JiraBridgeError` 且 `code` 为 `forbidden`，用户文案不含凭据内容

#### Scenario: SSO 重定向或登录页响应
- **WHEN** Jira 返回 3xx 重定向或非 JSON 的 `text/html` 登录页
- **THEN** HTTP 客户端不自动跟随跳转，系统抛出 `unauthorized`（或带诊断信息的 `server-error`/`network`），不泄露 PAT 且不落入 `internal`

#### Scenario: 未知内部异常
- **WHEN** 发生无法归类的内部异常
- **THEN** 系统返回 `internal` 错误码并附带可诊断细节
