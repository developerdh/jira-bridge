# @jira-bridge/core 对外契约

本文件是 `@jira-bridge/core` 的对外契约唯一事实源，与 `07-config-and-constraints.md`（源码仓位于 `docs/shared/`）经 prepack 复制随包同版本发布（C-15）。当前版本 `0.1.3`。

## 连接与执行上下文

```ts
interface JiraConnectionConfig {
  name: string;                 // ^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$，大小写不敏感唯一
  baseUrl: string;              // ^https?://.+，构造时去尾斜杠
  apiVersion?: 'dc-v8.21';      // 预留，首期 UI 不暴露
  deploymentMode?: 'dc' | 'cloud'; // 预留，首期 UI 不暴露
  timeoutMs: number;            // 默认 30000，范围 1000~120000
  authRef?: string;             // 宿主 credential-ref；不存明文 token
}

interface JiraCredential {
  type: 'pat';
  token: string;                // 仅内存使用，不进 DTO、配置或日志
  boundBaseUrl?: string;        // 可选：凭据绑定的 Jira 地址（规范化去尾斜杠），core 校验与选定连接一致
}

interface CoreContext {
  connectionName?: string;
  connection?: JiraConnectionConfig;
  credential?: JiraCredential;
  requestScope?: unknown;       // 不透明作用域值，core 不解释其语义（供壳隔离会话凭据）
}
```

- 连接选择优先级：工具参数 `connection` > `CoreContext.connectionName` > 壳默认连接。
- `CoreContext.connection` 与 `CoreContext.credential` 构成直连旁路，优先级高于 `CredentialsProvider`，且不依赖凭据 port。
- 跨实例防复用：`credential.boundBaseUrl` 存在时，core 在发送任何 Jira HTTP 请求前校验其与选定连接 `baseUrl`（按构造规则去尾斜杠后）精确相等；不一致返回 `validation` 且不发请求。

## 可选 Port 与降级

```ts
interface CredentialsProvider {
  resolve(connectionName?: string, requestScope?: unknown): Promise<JiraCredential | undefined>;
}

interface ConfigStore {
  getConnection(name: string): Promise<JiraConnectionConfig | undefined>;
  listConnections(): Promise<JiraConnectionConfig[]>;
  getDefaultConnectionName(): Promise<string | undefined>;
}

interface Logger {
  debug(message: string, meta?: unknown): void;
  info(message: string, meta?: unknown): void;
  warn(message: string, meta?: unknown): void;
  error(message: string, meta?: unknown): void;
}

interface CorePorts {
  credentials?: CredentialsProvider;
  config?: ConfigStore;
  logger?: Logger;
}
```

- 三个 port 可任意子集注入；全部未注入时构造成功，不抛初始化异常（C-03）。
- port 或凭据缺失时，core 仍注册全部工具；调用受影响工具返回 `capability_unavailable` 结构化错误，其余能力照常执行。
- `ConfigStore` 仅用于连接发现，不作为工具注册门禁；`ToolDefinition.requiredCapabilities` 仅含 `'credentials'`。
- `logger` 未注入时静默跳过日志输出。

## 公开类型与工厂

```ts
type ErrorCode =
  | 'unauthorized' | 'forbidden' | 'not-found' | 'validation'
  | 'capability_unavailable' | 'rate-limited' | 'server-error'
  | 'network' | 'internal';

interface JiraBridgeErrorShape {
  code: ErrorCode;
  message: string;
  detail?: unknown;
}

class JiraBridgeError extends Error implements JiraBridgeErrorShape {
  code: ErrorCode;
  detail?: unknown;
  constructor(code: ErrorCode, message: string, detail?: unknown);
}

type ToolGroup = 'read' | 'write' | 'metadata';

type ToolResult =
  | { ok: true; value: unknown }
  | { ok: false; error: JiraBridgeErrorShape };

interface JsonSchema {            // JSON Schema 最小子集（内部类型约束）
  [key: string]: unknown;
}

interface NormalizedSearchRequest {
  jql: string;                   // normalizeScope 生成的最终 JQL（projectKey 转为 project = "KEY"），已校验
  fields?: string[];             // 已校验的显式附加字段 ID；底层发送给 Jira 始终与 9 项列表基础字段取并集
  startAt: number;               // 默认 0
  maxResults: number;            // 默认 30，上限 100
}

interface ToolDefinition {
  name: string;
  group: ToolGroup;
  description: string;
  inputSchema: JsonSchema;                       // 规范 JSON Schema，见下文
  requiredCapabilities: ReadonlyArray<'credentials'>;
  requiredProfileFeatures: ReadonlyArray<string>;
  execute(input: unknown, ctx: CoreContext): Promise<ToolResult>;
}

type ToolSelectionPolicy =
  | { mode: 'all' }
  | { mode: 'allowlist'; enabledTools: string[] };

interface ToolRegistry {
  list(): ToolDefinition[];                      // 全部 17 个定义（固定顺序）
  get(name: string): ToolDefinition | undefined;
  select(policy: ToolSelectionPolicy): ToolDefinition[];
}

interface CoreOptions extends CorePorts {}       // 三个 port 均可省略

interface JiraCore {
  tools: ToolRegistry;
  searchIssues(input: SearchIssuesInput, ctx?: CoreContext): Promise<Page<Issue>>;
  getIssue(key: string, fields?: string[], ctx?: CoreContext): Promise<Issue>;
  getComments(key: string, ctx?: CoreContext): Promise<Comment[]>;
  addComment(key: string, body: string, ctx?: CoreContext): Promise<Comment>;
  getTransitions(key: string, ctx?: CoreContext): Promise<Transition[]>;
  transitionIssue(key: string, transitionId: string, fields?: Record<string, unknown>, ctx?: CoreContext, comment?: string): Promise<void>;
  assignIssue(key: string, input: AssignIssueInput, ctx?: CoreContext): Promise<void>;
  searchUsers(query: string, maxResults?: number, ctx?: CoreContext): Promise<User[]>;
  getMyself(ctx?: CoreContext): Promise<User>;
  listProjects(ctx?: CoreContext): Promise<Project[]>;
  listStatuses(projectKey?: string, ctx?: CoreContext): Promise<Status[]>;
  listFields(ctx?: CoreContext): Promise<Field[]>;
  listIssueTypes(ctx?: CoreContext): Promise<IssueType[]>;
  getCreateMeta(projectKey: string, issueTypeId: string, ctx?: CoreContext): Promise<CreateMeta>;
  listVersions(projectKey: string, opts?: ListVersionsOptions, ctx?: CoreContext): Promise<Page<ProjectVersion>>;
  getVersionCounts(versionId: string, ctx?: CoreContext): Promise<VersionIssueCounts>;
  getActivity(scope: JiraQueryScope, opts?: GetActivityOptions, ctx?: CoreContext): Promise<ActivityPage>;
  createIssue(input: CreateIssueInput, ctx?: CoreContext): Promise<Issue>; // 仅预留，返回 capability_unavailable
}

function createJiraCore(options?: CoreOptions): JiraCore;
```

