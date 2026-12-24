# Spec Delta

## Purpose

Defines safe query scope handling, dynamic field whitelisting, and issue search behavior shared by all shells, with deterministic validation rules and numeric limits.

## ADDED Requirements

### Requirement: 查询范围互斥
系统 SHALL 要求项目 KEY 与 JQL 二选一；二者同时提供或均缺失时 MUST 返回 `validation` 且不发送 Jira 请求（D-12）。

#### Scenario: 同时提供两种范围
- **WHEN** 传入项目 KEY 与 JQL
- **THEN** 系统返回 `validation` 互斥校验错误且不发送 Jira 请求

#### Scenario: 两者均缺失
- **WHEN** 查询范围为空
- **THEN** 系统返回 `validation` 且不发送 Jira 请求

### Requirement: 非法项目 KEY 固定拒绝
系统 SHALL 仅接受匹配 `^[A-Za-z][A-Za-z0-9_]*$` 的项目 KEY；不匹配时 MUST 返回 `validation`，不得通过转义放行（D-12、`jira-query` spec）。

#### Scenario: 合法项目 KEY
- **WHEN** 传入形如 `PROJ` 的项目 KEY
- **THEN** 系统构造等价的项目范围查询

#### Scenario: 含特殊字符的 KEY
- **WHEN** 传入包含引号、反斜杠或空格的 KEY
- **THEN** 系统返回 `validation` 且不发送 Jira 请求

### Requirement: JQL 传输与请求边界
系统 SHALL 通过 POST 请求体传递 JQL，不得拼接到 URL；JQL ≤ 4096 字符、禁控制字符；`maxResults` 默认 50、最大 100，`startAt` 默认 0；搜索请求生效超时 = `min(30000, connection.timeoutMs)`，超时归一化为 `network`（D-42、D-56）。

#### Scenario: 含特殊字符的 JQL
- **WHEN** 传入含引号、括号或逻辑关键字且在长度上限内的 JQL
- **THEN** 请求体原样承载该 JQL，URL 中不含 JQL 内容且结果上限生效

#### Scenario: 超出上限的请求
- **WHEN** JQL 超过 4096 字符、含控制字符或 `maxResults` 超过 100
- **THEN** 系统返回 `validation` 且不发送 Jira 请求

#### Scenario: 搜索超时取值
- **WHEN** 连接配置的 `timeoutMs` 小于 30000 并执行搜索
- **THEN** 搜索请求生效超时为 `connection.timeoutMs`；连接 `timeoutMs` 大于 30000 时生效超时为 30000

### Requirement: 动态字段白名单与默认字段
系统 SHALL 将 `fields` 元素限定为字段 ID；允许集合 = 固定 11 项内置系统字段 ID（`summary`、`description`、`status`、`issuetype`、`priority`、`assignee`、`reporter`、`labels`、`created`、`updated`、`attachment`）∪ 当前连接 `GET /field` 返回的字段 ID 集合（core 按连接缓存，未命中先查 `/field`）；集合外 ID MUST 返回 `validation` 且不发送 `POST /search`；`fields` 缺省使用上述 11 项；`Issue.fields` 以字段 ID 为 key 仅承载显式请求且非顶层 DTO 固定字段的值（D-56）。

#### Scenario: 自定义字段在白名单内
- **WHEN** `fields` 传入当前连接 `/field` 返回的自定义字段 ID
- **THEN** 查询正常执行且结果中 `Issue.fields` 以该字段 ID 为 key 返回归一化值

#### Scenario: 字段不在白名单
- **WHEN** `fields` 传入既不在 11 项内置字段也未由当前连接 `/field` 返回的字段 ID
- **THEN** 系统返回 `validation` 且不发送 `POST /search`

#### Scenario: 未传 fields
- **WHEN** 调用搜索未传 `fields`
- **THEN** 系统按 11 项内置系统字段请求 Jira，`Issue` 顶层 DTO 属性齐全且 `Issue.fields` 为空对象

### Requirement: Issue 搜索归一化
系统 SHALL 按查询范围返回 `Page<Issue>`（含 `items`、`total`、`startAt`、`maxResults`），结果始终受 Jira 自身权限约束；core 不改写用户 JQL 排序（D-42、D-48）。

#### Scenario: 正常搜索
- **WHEN** 以有效范围执行搜索
- **THEN** 返回归一化 `Page<Issue>`，列表字段为 `items`

#### Scenario: 无权限项目
- **WHEN** 范围指向调用者无浏览权限的项目
- **THEN** 返回 `forbidden` 且不泄露其它项目数据
