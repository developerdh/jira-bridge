# jira-query Specification

## Purpose

Defines safe query scope handling, dynamic field whitelisting, and issue search behavior shared by all shells, with deterministic validation rules and numeric limits.

## Requirements

### Requirement: 查询范围互斥
系统 SHALL 要求项目 KEY 与 JQL 二选一；二者同时提供或均缺失时 MUST 返回 `validation` 且不发送 Jira 请求。

#### Scenario: 同时提供两种范围
- **WHEN** 传入项目 KEY 与 JQL
- **THEN** 系统返回 `validation` 互斥校验错误且不发送 Jira 请求

#### Scenario: 两者均缺失
- **WHEN** 查询范围为空
- **THEN** 系统返回 `validation` 且不发送 Jira 请求

### Requirement: 非法项目 KEY 固定拒绝
系统 SHALL 仅接受匹配 `^[A-Za-z][A-Za-z0-9_]*$` 的项目 KEY；不匹配时 MUST 返回 `validation`，不得通过转义放行。

#### Scenario: 合法项目 KEY
- **WHEN** 传入形如 `PROJ` 的项目 KEY
- **THEN** 系统构造等价的项目范围查询

#### Scenario: 含特殊字符的 KEY
- **WHEN** 传入包含引号、反斜杠或空格的 KEY
- **THEN** 系统返回 `validation` 且不发送 Jira 请求

### Requirement: JQL 传输与请求边界
系统 SHALL 通过 POST 请求体传递 JQL，不得拼接到 URL；JQL ≤ 4096 字符、禁控制字符；`maxResults` 默认 30、最大 100，`startAt` 默认 0；搜索请求生效超时 = `min(30000, connection.timeoutMs)`，超时归一化为 `network`。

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
系统 SHALL 将 `fields` 元素限定为字段 ID 并采用并集语义；允许集合 = 固定 11 项详情基础字段 ID ∪ 当前连接 `GET /field` 字段 ID（按规范化 `baseUrl` 缓存、TTL 15 分钟 + 单飞，不因单个非法字段击穿，`listFields` 刷新）；集合外 ID MUST 返回 `validation` 且不发 `POST /search`。`searchIssues` 缺省仅请求 9 项列表基础字段（不含 `description`/`attachment`），显式传 `fields` 时合并 9 项基础字段，`Issue.fields` 返回自描述 `IssueFieldValue`。

#### Scenario: 自定义字段在白名单内
- **WHEN** `fields` 传入当前连接 `/field` 返回的自定义字段 ID
- **THEN** 系统按 `LIST_BASE_9 ∪ fields` 请求 Jira，`Issue` 列表顶层属性齐全且 `Issue.fields` 以该字段 ID 为 key 返回自描述 `IssueFieldValue`

#### Scenario: 字段不在白名单且缓存有效
- **WHEN** 字段目录缓存有效且 `fields` 传入不在白名单中的非法字段 ID
- **THEN** 系统直接返回 `validation`，既不发送 `POST /search` 也不因该非法字段重新请求 `GET /field`

#### Scenario: 缓存过期或显式刷新
- **WHEN** 字段目录缓存超过 TTL 或调用方显式执行 `listFields`
- **THEN** 系统重新拉取 `GET /field` 并更新该 `baseUrl` 的缓存目录

#### Scenario: 未传 fields 的轻量列表查询
- **WHEN** 调用搜索未传 `fields`
- **THEN** 系统仅按 9 项列表基础字段请求 Jira（不拉 `description` 与 `attachment`），`Issue.fields` 为空对象

### Requirement: Issue 搜索归一化
系统 SHALL 按查询范围返回 `Page<Issue>`（含 `items`、`total`、`startAt`、`maxResults`、`hasMore`），结果始终受 Jira 自身权限约束；core 不改写用户 JQL 排序。

#### Scenario: 正常搜索
- **WHEN** 以有效范围执行搜索
- **THEN** 返回归一化 `Page<Issue>`，列表字段为 `items`

#### Scenario: 无权限项目
- **WHEN** 范围指向调用者无浏览权限的项目
- **THEN** 返回 `forbidden` 且不泄露其它项目数据