- `JiraBridgeError`：profile、query 校验与 service 层统一 `throw JiraBridgeError`；未知异常在抛出前归一化为 `internal`。
- `ToolDefinition.execute`：唯一错误捕获边界——捕获 `JiraBridgeError`（及其他异常归一为 `internal`）并返回 `ToolResult`；参数 JSON Schema 校验失败同样产出 `validation` 的 `ToolResult`。成功返回前，对面向 AI/MCP 的工具输出正文统一执行高置信度敏感信息脱敏（私钥块、认证头、JWT、带密码连接串、主流平台固定前缀密钥、高确定性中英文键值密码/令牌及已知 PAT 明文，跳过元数据键与占位符）；对 `environment` 字段（含顶层 `Issue.environment` 与自描述 `fields.environment` 的 `{ id: 'environment', value }`）额外执行结构化 Mock 脱敏；core Service 能力层（`core.getIssue` 等）保留原文供面向用户的只读面板 UI 展示。
- 壳只做包装：dsh 路由映射为统一信封；MCP 映射 `ok:false` 为 `isError: true` 的 text content block（含 `code`/`message`/`detail?`），`void` 结果映射为空文本 content block。
- core 导出 `TOOL_INPUT_SCHEMAS: Record<string, JsonSchema>`，内容与下文 17 个工具的规范 Schema 一致，供两壳直接复用；`validateToolInput(toolName, input, schema)` 为共享的外部输入校验入口（支持 `enum` 等 JSON Schema 子集）。

三个新增服务 `listVersions` / `getVersionCounts` / `getActivity` 为无状态纯只读方法：不持有跨请求缓存、翻批缓冲或工作区/会话概念（C-01、C-02）；同一 `CoreContext` 的连接解析、`boundBaseUrl` 校验与错误归一化规则与既有服务完全一致。

### AI 工具出口 `environment` 字段结构化 Mock 脱敏（0.1.2）

导出 `mockEnvironmentText(input, options?: { allowedWords?: readonly string[] }): string`，供外壳客户端对齐语义；所有正则线性无回溯（ReDoS-safe），仅作用于 AI/MCP 工具输出，不改动 Jira 原始数据。分层规则：

1. **高置信度密钥全屏蔽**：复用私钥块、`Authorization` 头、JWT、平台固定前缀密钥与高确定性键值密码/令牌规则，输出 `[REDACTED:...]`，**不留首尾字符**。
2. **全角归一化**：将全角 ASCII（保留中文括号 `（）`）与全角空格映射为半角，阻断全角绕过。
3. **结构化地址**：按 `jdbc:` URL → 标准协议 URL（以空白/引号/标点/CJK 为终止符，authority 按 `lastIndexOf('@')` 拆分以支持密码内含 `@`）→ 邮箱 → IPv6（含压缩与 `[addr]:port`）→ IPv4（含 `:port`、CIDR 与空格拆分）→ 裸 `host:port` → 限定层数裸域名顺序识别，统一替换为固定 `***`。
4. **标签与账密对**：中英文高置信度键标签（`:`/`：`/`=`/空格分隔，含 `端口`/`port`）值固定 `***`；非白名单斜杠账密对替换为 `***`，放行 `iOS/Android`、`H5/Web` 等安全环境词对。
5. **兜底 token**：安全环境词白名单（`dev`/`sit`/`uat`/`prod`/`windows`/`chrome`/`ios`/`android` 等）与短版本号（`128`、`v2.3.1`、`2026`）原样保留；其余 token 长度 `< 5` 全屏蔽为 `***`，长度 `>= 5` 仅保留首尾各 1 位字母/数字并以 `***` 填充；`>= 6` 位纯数字串同样处理。

**已知固有边界**（正则无法在无上下文条件下 100% 区分）：
1. 无前缀且恰好等于白名单英文词的裸密码（如裸写 `test`）；
2. 无前缀的 4 位纯数字短口令（如 `9527`），`>= 6` 位纯数字已稳定拦截；
3. 刻意拆成单字母空格的绕过写法（如 `a d m i n / p a s s`）。

## Version Profile

