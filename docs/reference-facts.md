# 事实基线

本文件只记录已核实的外部 API 与协议规范事实，不含设计取舍。对外契约见 `core-contract.md`，能力行为以 `openspec/` 规格为准。

## Jira Data Center v8.21.0 / REST v2

- REST 根：`/rest/api/2`。
- 认证：PAT `Authorization: Bearer <token>`（Jira DC 自 8.14 起支持 PAT），或 Basic Auth；8.21 可用 PAT。
- 搜索：`POST /rest/api/2/search`，body `{ jql, startAt, maxResults, fields }`，响应含 `issues`、`total`（精确）、`startAt`、`maxResults`；`fields` 缺省为 `*navigable`。
- 富文本：wiki markup / 纯文本，非 ADF。
- 用户标识：`name`（用户名），用户查询 `GET /user/search?username=`。
- 常用端点：`GET /myself`、`GET /project`、`GET /status`、`GET /project/{key}/statuses`、`GET /field`、`GET /issuetype`、`GET /issue/{key}`、`GET/POST /issue/{key}/comment`、`GET/POST /issue/{key}/transitions`、`PUT /issue/{key}/assignee`、`GET /issue/createmeta?projectKeys=...&issuetypeIds=...&expand=projects.issuetypes.fields`。
- 流转字段：`GET /issue/{key}/transitions?expand=transitions.fields` 返回流转界面字段元数据（`required`、`schema`、`allowedValues`、`hasDefaultValue`）；工作流 validator 必填字段可能不出现在该元数据中，POST 流转仍可能返回 400。
- 状态类别：状态名称可自定义且无数量限制，但 `statusCategory` 是系统固定三类（`new` / `indeterminate` / `done`），每个自定义状态必须归属其一，不能新建类别。
- 创建 Issue 元数据：`createmeta` 返回各「项目×问题类型」的字段清单与 `required` 标记；必填字段可包含 `customfield_*`，自定义字段 ID 跨实例不唯一，值形状按字段类型各异；支持按 `issuetypeIds` 定位问题类型。
- 附件：`GET /issue/{key}?fields=attachment` 返回 `fields.attachment[]`（`id`、`filename`、`size`、`mimeType`、`author`、`created`、`content`）；DC 的 `content` 指向 `/secure/attachment/{id}/{filename}`，部分 DC 实例经 SSO/2FA 时可能返回登录页。附件 multipart 上传需 `X-Atlassian-Token: no-check`。wiki 附件语法：`[^filename.ext]` 为附件链接，`!filename.png!` 为图片嵌入。

## Jira Cloud v3 差异（仅作 profile 扩展依据）

| 差异面 | Cloud | DC v8.21 |
|---|---|---|
| REST 根 | `/rest/api/3` | `/rest/api/2` |
| 认证 | Basic(email + API token)、OAuth 2.0 3LO | Bearer PAT、Basic |
| 搜索 | `POST /search/jql`；`fields` 必填、`nextPageToken` 游标、无 `total`；旧 `/search` 已于 2025-10 下线（410 Gone） | `POST /search`；`startAt/maxResults`、`total` 精确 |
| 富文本 | ADF（JSON 文档树） | wiki markup / 纯文本 |
| 用户标识 | `accountId` | `name` |
| 端点形态 | `/project/search`、`/issue/createmeta/{projectKey}/issuetypes` | `/project`、`/issue/createmeta?projectKeys=...` |

来源：Atlassian Jira Cloud REST API v3 文档、Atlassian 社区 CHANGE-2046 迁移说明、Atlassian Server/DC REST API 文档。

## MCP 传输规范要点（2025-06-18）

- 两种标准传输：stdio（客户端将 server 拉起为子进程，一客户端一进程）、Streamable HTTP（独立进程服务多客户端，取代旧 HTTP+SSE）。
- Streamable HTTP：单端点支持 POST/GET；POST 每条 JSON-RPC 消息独立请求，`Accept` 含 `application/json` 与 `text/event-stream`；通知/响应返回 202；GET 开 SSE 或返回 405。
- 会话管理为 MAY 级：初始化可下发 `Mcp-Session-Id`，后续请求须携带；失效返回 404 后重新初始化；客户端可 DELETE 终止。
- `MCP-Protocol-Version` 头校验，缺失默认 `2025-03-26`，非法 400。
- 安全：校验 `Origin` 防 DNS rebinding；本机运行仅绑 `127.0.0.1`；实现鉴权。
- 来源：`https://modelcontextprotocol.io/specification/2025-06-18/basic/transports`。
