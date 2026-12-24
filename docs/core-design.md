# @jira-bridge/core 实现设计

core 是与 agent 无关的 Jira 能力层，不持有配置文件、不依赖任何宿主 SDK，仅依赖 HTTP 客户端与 Node 标准库。对外契约（DTO、Ports、CoreContext、工具 Schema、错误码、数值上限）唯一事实源见 `core-contract.md`，随 `@jira-bridge/core` 同版本发布（D-27、D-60）。对应 D-01~D-03、D-05~D-12、D-26~D-60。

## 模块划分

| 模块 | 职责 |
|---|---|
| `profile/` | `JiraApiProfile` 接口 + `dc-v8.21` 实现；Cloud v3 仅接口与配置位；版本差异归一化、状态与字段归一化（D-48、D-59） |
| `ports/` | `CredentialsProvider`、`ConfigStore`、`Logger` 三个可选接口与降级实现 |
| `query/` | `JiraQueryScope`、`normalizeScope`、`escapeJqlLiteral`、`searchIssues`、查询安全、动态 `fields` 白名单与上限（D-12、D-42、D-56） |
| `services/` | Issue 详情、评论读写、流转（内部读取一次元数据并本地前置校验，D-50）、指派、字典查询、`createmeta`；`createIssue` 仅 service 声明 |
| `tools/` | `ToolDefinition`（含规范 JSON Schema）、`ToolRegistry`、`ToolSelectionPolicy`、`TOOL_INPUT_SCHEMAS`，14 个首期工具（D-28、D-51） |
| `errors/` | `JiraBridgeError`、错误码归一化与 `ToolResult` 构造（D-51） |
| `dto/` | 与版本无关的归一化类型，详见 `core-contract.md` |

## 版本 Profile 与连接上下文

- `JiraApiProfile` 的实例按 `JiraConnectionConfig` 构造，每个方法接收 `CoreContext`，由 core 在调用前按连接优先级解析配置与凭据（D-29、D-30）。
- `dc-v8.21` 对应 `/rest/api/2`，认证 `Authorization: Bearer <PAT>`，搜索 `POST /rest/api/2/search`（`startAt`/`maxResults`/`total` 精确），富文本为 wiki markup，用户标识为 `name`。
- 版本差异切面固定五项：认证、搜索/分页、富文本、用户标识、端点路径。Cloud v3 新增时只补 profile 与归一化，上层 service/tool 不变；选择未实装 profile 返回 `capability_unavailable`，不发 HTTP 请求。
- `requestScope` 为不透明作用域值，core 不解释其语义；MCP 壳按需经 `CoreContext.credential` 传入当次请求凭据，不违反 C-02。
- `credential.boundBaseUrl` 存在时在每次请求前与选定连接 `baseUrl` 比对，不一致立即抛 `validation`，不发起 HTTP 请求（D-52）。

## 可选 Port 与降级

- 三个 port 可任意子集注入；全部未注入时构造成功，不抛初始化异常（C-03）。
- port 或凭据缺失时，core 仍注册全部工具，调用受影响工具由 `execute` 返回 `capability_unavailable` 的 `ToolResult`；其余能力正常执行（D-32、D-51）。
- `ConfigStore` 仅用于连接发现，不作为工具注册门禁（D-31）；`CoreContext.connection` + `credential` 直连旁路优先于 `CredentialsProvider`（D-33）。
- 上述降级路径必须有单测覆盖。

## 错误传播

- profile、query 校验与 service 层统一 `throw JiraBridgeError`；未分类异常在抛出前归一化为 `internal`。
- `ToolDefinition.execute` 是唯一错误捕获边界：捕获异常并返回 `{ ok: false, error: { code, message, detail? } }`；参数 JSON Schema 校验失败同样走 `validation` 的 `ToolResult`。
- 壳层不识别异常类型，只做包装：dsh 路由映射统一信封，MCP 映射 `isError: true` 文本块（D-49、D-51）。

## 查询与依赖闭环

- `normalizeScope` 保证 `projectKey` 与 `jql` 互斥且必填其一；非法 `projectKey` 固定拒绝并返回 `validation`，不做转义放行（D-12、`jira-query` spec）。
- `jql` 仅作为 POST body 字段传递，不拼 URL；长度、控制字符、`maxResults`、`startAt` 与超时上限见 `core-contract.md`（D-42）。
- `fields` 允许集合为固定 11 项内置系统字段 ∪ 当前连接 `/field` 返回字段 ID（按连接缓存字段目录）；越界返回 `validation` 且不发 `POST /search`。`Issue.fields` 以字段 ID 为 key，仅承载非 DTO 固定字段（D-56、D-59）。
- 搜索超时 = `min(30000, connection.timeoutMs)`，其余请求使用 `connection.timeoutMs`；超时归一化为 `network`（D-56）。
- 只读依赖闭环由 service 层全量提供：`/myself`、`/project`、`/status`、`/project/{key}/statuses`、`/user/search?username=`、`/field`、`/issuetype`、`/issue/{key}/transitions?expand=transitions.fields`、`/issue/{key}/comment`、`/issue/createmeta?projectKeys=...&issuetypeIds=...&expand=projects.issuetypes.fields`。
- 写操作所需候选统一由上述只读查询提供，调用方先查后写；评论写不预查、指派仅 `toCurrentUser` 解析 `/myself`、流转在本地校验前读取一次 transitions 元数据（D-39、D-50）。
- 自定义字段展示经 `/field` 映射，不写死 `customfield_*` ID（C-07）。

## 工具注册与带字段流转

- `ToolDefinition` 含 `name`/`group`/`description`/`inputSchema`（规范 JSON Schema）/`requiredCapabilities`（仅 `'credentials'`）/`requiredProfileFeatures`/`execute`；策略 `all | allowlist`，首期 `all` 全量注册 14 个工具（D-08、D-28、D-31、D-51）。
- `jira_get_transitions` 返回 `requiredFields`（仅必填）与 `screenFields`（全部屏幕字段）；`jira_transition_issue` 内部读取一次 `GET /issue/{key}/transitions?expand=transitions.fields` 后做本地 schema 校验：`transitionId` 与 `fields` 字段 ID 必须命中当前流转与 `screenFields`；必填缺失且 `hasDefaultValue !== true` 拦截并返回自描述 `validation`（附必填清单与 schema）；`hasDefaultValue === true` 缺省豁免；类型不符/`allowedValues` 不符/`supported: false` 显式拒绝；本地校验失败不发送 `POST /transitions`。
- 工具描述给出常见字段值形状示例；常见类型透传、不支持类型显式拒绝；validator 400 归一化为含 Jira 原始明细的 `validation`，本地校验错误不含 Jira 原始明细（D-38、D-50）。

## 归一化与打包

- 状态、字段、富文本、附件与 DTO 类型规则见 `core-contract.md`（D-41、D-43、D-48、D-58、D-59）；`Attachment.content` 相对路径按连接 `baseUrl` 绝对化。
- 版本 `0.1.0`；prepack 步骤把 `docs/core-contract.md`、`docs/shared/02-decisions.md`、`docs/shared/07-config-and-constraints.md` 复制到 `packages/core` 包根目录，随 `@jira-bridge/core` 同版本发布（D-27、D-60）。