```ts
interface JiraApiProfile {
  readonly id: 'dc-v8.21' | (string & {});
  authHeader(credential: JiraCredential): Record<string, string>;
  searchIssues(req: NormalizedSearchRequest, ctx: CoreContext): Promise<Page<Issue>>;
  getIssue(key: string, fields: string[] | undefined, ctx: CoreContext): Promise<Issue>;
  getComments(key: string, ctx: CoreContext): Promise<Comment[]>;
  addComment(key: string, body: string, ctx: CoreContext): Promise<Comment>;
  getTransitions(key: string, ctx: CoreContext): Promise<Transition[]>;
  transition(key: string, transitionId: string, fields: Record<string, unknown> | undefined, ctx: CoreContext, comment?: string): Promise<void>;
  assign(key: string, user: string, ctx: CoreContext): Promise<void>;
  getProjects(ctx: CoreContext): Promise<Project[]>;
  getStatuses(projectKey: string | undefined, ctx: CoreContext): Promise<Status[]>;
  searchUsers(query: string, maxResults: number | undefined, ctx: CoreContext): Promise<User[]>;
  getMyself(ctx: CoreContext): Promise<User>;
  getFields(ctx: CoreContext): Promise<Field[]>;
  getIssueTypes(ctx: CoreContext): Promise<IssueType[]>;
  getCreateMeta(projectKey: string, issueTypeId: string, ctx: CoreContext): Promise<CreateMeta>;
  listVersions(req: ListVersionsRequest, ctx: CoreContext): Promise<Page<ProjectVersion>>;
  getVersionCounts(versionId: string, ctx: CoreContext): Promise<VersionIssueCounts>;
  searchActivity(req: ActivitySearchRequest, ctx: CoreContext): Promise<ActivitySearchPage>;
}
```

- `dc-v8.21` 使用 `/rest/api/2`、`Authorization: Bearer <PAT>`、`POST /search`（`startAt`/`maxResults`/`total` 精确）。
- 版本端点：`GET /rest/api/2/project/{projectIdOrKey}/version?startAt=...&maxResults=...&orderBy=-releaseDate`（分页端点）与并发 `GET /rest/api/2/version/{id}/relatedIssueCounts` + `GET /rest/api/2/version/{id}/unresolvedIssueCount`；`status === 'all'` 时直接透传单页分页查询；由于 DC v8.21 的 `/project/{key}/version` 不支持服务端 `status` 过滤，`unreleased`/`released`/`archived` 在 profile 内按批次分页扫描、过滤、稳定排序并切片返回 `Page<ProjectVersion>`（后续扩展支持服务端 `status` 过滤的 Jira 版本 profile 时，可直接复用 `JiraApiProfile.listVersions(req, ctx)` 透传分页与状态筛选）。DC REST v2 的 `unresolvedIssueCount` 返回裸整数（同时兼容 `{ count }` 包装），`issuesResolvedCount = Math.max(0, issuesFixedCount - issuesUnresolvedCount)`。活动端点：`POST /rest/api/2/search`，固定 `expand: ["changelog"]`，最小系统字段集 `summary`、`status`、`issuetype`、`created`、`updated`、`creator`、`comment`，按 `ORDER BY updated DESC` 排序；搜索生效超时 `min(30000, connection.timeoutMs)`。
- HTTP 客户端强制 `redirect: 'manual'`，禁止自动跨源重定向以防 PAT 泄露；遇到 3xx 跳转或非 JSON（如 `text/html` SSO 登录页）响应时，分别归一化为 `unauthorized`（跳转登录页/HTML 登录页）或带诊断细节的 `server-error`/`network`，不落入 `internal`。
- Cloud v3 仅预留接口与配置位，首期不实装请求逻辑；选择未实装 profile 时返回 `capability_unavailable`，不发送 HTTP 请求。
- 版本差异切面固定五项：认证、搜索/分页、富文本、用户标识、端点路径。

## 统一 DTO

