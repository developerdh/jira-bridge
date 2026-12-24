# Spec Delta

## Purpose

Exposes the Jira operations and their required read dependencies as version-independent services, covering issue inspection, comments, transitions with required fields, assignment, and create metadata.

## ADDED Requirements

### Requirement: 只读查询闭环
系统 SHALL 提供 Issue 详情、评论读取、可用流转（含 `requiredFields` 与 `screenFields`）、用户搜索、当前用户、项目、状态、字段、问题类型与创建元数据查询，覆盖面板与写操作的全部依赖（D-38、D-39、D-48、D-50）。

#### Scenario: 查询可用流转
- **WHEN** 请求某 Issue 的流转选项
- **THEN** 系统以 `expand=transitions.fields` 获取并返回一个或多个 `Transition`，每项包含 `requiredFields`（仅必填）与 `screenFields`（全部屏幕字段），字段项含 `id`/`name`/`required`/`schemaType`/`allowedValues?`/`hasDefaultValue?`/`operations?`/`supported`

#### Scenario: 查询创建元数据
- **WHEN** 指定项目 KEY 与 `issueTypeId` 查询创建元数据
- **THEN** 返回字段清单、`required` 标记与类型信息

### Requirement: 添加评论
系统 SHALL 接受纯文本（wiki 兼容子集）评论内容并返回新建评论的归一化结果；core 写操作校验入参格式但不重复发起预查请求（D-39、D-41、D-59）。

#### Scenario: 成功添加评论
- **WHEN** 对可访问 Issue 提交纯文本评论内容
- **THEN** 评论创建成功并返回归一化 `Comment`（含 `bodyFormat: 'wiki'` 且不含 `attachments` 字段）

#### Scenario: Issue 不存在或无权访问
- **WHEN** 对不存在或无权限 Issue 提交评论
- **THEN** 返回 `not-found` 或 `forbidden`，不产生写操作

### Requirement: 带必填字段的状态流转
系统 SHALL 仅接受来自当前可用流转列表的流转标识；`jira_transition_issue` 提交前内部发起一次 `GET /issue/{key}/transitions?expand=transitions.fields` 取得元数据，并对 `transitionId`、`fields` 是否命中 `screenFields`、必填缺失（`hasDefaultValue !== true` 时）、类型与 `allowedValues` 做本地 schema 校验，校验失败不发送 `POST /issue/{key}/transitions`；`hasDefaultValue === true` 缺省未传时豁免本地必填拦截；常见类型透传、不支持类型显式拒绝；工作流 validator 返回 400 时归一化为含原始明细的 `validation`（D-38、D-50）。

#### Scenario: 有效流转含必填字段
- **WHEN** 提交当前 Issue 可用流转标识及满足 `requiredFields` 的 `fields`
- **THEN** 元数据读取通过校验后发送流转请求，状态流转成功

#### Scenario: 必填字段缺失
- **WHEN** 提交包含必填界面字段的流转但 `fields` 缺失对应字段且该字段 `hasDefaultValue !== true`
- **THEN** 系统返回 `validation` 错误，含必填字段清单与 schema，且不发送 `POST /transitions`

#### Scenario: 必填字段带默认值缺省
- **WHEN** 必填字段的 `FieldMeta.hasDefaultValue` 为 `true` 且 `fields` 未传该字段
- **THEN** 本地必填拦截豁免并继续提交流转

#### Scenario: 必填字段显式传入但类型不符
- **WHEN** `hasDefaultValue` 为 `true` 的字段被显式传入且值类型不符或不在 `allowedValues`
- **THEN** 系统返回 `validation` 且不发送 `POST /transitions`

#### Scenario: 流转标识不在可用列表
- **WHEN** 提交的 `transitionId` 不在当前 Issue 可用流转列表中
- **THEN** 系统返回 `validation` 且不发送 `POST /transitions`

#### Scenario: 字段未命中屏幕元数据
- **WHEN** `fields` 包含未出现在目标流转 `screenFields` 中的字段 ID
- **THEN** 系统返回 `validation` 且不发送 `POST /transitions`

#### Scenario: 不支持字段类型
- **WHEN** `fields` 包含元数据标记 `supported: false` 的字段
- **THEN** 系统返回 `validation` 并指出不支持的字段

#### Scenario: 工作流 validator 拒绝
- **WHEN** 本地校验通过但 Jira 因工作流 validator 返回 400
- **THEN** 系统返回 `validation` 并附 Jira 原始错误明细

### Requirement: 指派
系统 SHALL 要求 `user` 与 `toCurrentUser` 互斥且必填其一；DC 下 `user` 取 `User.name`（非 `id`），`toCurrentUser=true` 时 core 先解析 `/myself` 的 `name`；`user/search` 查询长度下限 2 字符、最多返回 50 条（D-40、D-42）。

#### Scenario: 指派给指定用户
- **WHEN** 通过用户搜索取得目标 `User.name` 并提交指派
- **THEN** 指派成功

#### Scenario: 指派给我
- **WHEN** 提交 `toCurrentUser: true`
- **THEN** 系统先解析当前用户 `name` 再执行指派

#### Scenario: 指派参数互斥冲突
- **WHEN** 同时提供 `user` 与 `toCurrentUser`，或两者均未提供
- **THEN** 系统返回 `validation` 且不发送 Jira 请求

### Requirement: 创建 Issue 预留
系统 SHALL 仅在 service 层声明 `createIssue` 接口，Profile 与工具均不设该方法；调用该 service 接口返回 `capability_unavailable`（D-11、D-42）。

#### Scenario: 调用预留创建接口
- **WHEN** 直接调用 service 层 `createIssue`
- **THEN** 返回 `capability_unavailable`，不向 Jira 发送创建请求
