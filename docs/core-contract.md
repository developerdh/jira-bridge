# @jira-bridge/core 对外契约

本文件是 `@jira-bridge/core` 的对外契约唯一事实源，经 prepack 复制随包同版本发布（D-27、D-60）。权威决策见包内 `02-decisions.md`，硬约束见包内 `07-config-and-constraints.md`（源码仓位于 `docs/shared/`）。对应 D-12、D-26~D-60。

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

- 连接选择优先级：工具参数 `connection` > `CoreContext.connectionName` > 壳默认连接（D-30）。
- `CoreContext.connection` 与 `CoreContext.credential` 构成直连旁路，优先级高于 `CredentialsProvider`，且不依赖凭据 port（D-33）。
- 跨实例防复用（D-52）：`credential.boundBaseUrl` 存在时，core 在发送任何 Jira HTTP 请求前校验其与选定连接 `baseUrl`（按构造规则去尾斜杠后）精确相等；不一致返回 `validation` 且不发请求。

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
- port 或凭据缺失时，core 仍注册全部工具；调用受影响工具返回 `capability_unavailable` 结构化错误，其余能力照常执行（D-32）。
- `ConfigStore` 仅用于连接发现，不作为工具注册门禁；`ToolDefinition.requiredCapabilities` 仅含 `'credentials'`（D-31）。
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
  fields?: string[];             // 已校验字段 ID；缺省由默认系统字段清单解析
  startAt: number;               // 默认 0
  maxResults: number;            // 默认 50，上限 100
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
  list(): ToolDefinition[];                      // 全部 14 个定义（固定顺序）
  get(name: string): ToolDefinition | undefined;
  select(policy: ToolSelectionPolicy): ToolDefinition[];
}

interface CoreOptions extends CorePorts {}       // 三个 port 均可省略

interface JiraCore {
  tools: ToolRegistry;
  // service 方法：searchIssues / getIssue / getComments / addComment / getTransitions /
  // transitionIssue / assignIssue / searchUsers / getMyself / listProjects / listStatuses /
  // listFields / listIssueTypes / getCreateMeta / createIssue(预留)
}