| DTO | 字段与类型 |
|---|---|
| `IssueFieldValue` | `id: string`、`name: string`（来自 `/field` 字典可读名）、`custom: boolean`、`schemaType?: string`、`value: unknown`（按 `schemaType` 归一化） |
| `Issue` | `key: string`、`id: string`、`summary: string`、`description?: string`（`getIssue` 必返；`searchIssues` 仅显式请求时返回）、`descriptionFormat?: 'plain' \| 'wiki' \| 'adf'`、`status: Status`、`issueType: IssueType`、`priority?: Priority`、`assignee?: User`、`reporter?: User`、`created: string`、`updated: string`、`labels: string[]`、`fields: Record<string, IssueFieldValue>`、`attachments?: Attachment[]`（`getIssue` 必返；`searchIssues` 仅显式请求时返回） |
| `Comment` | `id: string`、`author?: User`、`body: string`、`bodyFormat?: 'plain' \| 'wiki' \| 'adf'`、`created: string`、`updated: string`（不含 `attachments`） |
| `Attachment` | `id: string`、`filename: string`、`size: number`、`mimeType: string`、`created: string`、`content: string`（完整绝对 URL） |
| `Priority` | `id: string`、`name: string` |
| `FieldOption` | `id?: string`、`value: string` |
| `FieldMeta` | `id: string`、`name: string`、`required: boolean`、`schemaType: string`、`schemaItems?: string`、`schemaSystem?: string`、`allowedValues?: FieldOption[]`、`hasDefaultValue?: boolean`、`operations?: string[]`、`supported: boolean` |
| `Transition` | `id: string`、`name: string`、`to: Status`、`hasScreen: boolean`、`requiredFields: FieldMeta[]`（仅 `required === true`）、`screenFields: FieldMeta[]`（`transitions.fields` 返回的全部屏幕字段） |
| `User` | `id: string`、`name: string`（DC 用户标识）、`displayName: string`、`emailAddress?: string` |
| `Project` | `id: string`、`key: string`、`name: string` |
| `Status` | `id: string`、`name: string`、`statusCategory: 'TODO' \| 'IN_PROGRESS' \| 'DONE' \| 'UNKNOWN'`、`statusCategoryKey?: string` |
| `Field` | `id: string`、`name: string`、`custom: boolean`、`schemaType?: string` |
| `IssueType` | `id: string`、`name: string` |
| `CreateMeta` | `projectKey: string`、`issueTypeId: string`、`fields: FieldMeta[]` |
| `ProjectVersion` | `id: string`、`name: string`、`released: boolean`、`archived: boolean`、`overdue: boolean`、`description?: string`、`startDate?: string`、`releaseDate?: string`（可选字段缺失或空串时为 `undefined`） |
| `VersionStatusFilter` | `'unreleased' \| 'released' \| 'archived' \| 'all'` |
| `ListVersionsOptions` | `{ status?: VersionStatusFilter; startAt?: number; maxResults?: number }`（默认 `status: 'all'`、`startAt: 0`、`maxResults: 20`，上限 `100`） |
| `ListVersionsRequest` | `{ projectKey: string; status: VersionStatusFilter; startAt: number; maxResults: number }`（profile 层分页版本查询归一化请求，供扩展新 Jira 版本 profile 复用） |
| `VersionIssueCounts` | `issuesFixedCount: number`、`issuesUnresolvedCount: number`、`issuesResolvedCount: number`、`issuesAffectedCount: number` |
| `ActivityEventType` | `'created' \| 'change' \| 'comment'` |
| `ActivityChange` | `field: string`、`from?: string`、`to?: string`（优先取 Jira `fromString`/`toString`，缺失时回退 `from`/`to`） |
| `ActivityEvent` | `id: string`、`type: ActivityEventType`、`issueKey: string`、`issueSummary: string`、`timestamp: string`（ISO 字符串）、`author?: User`，以及按类型提供的载荷：`created` 为 `fields?: string[]`（初始关注字段），`change` 为 `changes?: ActivityChange[]`，`comment` 为 `body?: string` |
| `GetActivityOptions` | `{ startAt?: number; maxIssues?: number; maxEvents?: number; types?: ActivityEventType[] }` |
| `ActivityPage` | `items: ActivityEvent[]`、`nextStartAt: number`、`watermark?: string`、`hasMore: boolean` |
| `ActivityRawChangeItem` / `ActivityRawHistory` / `ActivityRawComment` / `ActivityIssueRecord` / `ActivitySearchRequest` / `ActivitySearchPage` | profile 层归一化后的活动原始记录类型（供自定义 profile 实现复用，不承载壳概念） |
| `Page<T>` | `items: T[]`、`total: number`、`startAt: number`、`maxResults: number`、`hasMore: boolean`（`startAt + items.length < total`） |

归一化规则：
- `statusCategory.key`：`new→TODO`、`indeterminate→IN_PROGRESS`、`done→DONE`，未知或缺失归 `UNKNOWN` 并保留原始 `statusCategoryKey`；`Status.name` 原样透传。
- `getStatuses` 按 `status.id` 去重归并；`getCreateMeta` 以 `issueTypeId` 定位；`FieldMeta.operations` 原样透传。
- `Issue.fields` 以字段 ID 为 key、值为自描述 `IssueFieldValue`，仅承载非顶层固定字段（不重复 11 项顶层字段）；按 `Field.schemaType` 与常见 DC 类型归一化：

| `schemaType` / DC 类型 | 归一化结果 |
|---|---|
| `string` / `text` / `url` / `date` / `datetime` | `string`（原始文本/ISO 字符串） |
| `number` | `number` |
| `option` | `FieldOption \| null` |
| `resolution` / `priority` / `version` / `component` | `{ id?: string, name: string } \| null`（数组场景为 `string[]` 取名称） |
| `array` | `string[]`（元素取名称/值文本；DC Agile `Sprint` 字符串解析提取 `{ id?, name, state? }` 或名称列表） |
| `user` | `User` |
| `parent` | `{ key: string, summary: string, status?: Status }` |
| `issuelinks` | `Array<{ type: string, direction: 'inward' \| 'outward', key: string, summary: string, status?: Status }>` |
| 其它未识别类型 | 原值透传 |

- 富文本字段 DC 归一化为 `wiki` 并保留原始文本；MCP 返回原始文本供 AI 消费，不做渲染。
- `attachments` 仅含元数据与完整 `content` URL，不代理下载、不内联加载；`content` 若为相对路径由 profile 基于连接 `baseUrl` 归一化为绝对 URL。
- `Transition.requiredFields` 仅含 `required === true` 的字段；`Transition.screenFields` 含全部屏幕字段元数据；`jira_transition_issue` 的 `fields` 字段 ID 必须命中 `screenFields`，否则返回 `validation`。
- `listVersions` 过滤规则：`unreleased` 为 `!released && !archived`，`released` 为 `released && !archived`，`archived` 为 `archived`，`all` 为全部；稳定排序按 `releaseDate ?? startDate ?? ''` 降序，同值按 `name` 升序，再按 `id` 升序。
- `getVersionCounts` 并发聚合两个计数端点，任一端点失败直接向上抛出归一化后的 `JiraBridgeError`（如 `not-found` / `forbidden`），不返回残缺计数。`versionId` 为空白字符串时抛出 `validation` 且不发请求。

## 查询范围与安全

