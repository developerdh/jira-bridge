# @jira-bridge/core 设计

core 是与 agent 无关的 Jira 能力层，不持有配置文件、不依赖任何宿主 SDK，仅依赖 HTTP 客户端与 Node 标准库。对应 D-01~D-03、D-06~D-12、D-15。

## 模块划分

| 模块 | 职责 |
|---|---|
| `profile/` | `JiraApiProfile` 接口 + `dc-v8.21` 实现；Cloud v3 仅接口与配置位；版本差异归一化 |
| `ports/` | `CredentialsProvider`、`ConfigStore`、`Logger` 三个可选接口 |
| `query/` | `JiraQueryScope`、`normalizeScope`、`escapeJqlLiteral`、`searchIssues` |
| `services/` | Issue 详情、评论读写、流转、指派、字典查询、`createmeta`；写操作接口预留 |
| `tools/` | `ToolDefinition`、`ToolRegistry`、`ToolSelectionPolicy` |
| `dto/` | 与版本无关的归一化类型（Issue、Comment、Transition、User、Project、Status、Field 等） |

## 版本 Profile 抽象

```ts
interface JiraApiProfile {
  readonly id: 'dc-v8.21' | (string & {});
  authHeader(credential: JiraCredential): Record<string, string>;
  searchIssues(req: NormalizedSearchRequest): Promise<Page<Issue>>;
  getIssue(key: string): Promise<Issue>;
  getComments(key: string): Promise<Comment[]>;
  addComment(key: string, body: string): Promise<Comment>;
  getTransitions(key: string): Promise<Transition[]>;
  transition(key: string, transitionId: string): Promise<void>;
  assign(key: string, user: string): Promise<void>;
  getProjects(): Promise<Project[]>;
  getStatuses(projectKey?: string): Promise<Status[]>;
  searchUsers(query: string): Promise<User[]>;
  getMyself(): Promise<User>;
  getFields(): Promise<Field[]>;
  getIssueTypes(): Promise<IssueType[]>;
  getCreateMeta(projectKey: string, issueTypeName: string): Promise<CreateMeta>;
}
```

- `dc-v8.21` 对应 `/rest/api/2`，认证 `Authorization: Bearer <PAT>`（DC 8.14+ 支持 PAT，8.21 可用），搜索 `POST /rest/api/2/search`（`startAt`/`maxResults`/`total`），富文本为 wiki markup/纯文本，用户标识为 `name`。
- 版本差异切面固定五项：认证、搜索/分页、富文本、用户标识、端点路径。Cloud v3 新增时只补 profile 与归一化，上层 service/tool 不变。
- 统一错误映射：`unauthorized`、`forbidden`、`not-found`、`validation`、`rate-limited`、`server-error`、`network`，用户文案与 detail 分离。

## 可选 Port 与降级语义

```ts
interface CorePorts {
  credentials?: CredentialsProvider; // resolve(connectionName) => JiraCredential | undefined
  config?: ConfigStore;              // getConnection(name) / listConnections()
  logger?: Logger;                   // debug / info / warn / error
}
```

- 注入任意子集均可构造 core；未注入项不抛初始化异常。
- 能力探测：凭据缺失时相关 Jira 调用与工具不注册（或返回 `capability_unavailable` 结构化错误）；logger 缺失时静默跳过日志；config 缺失时由壳直接传入连接配置即可运行。
- 上述降级路径必须有单测覆盖（D-07）。

## 查询范围与安全

```ts
type JiraQueryScope = { projectKey?: string; jql?: string }; // 二者互斥
```