function createJiraCore(options?: CoreOptions): JiraCore;
```

- `JiraBridgeError`：profile、query 校验与 service 层统一 `throw JiraBridgeError`；未知异常在抛出前归一化为 `internal`。
- `ToolDefinition.execute`：唯一错误捕获边界——捕获 `JiraBridgeError`（及其他异常归一为 `internal`）并返回 `ToolResult`；参数 JSON Schema 校验失败同样产出 `validation` 的 `ToolResult`（D-51）。
- 壳只做包装：dsh 路由映射为统一信封；MCP 映射 `ok:false` 为 `isError: true` 的 text content block（含 `code`/`message`/`detail?`），`void` 结果映射为空文本 content block（D-49、D-51）。
- core 导出 `TOOL_INPUT_SCHEMAS: Record<string, JsonSchema>`，内容与下文 14 个工具的规范 Schema 一致，供两壳直接复用。

## Version Profile

```ts
interface JiraApiProfile {
  readonly id: 'dc-v8.21' | (string & {});
  authHeader(credential: JiraCredential): Record<string, string>;
  searchIssues(req: NormalizedSearchRequest, ctx: CoreContext): Promise<Page<Issue>>;
  getIssue(key: string, ctx: CoreContext): Promise<Issue>;
  getComments(key: string, ctx: CoreContext): Promise<Comment[]>;
  addComment(key: string, body: string, ctx: CoreContext): Promise<Comment>;
  getTransitions(key: string, ctx: CoreContext): Promise<Transition[]>;
  transition(key: string, transitionId: string, fields: Record<string, unknown> | undefined, ctx: CoreContext): Promise<void>;
  assign(key: string, user: string, ctx: CoreContext): Promise<void>;
  getProjects(ctx: CoreContext): Promise<Project[]>;
  getStatuses(projectKey: string | undefined, ctx: CoreContext): Promise<Status[]>;
  searchUsers(query: string, ctx: CoreContext): Promise<User[]>;
  getMyself(ctx: CoreContext): Promise<User>;
  getFields(ctx: CoreContext): Promise<Field[]>;
  getIssueTypes(ctx: CoreContext): Promise<IssueType[]>;
  getCreateMeta(projectKey: string, issueTypeId: string, ctx: CoreContext): Promise<CreateMeta>;
}
```

- `dc-v8.21` 使用 `/rest/api/2`、`Authorization: Bearer <PAT>`、`POST /search`（`startAt`/`maxResults`/`total` 精确）。
- Cloud v3 仅预留接口与配置位，首期不实装请求逻辑；选择未实装 profile 时返回 `capability_unavailable`，不发送 HTTP 请求。
- 版本差异切面固定五项：认证、搜索/分页、富文本、用户标识、端点路径。

## 统一 DTO

| DTO | 字段与类型 |
|---|---|
| `Issue` | `key: string`、`id: string`、`summary: string`、`description: string`、`descriptionFormat?: 'plain' \| 'wiki' \| 'adf'`、`status: Status`、`issueType: IssueType`、`priority?: Priority`、`assignee?: User`、`reporter?: User`、`created: string`、`updated: string`、`labels: string[]`、`fields: Record<string, unknown>`、`attachments: Attachment[]` |
| `Comment` | `id: string`、`author?: User`、`body: string`、`bodyFormat?: 'plain' \| 'wiki' \| 'adf'`、`created: string`、`updated: string`（不含 `attachments`，D-59） |
| `Attachment` | `id: string`、`filename: string`、`size: number`、`mimeType: string`、`created: string`、`content: string`（完整绝对 URL） |
| `Priority` | `id: string`、`name: string` |
| `FieldOption` | `id?: string`、`value: string` |
| `FieldMeta` | `id: string`、`name: string`、`required: boolean`、`schemaType: string`、`allowedValues?: FieldOption[]`、`hasDefaultValue?: boolean`、`operations?: string[]`、`supported: boolean` |
| `Transition` | `id: string`、`name: string`、`to: Status`、`hasScreen: boolean`、`requiredFields: FieldMeta[]`（仅 `required === true`）、`screenFields: FieldMeta[]`（`transitions.fields` 返回的全部屏幕字段） |
| `User` | `id: string`、`name: string`（DC 用户标识）、`displayName: string`、`emailAddress?: string` |
| `Project` | `id: string`、`key: string`、`name: string` |
| `Status` | `id: string`、`name: string`、`statusCategory: 'TODO' \| 'IN_PROGRESS' \| 'DONE' \| 'UNKNOWN'`、`statusCategoryKey?: string` |
| `Field` | `id: string`、`name: string`、`custom: boolean`、`schemaType?: string` |
| `IssueType` | `id: string`、`name: string` |
| `CreateMeta` | `projectKey: string`、`issueTypeId: string`、`fields: FieldMeta[]` |
| `Page<T>` | `items: T[]`、`total: number`、`startAt: number`、`maxResults: number` |

归一化规则（D-41、D-43、D-48、D-58、D-59）：
- `statusCategory.key`：`new→TODO`、`indeterminate→IN_PROGRESS`、`done→DONE`，未知或缺失归 `UNKNOWN` 并保留原始 `statusCategoryKey`；`Status.name` 原样透传。
- `getStatuses` 按 `status.id` 去重归并；`getCreateMeta` 以 `issueTypeId` 定位；`FieldMeta.operations` 原样透传。
- `Issue.fields` 以字段 ID 为 key，仅承载调用方显式 `fields` 请求且不属于顶层 DTO 固定字段的值；按 `Field.schemaType` 归一化：

| `schemaType` | 归一化结果 |
|---|---|
| `string` / `text` / `url` / `date` / `datetime` | `string`（原始文本/ISO 字符串） |
| `number` | `number` |
| `option` | `FieldOption \| null` |
| `array` | `string[]`（元素取名称/值文本） |
| `user` | `User` |
| 其它未识别类型 | 原值透传 |

- 富文本字段 DC 归一化为 `wiki` 并保留原始文本；MCP 返回原始文本供 AI 消费，不做渲染（D-41、D-58）。
- `attachments` 仅含元数据与完整 `content` URL，不代理下载、不内联加载；`content` 若为相对路径由 profile 基于连接 `baseUrl` 归一化为绝对 URL（D-43、D-58）。
- `Transition.requiredFields` 仅含 `required === true` 的字段；`Transition.screenFields` 含全部屏幕字段元数据；`jira_transition_issue` 的 `fields` 字段 ID 必须命中 `screenFields`，否则返回 `validation`（D-50）。

## 查询范围与安全

```ts
type JiraQueryScope = { projectKey?: string; jql?: string }; // 互斥且必填其一
```

- `normalizeScope` 保证 `projectKey` 与 `jql` 互斥且至少一个；非法 `projectKey`（不匹配 `^[A-Za-z][A-Za-z0-9_]*$`，含引号、反斜杠、空格等）**固定拒绝**并返回 `validation`，不做转义放行（D-12、`jira-query` spec）。
- `jql` 仅作为 `POST /rest/api/2/search` body 字段传递，不拼 URL；≤ 4096 字符、禁控制字符。
- `fields` 元素为字段 ID；允许集合 = 固定 11 项内置系统字段 ID（`summary`、`description`、`status`、`issuetype`、`priority`、`assignee`、`reporter`、`labels`、`created`、`updated`、`attachment`）∪ 当前连接 `GET /field` 返回的字段 ID 集合（core 按连接缓存字段目录，未命中先查 `/field`）；集合外 ID 返回 `validation` 且不发送 `POST /search`。`fields` 缺省使用上述 11 项；`Issue.fields` 未传 `fields` 时为 `{}`（D-56）。
- `maxResults` 默认 50、最大 100；`startAt` 默认 0；搜索请求生效超时 = `min(30000, connection.timeoutMs)`；其余 Jira 请求使用 `connection.timeoutMs`；超时统一归一化为 `network`（D-42、D-56）。
- core 不改写用户 JQL 排序；查询结果始终受 Jira 自身权限约束。

## 错误码

结构 `{ code, message, detail? }`；用户文案与诊断细节分离，不含凭据内容；`X-Jira-PAT` 与 token 不进入日志、错误 `message`/`detail`（D-52）。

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

## 工具清单（首期唯一全集，14 个）

所有工具统一支持可选 `connection?: string`（`^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$`，D-28、D-30）；`ToolDefinition.inputSchema` 与下文规范 JSON Schema 完全一致。

| 工具名 | 分组 | 输入 | 输出 |
|---|---|---|---|
| `jira_search_issues` | read | `scope: JiraQueryScope`、`maxResults?`（默认 50，1~100）、`startAt?`（默认 0）、`fields?`（字段 ID 数组，动态白名单）、`connection?` | `Page<Issue>` |
| `jira_get_issue` | read | `key: string`、`connection?` | `Issue` |
| `jira_get_comments` | read | `key: string`、`connection?` | `Comment[]` |
| `jira_add_comment` | write | `key: string`、`body: string`（纯文本，wiki 兼容子集）、`connection?` | `Comment` |
| `jira_get_transitions` | read | `key: string`、`connection?` | `Transition[]`（含 `requiredFields` 与 `screenFields`） |
| `jira_transition_issue` | write | `key: string`、`transitionId: string`、`fields?: Record<string, unknown>`、`connection?` | `void` |
| `jira_assign_issue` | write | `key: string`、`user?: string`、`toCurrentUser?: true`（二者互斥必填其一；DC `user` 取 `User.name`）、`connection?` | `void` |
| `jira_search_users` | read | `query: string`（≥2 字符）、`maxResults?`（1~50）、`connection?` | `User[]` |
| `jira_get_myself` | read | `connection?` | `User` |
| `jira_list_projects` | metadata | `connection?` | `Project[]` |
| `jira_list_statuses` | metadata | `projectKey?: string`、`connection?` | `Status[]` |
| `jira_list_fields` | metadata | `connection?` | `Field[]` |
| `jira_list_issuetypes` | metadata | `connection?` | `IssueType[]` |
| `jira_get_createmeta` | metadata | `projectKey: string`、`issueTypeId: string`、`connection?` | `CreateMeta` |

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
      "maxResults": { "type": "integer", "minimum": 1, "maximum": 100, "default": 50 },
      "startAt": { "type": "integer", "minimum": 0, "default": 0 },
      "fields": { "type": "array", "items": { "type": "string", "minLength": 1 }, "uniqueItems": true },
      "connection": { "type": "string", "pattern": "^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$" }
    }
  },
  "jira_get_issue": {
    "type": "object", "additionalProperties": false, "required": ["key"],
    "properties": {
      "key": { "type": "string", "pattern": "^[A-Za-z][A-Za-z0-9_]*-[0-9]+$" },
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
      "body": { "type": "string", "minLength": 1 },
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
      "maxResults": { "type": "integer", "minimum": 1, "maximum": 50 },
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
  }
}
```