```ts
type JiraQueryScope = { projectKey?: string; jql?: string }; // 互斥且必填其一
```

- `normalizeScope` 保证 `projectKey` 与 `jql` 互斥且至少一个；非法 `projectKey`（不匹配 `^[A-Za-z][A-Za-z0-9_]*$`，含引号、反斜杠、空格等）**固定拒绝**并返回 `validation`，不做转义放行（详见 `jira-query` spec）。
- `jql` 仅作为 `POST /rest/api/2/search` body 字段传递，不拼 URL；≤ 4096 字符、禁控制字符。
- `fields` 元素为字段 ID，统一采用**并集语义**；允许集合 = 固定 11 项详情基础字段 ID（`summary`、`description`、`status`、`issuetype`、`priority`、`assignee`、`reporter`、`labels`、`created`、`updated`、`attachment`）∪ 当前连接 `GET /field` 返回的字段 ID 集合。core 以规范化 `baseUrl` 为缓存键缓存字段目录（默认 TTL 15 分钟，支持并发单飞 in-flight dedup）；仅在无缓存或缓存过期时请求 `GET /field`，不因单个非法字段名击穿缓存；显式调用 `listFields` 时同步刷新缓存。集合外 ID 返回 `validation` 且不发送 Jira 请求。
- **列表 vs 详情默认字段拆分**：
  - `searchIssues` 未传 `fields` 时仅请求 9 项列表基础字段（`summary`、`status`、`issuetype`、`priority`、`assignee`、`reporter`、`labels`、`created`、`updated`，不拉 `description`/`attachment`），`Issue.fields` 为 `{}`；显式传 `fields` 时请求 `LIST_BASE_9 ∪ fields`（仅显式包含 `description`/`attachment` 时才返回对应顶层属性）。
  - `getIssue` 未传 `fields` 时请求 `*navigable`（确保含 11 项详情基础字段），在归一化层剔除 11 项顶层字段、空值（`null`/`undefined`/空串/`[]`）及纯内部排序码（如 LexoRank `com.pyxis.greenhopper.jira:gh-lexo-rank`），保留全部非空自定义字段（不设字段数硬截断）与 8 个非空扩展系统字段（`resolution`、`components`、`fixVersions`、`versions`、`duedate`、`environment`、`parent`、`issuelinks`）至 `Issue.fields`；显式传 `fields` 时请求 `DETAIL_BASE_11 ∪ fields`（空值亦保留返回）。
- `getComments` 保持返回 `Comment[]`，Profile 内部支持翻页并设硬上限 200 条（超限截断并记 `warn`）。
- `maxResults` 默认 30、最大 100；`startAt` 默认 0；`Page.hasMore = startAt + items.length < total`；搜索请求生效超时 = `min(30000, connection.timeoutMs)`；其余 Jira 请求使用 `connection.timeoutMs`；超时统一归一化为 `network`。
- core 不改写用户 JQL 排序；查询结果始终受 Jira 自身权限约束。

### 版本与活动查询语义（0.1.1）

- `listVersions(projectKey, opts?, ctx?)`：`projectKey` 须匹配 `^[A-Za-z][A-Za-z0-9_]*$`，否则抛出 `validation` 且不发请求；`opts.status` 仅接受 `VersionStatusFilter` 四值；`opts.startAt` 默认 0 且须为非负整数；`opts.maxResults` 默认 20、范围 1~100；返回 `Page<ProjectVersion>`。
- `getVersionCounts(versionId, ctx?)`：`versionId` 须为非空白字符串，否则抛出 `validation` 且不发请求；404 透传为 `not-found`。
- `getActivity(scope, opts?, ctx?)`：复用 `normalizeScope` 校验 `scope`；若用户 JQL 含尾部 `ORDER BY`（不解析引号内文本），剥离后统一追加 `ORDER BY updated DESC`。分页参数：`startAt` 默认 0 且须为非负整数；`maxIssues` 默认 15、范围 1~30；`maxEvents` 默认 100、范围 1~500；`types` 可选，元素仅允许 `created`/`change`/`comment`。越界或非法参数抛出 `validation` 且不发请求。
- 活动事件稳定 ID：`created:<issueKey>`、`history:<issueKey>:<historyId>`、`comment:<issueKey>:<commentId>`。同一 `historyId` 下多个关注字段改动聚合为单条 `change` 事件；与 Issue `created` 同时间戳的创建历史并入 `created` 事件的 `fields`，不重复产出 `change` 事件。
- 关注字段固定为 `status`、`assignee`、`Fix Version`、`priority`、`resolution`、`summary`、`description`（按 Jira `fieldId` 或 `field` 名称归一化识别），忽略 Rank 等内部排序与未列字段噪音。
- 事件按 `timestamp` 降序、同时间戳按 `id` 降序排序，并按 `id` 去重；先按 `types` 过滤，再按 `maxEvents` 截断。
- `ActivityPage.nextStartAt = startAt + 本批 Issue 数`；`watermark` 为本批最旧 Issue 的 `updated`（ISO 字符串，空批省略）；`hasMore = 本批 Issue 数 > 0 && nextStartAt < total`，反映 Issue 分批是否还有后续批次，不受 `maxEvents` 截断影响。core 不维护跨请求水位缓冲，连续无缝翻页由调用方自行管理。
- 单 Issue 内联评论受 Jira 实例配置限制时不发起 N+1 评论翻页请求；完整评论由既有 `getComments` 加载。

## 错误码

结构 `{ code, message, detail? }`；用户文案与诊断细节分离，不含凭据内容；`X-Jira-PAT` 与 token 不进入日志、错误 `message`/`detail`。

