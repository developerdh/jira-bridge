# Design

## Context

`@jira-bridge/core@0.1.0` 已建立端口注入（C-01）、无工作区概念（C-02）、`JiraApiProfile` 版本隔离与 `ToolRegistry` 统一契约。本次变更面向 `0.1.1`，为下游 `dsh-jira-panel` 与 `@jira-bridge/mcp-server` 补充项目发布版本与近期活动流能力，继续保持 core 无状态、零壳层依赖的设计边界。

## Goals / Non-Goals

**Goals:**
- 在 `JiraApiProfile`（`dc-v8.21` REST v2）中封装版本列表、版本计数与带 `changelog` 展开的活动批量检索，对外提供版本无关 DTO。
- 在 `jira-services` 中实现无状态的 `listVersions`、`getVersionCounts`、`getActivity`，由 core 统一承担 changelog 展平、同条历史多字段聚合与稳定事件 ID 生成，避免在 dsh 壳与 MCP 客户端重复实现。
- 在 `ToolRegistry` 中新增 `jira_list_versions`、`jira_get_version_counts`、`jira_get_activity` 三个只读/元数据工具，工具全集扩至 17 个并同步随包契约 `docs/core-contract.md`（C-15）。

**Non-Goals:**
- 不在 core 中维护任何跨请求缓存、轮询状态、水位缓冲区或工作区概念（C-02）；翻批缓冲与防打断刷新由下游 UI 壳按自身交互需求管理。
- 不接入非公开的 Jira Activity Streams Atom XML（`/activity`）端点，全部基于官方 REST API v2，确保认证、权限、代理与未来 Cloud v3 扩展兼容。
- 不新增 `jira_list_version_issues` 工具；版本下 Issue 明细复用既有 `jira_search_issues` 配合 `fixVersion` JQL 查询。

## Decisions

### 1. 活动流聚合下沉到 core 无状态服务而非留在壳层
- **决定**：由 core 提供无状态 `getActivity(scope, opts?)`，单次调用拉取一批按 `updated DESC` 排序的 Issue（`expand: ["changelog"]`），内部完成创建事件、changelog 历史与评论的展平、去重与排序，并返回 `ActivityPage`（`items`、`nextStartAt`、`watermark`、`hasMore`）。
- **理由**：Jira DC（v2）与未来 Cloud（v3）在 changelog 与评论数据结构上存在差异，放进 core 可复用 `JiraApiProfile` 隔离层，同时让 `jira_get_activity` AI 工具与 dsh 面板共享完全一致的语义与事件格式。
- **水位游标设计**：由于按 `updated DESC` 分批拉取 Issue 时，较早批次的 Issue 可能包含早于下一批 Issue 更新时间的历史记录，core 返回本批最旧 Issue 的 `updated` 作为 `watermark`，由需要连续无缝翻页的调用方（如面板 UI）自行决定是否使用内存缓冲，core 本身保持纯无状态。

### 2. 活动事件模型与稳定 ID 规则
- **决定**：每条 `ActivityEvent` 具备确定性稳定 ID：
  - 创建事件：`created:<issueKey>`
  - 变更历史事件：`history:<issueKey>:<historyId>`（同一 `historyId` 下的多个 `items` 聚合成一条事件，避免一次流转同时改状态与解决结果时刷屏）
  - 评论事件：`comment:<issueKey>:<commentId>`
- **理由**：稳定 ID 使前端壳能够精确判定新事件数量、执行增量合并与跨批去重，无需依赖不稳定时间戳比较。
- **关注字段过滤**：变更历史默认聚焦核心研发协作字段（`status`、`assignee`、`Fix Version`、`priority`、`resolution`、`summary`、`description`），忽略内部排序（如 Rank）等噪音字段。

### 3. 版本计数并发聚合
- **决定**：`getVersionCounts(versionId)` 在 profile/service 内使用 `Promise.all` 并发请求 `GET /rest/api/2/version/{id}/relatedIssueCounts` 与 `GET /rest/api/2/version/{id}/unresolvedIssueCount`，计算 `issuesResolvedCount = Math.max(0, issuesFixedCount - issuesUnresolvedCount)`。
- **理由**：单个端点无法同时给出修复总数与未解决数，并发聚合一次调用即可满足版本卡片进度展示与 AI 工具查询，同时避免对大项目发起多次 JQL count 请求。

### 4. 查询范围与排序规范化
- **决定**：`getActivity` 复用既有 `QueryScope` 校验与构建规则；若 `scope` 为 JQL 且包含尾部 `ORDER BY`，在构建活动查询时剥离用户自定义 `ORDER BY` 并统一追加 `ORDER BY updated DESC`，保证按最近更新时间分批拉取的语义正确。

## Risks / Trade-offs

- **单批 `expand: ["changelog"]` 响应体积**：历史极长的 Issue 会增大单次响应体积 → 通过限制 `maxIssues`（默认 15、硬上限 30）与仅请求活动所需最小字段集（`summary`、`status`、`issuetype`、`created`、`updated`、`creator`、`comment`）控制载荷。
- **单 Issue 评论超过内联返回条数**：Jira 搜索内联返回的 `fields.comment.comments` 在极少数长评论 Issue 上可能受 Jira 实例配置截断 → 活动流定位为近期动态概览，不额外对每条 Issue 发起 N+1 评论翻页请求；用户点击钻取详情时由既有 `getComments` 完整加载。
- **版本计数并发请求部分失败**：任一端点返回错误（如 `not-found` / `forbidden`）时直接向上抛出统一归一化后的 `JiraBridgeError`，不返回残缺计数字段。
