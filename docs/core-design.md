# @jira-bridge/core 实现设计

core 是与 agent 无关的 Jira 能力层，不持有配置文件、不依赖任何宿主 SDK，仅依赖 HTTP 客户端与 Node 标准库。对外契约（DTO、Ports、CoreContext、工具 Schema、错误码、数值上限）唯一事实源见 `core-contract.md`，与 `docs/shared/07-config-and-constraints.md` 随 `@jira-bridge/core` 同版本发布（C-15）。

## 模块划分

| 模块 | 职责 |
|---|---|
| `profile/` | `JiraApiProfile` 接口 + `dc-v8.21` 实现；Cloud v3 仅接口与配置位；版本差异归一化、状态/字段/版本/活动原始记录归一化 |
| `ports/` | `CredentialsProvider`、`ConfigStore`、`Logger` 三个可选接口与降级实现 |
| `query/` | `JiraQueryScope`、`normalizeScope`、`escapeJqlLiteral`、`searchIssues`、查询安全、动态 `fields` 白名单与上限 |
| `services/` | Issue 详情、评论读写、流转（内部读取一次元数据并本地前置校验）、指派、字典查询、`createmeta`、项目版本列表与计数、活动流展平（`activity.ts`）；`createIssue` 仅 service 声明 |
| `tools/` | `ToolDefinition`（含规范 JSON Schema）、`ToolRegistry`、`ToolSelectionPolicy`、`TOOL_INPUT_SCHEMAS`，17 个工具与 `validateToolInput` 校验器 |
| `errors/` | `JiraBridgeError`、错误码归一化与 `ToolResult` 构造 |
| `dto/` | 与版本无关的归一化类型，详见 `core-contract.md` |

## 版本 Profile 与连接上下文

- `JiraApiProfile` 的实例按 `JiraConnectionConfig` 构造，每个方法接收 `CoreContext`，由 core 在调用前按连接优先级解析配置与凭据。
- `dc-v8.21` 对应 `/rest/api/2`，认证 `Authorization: Bearer <PAT>`，搜索 `POST /rest/api/2/search`（`startAt`/`maxResults`/`total` 精确），富文本为 wiki markup，用户标识为 `name`；HTTP 请求强制 `redirect: 'manual'` 禁止跨源自动重定向防 PAT 泄露，3xx 跳转或非 JSON（如 HTML SSO 登录页）响应归一化为 `unauthorized` 或带诊断细节的 `server-error`/`network`。
- 版本端点为 `GET /project/{key}/versions` 与并发 `GET /version/{id}/relatedIssueCounts` + `GET /version/{id}/unresolvedIssueCount`；活动端点复用 `POST /search`，固定请求 `expand: ["changelog"]` 与 7 项最小活动系统字段集。所有请求复用统一 HTTP 客户端、`boundBaseUrl` 校验与错误归一化。
- 版本差异切面固定五项：认证、搜索/分页、富文本、用户标识、端点路径。Cloud v3 新增时只补 profile 与归一化，上层 service/tool 不变；选择未实装 profile 返回 `capability_unavailable`，不发 HTTP 请求。
- `requestScope` 为不透明作用域值，core 不解释其语义；MCP 壳按需经 `CoreContext.credential` 传入当次请求凭据，不违反 C-02。
- `credential.boundBaseUrl` 存在时在每次请求前与选定连接 `baseUrl` 比对，不一致立即抛 `validation`，不发起 HTTP 请求。

## 可选 Port 与降级

- 三个 port 可任意子集注入；全部未注入时构造成功，不抛初始化异常（C-03）。
- port 或凭据缺失时，core 仍注册全部工具，调用受影响工具由 `execute` 返回 `capability_unavailable` 的 `ToolResult`；其余能力正常执行。
- `ConfigStore` 仅用于连接发现，不作为工具注册门禁；`CoreContext.connection` + `credential` 直连旁路优先于 `CredentialsProvider`。
- 上述降级路径必须有单测覆盖。

## 错误传播

- profile、query 校验与 service 层统一 `throw JiraBridgeError`；未分类异常在抛出前归一化为 `internal`。
- `ToolDefinition.execute` 是唯一错误捕获边界：捕获异常并返回 `{ ok: false, error: { code, message, detail? } }`；参数 JSON Schema 校验失败同样走 `validation` 的 `ToolResult`。
- 壳层不识别异常类型，只做包装：dsh 路由映射统一信封，MCP 映射 `isError: true` 文本块。

## 查询与依赖闭环