| code | 触发条件 |
|---|---|
| `unauthorized` | 401，凭据无效或过期 |
| `forbidden` | 403，权限不足 |
| `not-found` | 404，Issue/项目/端点不存在 |
| `validation` | 参数缺失、互斥冲突、非法字符、超上限、必填字段缺失、流转字段不支持、字段不在白名单、`boundBaseUrl` 不一致、validator 400 |
| `capability_unavailable` | 所需宿主 port/凭据未注入，或选择了未实装 profile，或调用仅预留的 `createIssue` service 接口 |
| `rate-limited` | 429 |
| `server-error` | 5xx |
| `network` | 连接失败或超时 |
| `internal` | 未分类内部异常的兜底码 |

## 工具清单（唯一全集，20 个）

所有工具统一支持可选 `connection?: string`（`^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$`）；`ToolDefinition.inputSchema` 与下文规范 JSON Schema 完全一致。

| 工具名 | 分组 | 输入 | 输出 |
|---|---|---|---|
| `jira_search_issues` | read | `scope: JiraQueryScope`、`maxResults?`（默认 30，1~100）、`startAt?`（默认 0）、`fields?`（字段 ID 数组，动态白名单并集）、`connection?` | `Page<Issue>`（含 `hasMore`） |
| `jira_get_issue` | read | `key: string`、`fields?`（字段 ID 数组，动态白名单并集；缺省返回 11 项基础 + 8 项非空扩展系统字段 + 全部非空自定义字段）、`connection?` | `Issue` |
| `jira_get_comments` | read | `key: string`、`connection?` | `Comment[]` |
| `jira_add_comment` | write | `key: string`、`body: string`（纯文本，wiki 兼容子集，1~32767 字符且非纯空白）、`attachments?: AttachmentInput[]`（可选，1~10 个，先预校验上传再发评论）、`appendAttachmentRefs?: boolean`（默认 `true`，自动追加缺失的 `!img!` / `[^file]`）、`connection?` | `Comment`（带附件时附加 `uploadedAttachments: Attachment[]`） |
| `jira_issue_attachment` | write | `action?: 'add' \| 'list' \| 'delete'`（默认 `'add'`）；`add` 需 `key` + `attachments: AttachmentInput[]`（1~10 个，单文件 ≤ 20 MiB，互斥传 `filePath` 或 `contentBase64` + `filename`）；`list` 需 `key`；`delete` 需 `attachmentId`；可选 `connection?` | `add`/`list` 返回 `Attachment[]`；`delete` 返回 `{ deleted: true, attachmentId }` |
| `jira_get_transitions` | read | `key: string`、`connection?` | `Transition[]`（含 `requiredFields` 与 `screenFields`） |
| `jira_transition_issue` | write | `key: string`、`transitionId: string`、`fields?: Record<string, unknown>`、`comment?: string`（可选流转备注，1~32767 字符且非纯空白）、`attachments?: AttachmentInput[]`（可选，1~10 个，本地流转校验通过后上传）、`appendAttachmentRefs?: boolean`（默认 `true`）、`connection?` | `void`（带附件时返回 `{ uploadedAttachments: Attachment[] }`） |
| `jira_assign_issue` | write | `key: string`、`user?: string`、`toCurrentUser?: true`（二者互斥必填其一；DC `user` 取 `User.name` 且非纯空白；首期不支持取消指派）、`connection?` | `void` |
| `jira_search_users` | read | `query: string`（≥2 字符）、`maxResults?`（默认 20，1~50）、`connection?` | `User[]` |
| `jira_get_myself` | read | `connection?` | `User` |
| `jira_list_projects` | metadata | `connection?` | `Project[]` |
| `jira_list_statuses` | metadata | `projectKey?: string`、`connection?` | `Status[]` |
| `jira_list_fields` | metadata | `connection?` | `Field[]` |
| `jira_list_issuetypes` | metadata | `connection?` | `IssueType[]` |
| `jira_get_createmeta` | metadata | `projectKey: string`、`issueTypeId: string`、`connection?` | `CreateMeta` |
| `jira_list_versions` | metadata | `projectKey: string`、`status?`（`unreleased` / `released` / `archived` / `all`，默认 `all`）、`startAt?`（默认 0）、`maxResults?`（默认 20，1~100）、`connection?` | `Page<ProjectVersion>` |
| `jira_get_version_counts` | read | `versionId: string`、`connection?` | `VersionIssueCounts` |
| `jira_get_activity` | read | `scope: JiraQueryScope`、`startAt?`（默认 0）、`maxIssues?`（默认 15，1~30）、`maxEvents?`（默认 100，1~500）、`types?`（`ActivityEventType[]`）、`connection?` | `ActivityPage` |
| `jira_get_worklogs` | read | `key: string`、`connection?` | `Worklog[]`（上限 200 条） |
| `jira_add_worklog` | write | `key: string`、`timeSpent?` / `timeSpentSeconds?`（二选一）、`started?`（ISO-8601）、`comment?`（≤32000，非评论）、`adjustEstimate?`（`auto` / `leave` / `new` / `manual`）、`newEstimate?`、`reduceBy?`、`visibility?`、`connection?` | `Worklog`（单次直写 `POST`，无需前置查询） |

### 工具输入 JSON Schema（规范定义）

各工具均为 `"type": "object"` 且 `"additionalProperties": false`，未列入 `required` 的属性可省略；`connection` 约束为 `{ "type": "string", "pattern": "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" }`，`key` 约束为 `{ "type": "string", "pattern": "^[A-Za-z][A-Za-z0-9_]*-[0-9]+$" }`，`projectKey` 约束为 `{ "type": "string", "pattern": "^[A-Za-z][A-Za-z0-9_]*$" }`。