### 带必填字段流转契约（D-38、D-50）

- `jira_get_transitions` 使用 `GET /issue/{key}/transitions?expand=transitions.fields`，返回 `Transition[]`，每项含 `requiredFields`（仅必填）与 `screenFields`（全部屏幕字段），字段项形状为 `FieldMeta`。
- `jira_transition_issue` 先在内部发起一次 `GET /issue/{key}/transitions?expand=transitions.fields` 取得当前可用流转与字段元数据，再做本地前置校验：
  - `transitionId` 不在当前可用流转列表 → `validation`，不发送 `POST /transitions`。
  - `fields` 中字段 ID 未出现在目标流转的 `screenFields` → `validation`，不发送 `POST /transitions`。
  - 必填字段（`requiredFields`）缺失且 `hasDefaultValue !== true` → 返回自描述 `validation` 错误（附必填字段清单与 schema），不发送 `POST /transitions`；`hasDefaultValue === true` 的字段缺省未传时豁免本地必填拦截，由 Jira 填充默认值，显式传入时仍按类型与 `allowedValues` 校验。
  - 类型不符、值不在 `allowedValues`、`supported: false` 的字段类型 → `validation`，不发送 `POST /transitions`。
  - 常见类型（`string`/`number`/`option`/`array`/`date`/`user`）透传；工具描述给出常见字段值形状示例。
- 本地校验通过后发送 `POST /issue/{key}/transitions`；工作流 validator 触发的 Jira 400 归一化为 `validation` 错误并附 Jira 原始明细（本地校验错误不含 Jira 原始明细）。

### 创建 Issue 预留（D-42）

仅 service 层声明 `createIssue` 接口，Profile 与工具均不设方法；直接调用该 service 接口返回 `capability_unavailable`。
