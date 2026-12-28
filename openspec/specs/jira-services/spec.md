# jira-services Specification

## Purpose

Exposes the Jira operations and their required read dependencies as version-independent services, covering issue inspection, comments, transitions with required fields, assignment, and create metadata.

## Requirements

### Requirement: 只读查询闭环
系统 SHALL 提供 Issue 详情（支持可选 `fields` 并集语义；缺省请求 `*navigable` 并返回 11 项基础 + 8 个非空扩展系统字段 + 全部非空自定义字段，过滤 LexoRank，`Issue.fields` 为自描述 `IssueFieldValue`）、评论读取（翻页硬上限 200 条，超限记 `warn`）、可用流转（含 `requiredFields`/`screenFields`）、用户搜索（`maxResults` 默认 20、1~50）、当前用户、项目、状态、字段、问题类型与创建元数据查询。

#### Scenario: 默认查询 Issue 详情含关键自定义字段
- **WHEN** 调用 `getIssue` 未传 `fields`
- **THEN** 返回完整 11 项基础字段（含 `description` 与 `attachments`），且 `Issue.fields` 以自描述 `IssueFieldValue` 携带非空自定义字段（过滤 LexoRank）与 8 个非空扩展系统字段（`resolution`/`components`/`fixVersions`/`versions`/`duedate`/`environment`/`parent`/`issuelinks`）

#### Scenario: 显式指定 fields 查询 Issue 详情
- **WHEN** 调用 `getIssue` 显式传入合法 `fields` 数组
- **THEN** 系统按 `DETAIL_BASE_11 ∪ fields` 请求 Jira 并返回自描述 `IssueFieldValue`（指定字段为空时亦保留返回）

#### Scenario: 查询可用流转
- **WHEN** 请求某 Issue 的流转选项
- **THEN** 系统以 `expand=transitions.fields` 获取并返回一个或多个 `Transition`，每项包含 `requiredFields`（仅必填）与 `screenFields`（全部屏幕字段），字段项含 `id`/`name`/`required`/`schemaType`/`schemaItems?`/`schemaSystem?`/`allowedValues?`/`hasDefaultValue?`/`operations?`/`supported`

#### Scenario: 查询长评论列表
- **WHEN** 目标 Issue 的评论总数超过单页大小且超过 200 条硬上限
- **THEN** Profile 内部翻页拉取最多 200 条按创建时间升序返回，并记录 `warn` 日志

#### Scenario: 查询创建元数据
- **WHEN** 指定项目 KEY 与 `issueTypeId` 查询创建元数据
- **THEN** 返回字段清单、`required` 标记与类型信息

### Requirement: 添加评论
系统 SHALL 接受纯文本（wiki 兼容子集）评论内容并返回新建评论的归一化结果；`body` MUST 为 1~32767 字符且非纯空白字符串；core 写操作校验入参格式但不重复发起预查请求。

#### Scenario: 成功添加评论
- **WHEN** 对可访问 Issue 提交合法纯文本评论内容
- **THEN** 评论创建成功并返回归一化 `Comment`（含 `bodyFormat: 'wiki'` 且不含 `attachments` 字段）

#### Scenario: 评论为空白或超长
- **WHEN** 提交纯空白或超过 32767 字符的 `body`
- **THEN** 系统返回 `validation` 且不发送 Jira 请求

#### Scenario: Issue 不存在或无权访问
- **WHEN** 对不存在或无权限 Issue 提交评论
- **THEN** 返回 `not-found` 或 `forbidden`，不产生写操作

### Requirement: 带必填字段的状态流转
系统 SHALL 仅接受当前可用流转标识；`jira_transition_issue` 支持可选流转备注 `comment?: string`（1~32767 字符且非纯空白，不合法时在发任何 Jira 请求前返回 `validation`，合法时随 `POST /transitions` 的 `update.comment` 原子写入）；提交前内部读一次 `GET /issue/{key}/transitions?expand=transitions.fields` 做本地 schema 校验（含 `transitionId`、`screenFields`、必填缺失及 `hasDefaultValue` 豁免、类型与 `allowedValues` 兼容比对），失败不发送 `POST /transitions`；`supported: true` 覆盖 `string`/`number`/`option`/`array`/`date`/`datetime`/`user`/`resolution`/`priority`/`version`/`component`，未列类型显式拒绝；validator 400 归一化为含原始明细的 `validation`。

#### Scenario: 流转时原子附带备注评论
- **WHEN** 调用 `jira_transition_issue` 对带流转界面（`hasScreen: true`）的流转传入合法 `comment`
- **THEN** 系统在 `POST /transitions` 请求体附带 `update: { comment: [{ add: { body: comment } }] }`，流转与评论原子生效

#### Scenario: 无弹窗流转附带备注评论自动补写
- **WHEN** 调用 `jira_transition_issue` 对无流转界面（`hasScreen: false`）的流转传入合法 `comment`
- **THEN** 系统先执行 `POST /transitions`（不传会被 Jira DC 静默忽略的 `update.comment`），流转成功后自动调用 `POST /issue/{key}/comment` 写入备注评论

#### Scenario: 流转备注为空白或超长
- **WHEN** 调用 `jira_transition_issue` 传入纯空白或超过 32767 字符的 `comment`
- **THEN** 系统返回 `validation` 且不发送任何 Jira 请求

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
系统 SHALL 要求 `user`（非空且非纯空白）与 `toCurrentUser` 互斥且必填其一；DC 下 `user` 取 `User.name`（非 `id`），`toCurrentUser=true` 时 core 先解析 `/myself` 的 `name`；首期不支持取消指派（Unassign）；`user/search` 查询长度下限 2 字符、`maxResults` 默认 20 且最多返回 50 条。

#### Scenario: 指派给指定用户
- **WHEN** 通过用户搜索取得目标 `User.name` 并提交指派
- **THEN** 指派成功

#### Scenario: 指派给我
- **WHEN** 提交 `toCurrentUser: true`
- **THEN** 系统先解析当前用户 `name` 再执行指派

#### Scenario: 指派参数互斥冲突或纯空白
- **WHEN** 同时提供 `user` 与 `toCurrentUser`、两者均未提供或 `user` 为纯空白
- **THEN** 系统返回 `validation` 且不发送 Jira 请求

### Requirement: 创建 Issue 预留
系统 SHALL 仅在 service 层声明 `createIssue` 接口，Profile 与工具均不设该方法；调用该 service 接口返回 `capability_unavailable`。

#### Scenario: 调用预留创建接口
- **WHEN** 直接调用 service 层 `createIssue`
- **THEN** 返回 `capability_unavailable`，不向 Jira 发送创建请求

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