```json
{
  "jira_search_issues": {
    "type": "object", "additionalProperties": false, "required": ["scope"],
    "properties": {
      "scope": { "oneOf": [
        { "type": "object", "additionalProperties": false, "required": ["projectKey"],
          "properties": { "projectKey": { "type": "string", "pattern": "^[A-Za-z][A-Za-z0-9_]*$" } } },
        { "type": "object", "additionalProperties": false, "required": ["jql"],
          "properties": { "jql": { "type": "string", "minLength": 1, "maxLength": 4096 } } }
      ] },
      "maxResults": { "type": "integer", "minimum": 1, "maximum": 100, "default": 30 },
      "startAt": { "type": "integer", "minimum": 0, "default": 0 },
      "fields": { "type": "array", "items": { "type": "string", "minLength": 1 }, "uniqueItems": true },
      "connection": { "type": "string", "pattern": "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" }
    }
  },
  "jira_get_issue": {
    "type": "object", "additionalProperties": false, "required": ["key"],
    "properties": {
      "key": { "type": "string", "pattern": "^[A-Za-z][A-Za-z0-9_]*-[0-9]+$" },
      "fields": { "type": "array", "items": { "type": "string", "minLength": 1 }, "uniqueItems": true },
      "connection": { "type": "string", "pattern": "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" }
    }
  },
  "jira_get_comments": {
    "type": "object", "additionalProperties": false, "required": ["key"],
    "properties": {
      "key": { "type": "string", "pattern": "^[A-Za-z][A-Za-z0-9_]*-[0-9]+$" },
      "connection": { "type": "string", "pattern": "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" }
    }
  },
  "jira_add_comment": {
    "type": "object", "additionalProperties": false, "required": ["key", "body"],
    "properties": {
      "key": { "type": "string", "pattern": "^[A-Za-z][A-Za-z0-9_]*-[0-9]+$" },
      "body": { "type": "string", "minLength": 1, "maxLength": 32767 },
      "connection": { "type": "string", "pattern": "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" }
    }
  },
  "jira_get_transitions": {
    "type": "object", "additionalProperties": false, "required": ["key"],
    "properties": {
      "key": { "type": "string", "pattern": "^[A-Za-z][A-Za-z0-9_]*-[0-9]+$" },
      "connection": { "type": "string", "pattern": "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" }
    }
  },
  "jira_transition_issue": {
    "type": "object", "additionalProperties": false, "required": ["key", "transitionId"],
    "properties": {
      "key": { "type": "string", "pattern": "^[A-Za-z][A-Za-z0-9_]*-[0-9]+$" },
      "transitionId": { "type": "string", "minLength": 1 },
      "fields": { "type": "object" },
      "comment": { "type": "string", "minLength": 1, "maxLength": 32767 },
      "connection": { "type": "string", "pattern": "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" }
    }
  },
  "jira_assign_issue": {
    "type": "object", "additionalProperties": false, "required": ["key"],
    "properties": {
      "key": { "type": "string", "pattern": "^[A-Za-z][A-Za-z0-9_]*-[0-9]+$" },
      "user": { "type": "string", "minLength": 1 },
      "toCurrentUser": { "type": "boolean", "const": true },
      "connection": { "type": "string", "pattern": "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" }
    },
    "oneOf": [
      { "required": ["user"], "not": { "required": ["toCurrentUser"] } },
      { "required": ["toCurrentUser"], "not": { "required": ["user"] } }
    ]
  },
  "jira_search_users": {
    "type": "object", "additionalProperties": false, "required": ["query"],
    "properties": {
      "query": { "type": "string", "minLength": 2 },
      "maxResults": { "type": "integer", "minimum": 1, "maximum": 50, "default": 20 },
      "connection": { "type": "string", "pattern": "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" }
    }
  },
  "jira_get_myself": {
    "type": "object", "additionalProperties": false,
    "properties": { "connection": { "type": "string", "pattern": "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" } }
  },
  "jira_list_projects": {
    "type": "object", "additionalProperties": false,
    "properties": { "connection": { "type": "string", "pattern": "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" } }
  },
  "jira_list_statuses": {
    "type": "object", "additionalProperties": false,
    "properties": {
      "projectKey": { "type": "string", "pattern": "^[A-Za-z][A-Za-z0-9_]*$" },
      "connection": { "type": "string", "pattern": "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" }
    }
  },
  "jira_list_fields": {
    "type": "object", "additionalProperties": false,
    "properties": { "connection": { "type": "string", "pattern": "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" } }
  },
  "jira_list_issuetypes": {
    "type": "object", "additionalProperties": false,
    "properties": { "connection": { "type": "string", "pattern": "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" } }
  },
  "jira_get_createmeta": {
    "type": "object", "additionalProperties": false, "required": ["projectKey", "issueTypeId"],
    "properties": {
      "projectKey": { "type": "string", "pattern": "^[A-Za-z][A-Za-z0-9_]*$" },
      "issueTypeId": { "type": "string", "minLength": 1 },
      "connection": { "type": "string", "pattern": "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" }
    }
  },
  "jira_list_versions": {
    "type": "object", "additionalProperties": false, "required": ["projectKey"],
    "properties": {
      "projectKey": { "type": "string", "pattern": "^[A-Za-z][A-Za-z0-9_]*$" },
      "status": { "type": "string", "enum": ["unreleased", "released", "archived", "all"], "default": "all" },
      "startAt": { "type": "integer", "minimum": 0, "default": 0 },
      "maxResults": { "type": "integer", "minimum": 1, "maximum": 100, "default": 20 },
      "connection": { "type": "string", "pattern": "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" }
    }
  },
  "jira_get_version_counts": {
    "type": "object", "additionalProperties": false, "required": ["versionId"],
    "properties": {
      "versionId": { "type": "string", "minLength": 1 },
      "connection": { "type": "string", "pattern": "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" }
    }
  },
  "jira_get_activity": {
    "type": "object", "additionalProperties": false, "required": ["scope"],
    "properties": {
      "scope": { "oneOf": [
        { "type": "object", "additionalProperties": false, "required": ["projectKey"],
          "properties": { "projectKey": { "type": "string", "pattern": "^[A-Za-z][A-Za-z0-9_]*$" } } },
        { "type": "object", "additionalProperties": false, "required": ["jql"],
          "properties": { "jql": { "type": "string", "minLength": 1, "maxLength": 4096 } } }
      ] },
      "startAt": { "type": "integer", "minimum": 0, "default": 0 },
      "maxIssues": { "type": "integer", "minimum": 1, "maximum": 30, "default": 15 },
      "maxEvents": { "type": "integer", "minimum": 1, "maximum": 500, "default": 100 },
      "types": { "type": "array", "items": { "type": "string", "enum": ["created", "change", "comment"] }, "uniqueItems": true },
      "connection": { "type": "string", "pattern": "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" }
    }
  }
}
```