- `normalizeScope` 保证 `projectKey` 与 `jql` 互斥且必填其一；非法 `projectKey` 固定拒绝并返回 `validation`，不做转义放行（详见 `jira-query` spec）。
- `jql` 仅作为 POST body 字段传递，不拼 URL；长度、控制字符、`maxResults`、`startAt` 与超时上限见 `core-contract.md`。
- `fields` 统一采用并集语义，允许集合为 11 项详情基础字段 ∪ 当前连接 `/field` 返回字段 ID；字段目录按规范化 `baseUrl` 缓存（默认 TTL 15 分钟 + 并发单飞），仅在无缓存或过期时查 `/field`，不因单个非法字段击穿缓存，显式 `listFields` 同步刷新缓存；越界返回 `validation` 且不发 Jira 请求。`Issue.fields` 为自描述 `Record<string, IssueFieldValue>`（含 `id`/`name`/`custom`/`schemaType?`/`value`）。
- 列表与详情双轨默认：`searchIssues` 未传 `fields` 仅请求 9 项列表基础字段（不拉 `description`/`attachment`），默认 `maxResults` 为 30（上限 100），`Page<T>` 含 `hasMore`；`getIssue` 支持可选 `fields`，未传时请求 `*navigable` 并剔除 11 项顶层字段、空值及 LexoRank 纯排序码，保留全部非空自定义字段与 8 个非空扩展系统字段（`resolution`/`components`/`fixVersions`/`versions`/`duedate`/`environment`/`parent`/`issuelinks`），补充 Sprint/parent/issuelinks 等友好归一化；`getComments` 内部翻页并设硬上限 200 条（超限截断记 `warn`）；`searchUsers` 透传 `maxResults`（默认 20，1~50）；`addComment` 限制 `body` 1~32767 字符且非纯空白；`assignIssue` 首期不支持取消指派且拒绝纯空白 `user`。
- 搜索超时 = `min(30000, connection.timeoutMs)`，其余请求使用 `connection.timeoutMs`；超时归一化为 `network`。
- 只读依赖闭环由 service 层全量提供：`/myself`、`/project`、`/status`、`/project/{key}/statuses`、`/user/search?username=`、`/field`、`/issuetype`、`/issue/{key}/transitions?expand=transitions.fields`、`/issue/{key}/comment`、`/issue/createmeta?projectKeys=...&issuetypeIds=...&expand=projects.issuetypes.fields`。
- 写操作所需候选统一由上述只读查询提供，调用方先查后写；评论写不预查、指派仅 `toCurrentUser` 解析 `/myself`、流转在本地校验前读取一次 transitions 元数据。
- 自定义字段展示经 `/field` 映射，不写死 `customfield_*` ID（C-07）。

## 工具注册与带字段流转

- `ToolDefinition` 含 `name`/`group`/`description`/`inputSchema`（规范 JSON Schema）/`requiredCapabilities`（仅 `'credentials'`）/`requiredProfileFeatures`/`execute`；策略 `all | allowlist`，默认 `all` 全量注册 17 个工具。
- 版本与活动能力：`listVersions` 按状态过滤并稳定排序；`getVersionCounts` 并发聚合计数并以 `max(0, fixed - unresolved)` 计算已解决数；`getActivity` 剥离用户 JQL 尾部 `ORDER BY` 并统一 `updated DESC`，单批拉取后展平创建、关注字段变更历史（同 `historyId` 聚合为单条事件）与评论，去重降序返回带稳定 ID、`nextStartAt`、`watermark`、`hasMore` 的 `ActivityPage`；不持有跨请求缓冲（C-02）。
- `jira_get_transitions` 返回 `requiredFields`（仅必填）与 `screenFields`（全部屏幕字段），`FieldMeta` 含 `schemaItems?`/`schemaSystem?`；`jira_transition_issue` 内部读取一次 `GET /issue/{key}/transitions?expand=transitions.fields` 后做本地 schema 校验：`transitionId` 与 `fields` 字段 ID 必须命中当前流转与 `screenFields`；必填缺失且 `hasDefaultValue !== true` 拦截并返回自描述 `validation`（附必填清单与 schema）；`hasDefaultValue === true` 缺省豁免；类型不符/`allowedValues` 不符/`supported: false` 显式拒绝；本地校验失败不发送 `POST /transitions`。
- `supported: true` 类型清单覆盖 `string`/`number`/`option`/`array`（含 `string`/`option`/`user`/`version`/`component` 元素）/`date`/`datetime`/`user`/`resolution`/`priority`/`version`/`component`；`allowedValues` 兼容对象 `{ id }`/`{ value }`/`{ name }` 与裸值比对；工具描述给出常见字段值形状示例；validator 400 归一化为含 Jira 原始明细的 `validation`，本地校验错误不含 Jira 原始明细。

## 归一化与打包

- 状态、字段、富文本、附件与 DTO 类型规则见 `core-contract.md`；`Attachment.content` 相对路径按连接 `baseUrl` 绝对化。
- 版本 `0.1.1`；prepack 步骤把 `docs/core-contract.md`、`docs/shared/07-config-and-constraints.md` 两份规范文件复制到 `packages/core` 包根目录，随 `@jira-bridge/core` 同版本发布（C-15）。