- `normalizeScope` 保证 `projectKey` 与 `jql` 互斥；`projectKey` 严格匹配 `^[A-Za-z][A-Za-z0-9_]*$`，按 JQL 双引号字面量转义 `"` 与 `\`。
- `jql` 仅作为 `POST /rest/api/2/search` body 字段传递，不拼 URL；限制长度、禁控制字符；`fields` 显式白名单，`maxResults` 与超时设上限。
- 查询结果始终受 Jira 自身权限约束。
- `searchIssues(scope, options)` 返回归一化 `Page<Issue>`（含 `issues`、`total`、`startAt`、`maxResults`）；DC v2 的 `total` 精确。

## 依赖查询闭环

写操作与面板依赖的只读查询全部由 core 提供，不因未暴露为工具而缺失（D-09）：

- `GET /myself`、`GET /project`、`GET /status`、`GET /project/{key}/statuses`、`GET /user/search?username=`
- `GET /field`、`GET /issuetype`、`GET /issue/{key}/transitions`、`GET /issue/{key}/comment`
- `GET /issue/createmeta?projectKeys=...&issuetypeNames=...&expand=projects.issuetypes.fields`

其中 `transitions` 与 `user/search` 暴露为工具供写操作使用；其余作为内部查询按需暴露。自定义字段展示经 `/field` 映射，不写死 `customfield_*` ID。

## 工具注册模型

```ts
interface ToolDefinition<Args = unknown, Result = unknown> {
  name: string;
  group: 'read' | 'write' | 'metadata' | 'panel';
  description: string;
  requiredCapabilities: Array<'credentials' | 'config'>;
  requiredProfileFeatures: string[];
  inputSchema: JsonSchema;
  execute(args: Args, ctx: CoreContext): Promise<Result>;
}

interface ToolSelectionPolicy {
  mode: 'all' | 'allowlist';
  enabledTools?: string[];
}
```

- 首期 `mode: 'all'` 全量注册（D-08、D-10）；未来切 `allowlist` 仅启用指定工具，不改 core 与注册代码。
- 首期工具清单：JQL 搜索、Issue 详情、评论读取/添加、流转查询/执行、指派、用户搜索、`createmeta`、项目/状态/字段/问题类型字典；创建 Issue 不注册（保留 service 接口）。

## 接口契约附录

### 统一 DTO 核心字段

| DTO | 字段 |
|---|---|
| `Issue` | `key`、`id`、`summary`、`description`、`status`、`issueType`、`priority`、`assignee`、`reporter`、`created`、`updated`、`labels`、`fields`（经 `/field` 映射的自定义字段） |
| `Comment` | `id`、`author`、`body`、`created`、`updated` |
| `Transition` | `id`、`name`、`to`（目标状态） |
| `User` | `id`、`name`（DC 用户标识）、`displayName`、`emailAddress?` |
| `Project` | `id`、`key`、`name` |
| `Status` | `id`、`name`、`statusCategory`（`TODO` / `IN_PROGRESS` / `DONE`） |
| `Field` | `id`、`name`、`custom`、`schemaType?` |
| `CreateMeta` | `projectKey`、`issueTypeName`、`fields: Array<{ id, name, required, schemaType, allowedValues? }>` |
| `Page<T>` | `items`、`total`、`startAt`、`maxResults` |

### 统一错误码

| code | 触发条件 |
|---|---|
| `unauthorized` | 401，凭据无效或过期 |
| `forbidden` | 403，权限不足 |
| `not-found` | 404，Issue/项目/端点不存在 |
| `validation` | 参数缺失、互斥冲突、非法字符或超上限 |
| `capability_unavailable` | 所需宿主 port 未注入或 profile 未实装 |
| `rate-limited` | 429 |
| `server-error` | 5xx |
| `network` | 连接失败或超时 |

错误结构 `{ code, message, detail? }`；用户文案与诊断细节分离，不含凭据内容。

### 工具清单与输入契约

| 工具名 | 分组 | 主要输入 | 输出 |
|---|---|---|---|
| `jira_search_issues` | read | `scope: JiraQueryScope`、`maxResults?`、`fields?` | `Page<Issue>` |
| `jira_get_issue` | read | `key: string` | `Issue` |
| `jira_get_comments` | read | `key: string` | `Comment[]` |
| `jira_add_comment` | write | `key: string`、`body: string` | `Comment` |
| `jira_get_transitions` | read | `key: string` | `Transition[]` |
| `jira_transition_issue` | write | `key: string`、`transitionId: string` | `void` |
| `jira_assign_issue` | write | `key: string`、`user?: string`、`toCurrentUser?: boolean` | `void` |
| `jira_search_users` | read | `query: string` | `User[]` |
| `jira_get_myself` | read | `{}` | `User` |
| `jira_list_projects` | metadata | `{}` | `Project[]` |
| `jira_list_statuses` | metadata | `projectKey?: string` | `Status[]` |
| `jira_list_fields` | metadata | `{}` | `Field[]` |
| `jira_list_issuetypes` | metadata | `{}` | `Array<{ id, name }>` |
| `jira_get_createmeta` | metadata | `projectKey: string`、`issueTypeName: string` | `CreateMeta` |