### 带必填字段流转契约

- `jira_get_transitions` 使用 `GET /issue/{key}/transitions?expand=transitions.fields`，返回 `Transition[]`，每项含 `requiredFields`（仅必填）与 `screenFields`（全部屏幕字段），字段项形状为 `FieldMeta`（含 `schemaItems?`、`schemaSystem?`）。
- `supported: true` 的 `schemaType` 首期清单为：`string`、`number`、`option`、`array`（元素 `schemaItems` 属 `string`/`option`/`user`/`version`/`component`）、`date`、`datetime`、`user`、`resolution`、`priority`、`version`、`component`；其余未列类型标记 `supported: false` 并显式拒绝。
- `jira_transition_issue` 先在内部发起一次 `GET /issue/{key}/transitions?expand=transitions.fields` 取得当前可用流转与字段元数据，再做本地前置校验：
  - `transitionId` 不在当前可用流转列表 → `validation`，不发送 `POST /transitions`。
  - `fields` 中字段 ID 未出现在目标流转的 `screenFields` → `validation`，不发送 `POST /transitions`。
  - 必填字段（`requiredFields`）缺失且 `hasDefaultValue !== true` → 返回自描述 `validation` 错误（附必填字段清单与 schema），不发送 `POST /transitions`；`hasDefaultValue === true` 的字段缺省未传时豁免本地必填拦截，由 Jira 填充默认值，显式传入时仍按类型与 `allowedValues` 校验。
  - 类型不符、值不在 `allowedValues`、`supported: false` 的字段类型 → `validation`，不发送 `POST /transitions`。`allowedValues` 校验兼容对象形态（按 `id`、`value` 或 `name` 匹配 `FieldOption.id`/`FieldOption.value`）与裸字符串值。
  - 支持类型透传；工具描述给出常见字段值形状示例（含 `resolution`/`priority`/`option`/`user`/`array`）。
- 本地校验通过后发送 `POST /issue/{key}/transitions`；当显式传入可选 `comment`（1~32767 字符且非纯空白，空白/超长在发送任何请求前返回 `validation`）时，若目标流转带界面（`hasScreen === true`）则在请求体中附带 `update: { comment: [{ add: { body: comment } }] }` 原子写入，若目标流转无界面（`hasScreen === false`，Jira DC 会静默丢弃 `update.comment`）则在流转成功后自动补调 `POST /issue/{key}/comment` 写入备注；工作流 validator 触发的 Jira 400 归一化为 `validation` 错误并附 Jira 原始明细（本地校验错误不含 Jira 原始明细）。

### 附件上传与组合写契约

- `jira_issue_attachment`（`action: 'add' | 'list' | 'delete'`，默认 `'add'`）与 `jira_add_comment` / `jira_transition_issue` 的可选 `attachments` 共享同一预校验管线：单次 1~10 个文件、单文件 ≤ 20 MiB；每项互斥传入 `filePath`（本地常规文件）或 `contentBase64` + `filename`；文件名禁止路径分隔符与控制字符（1~255 字符）；支持通过 `CoreOptions.attachments` 配置 `allowedFileRoots`（`realpath` 边界校验）与 `disallowLocalFilePaths`（非回环 MCP 服务器模式强制开启）。`list` 经 `GET /issue/{key}?fields=attachment` 返回 `Attachment[]`；`delete` 经 `DELETE /attachment/{id}` 删除并返回 `{ deleted: true, attachmentId }`。
- `POST /rest/api/2/issue/{key}/attachments` 使用 `multipart/form-data`（`file` 字段）与请求头 `X-Atlassian-Token: no-check`，HTTP `413` 映射为 `validation`。
- 组合调用顺序：`jira_add_comment` 先完成全量本地校验再上传附件并写评论；`jira_transition_issue` 先完成本地流转元数据与字段校验再上传附件并执行流转。若附件上传成功但后续写评论或流转失败，抛出错误的 `detail` 携带 `partialSuccess: true` 与 `uploadedAttachments: Attachment[]`，避免调用方重复上传。
- 二进制/图片附件内容不经过文本脱敏器，调用方在上传前须确认文件内容可发往 Jira。

### 创建 Issue 预留

仅 service 层声明 `createIssue` 接口，Profile 与工具均不设方法；直接调用该 service 接口返回 `capability_unavailable`。
