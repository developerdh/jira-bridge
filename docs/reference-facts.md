# 事实基线

本文件只记录已核实的外部 API 与协议规范事实，不含设计取舍。决策见 `shared/02-decisions.md`。

## Jira Data Center v8.21.0 / REST v2

- REST 根：`/rest/api/2`。
- 认证：PAT `Authorization: Bearer <token>`（Jira DC 自 8.14 起支持 PAT），或 Basic Auth；8.21 可用 PAT。
- 搜索：`POST /rest/api/2/search`，body `{ jql, startAt, maxResults, fields }`，响应含 `issues`、`total`（精确）、`startAt`、`maxResults`；`fields` 缺省为 `*navigable`。
- 富文本：wiki markup / 纯文本，非 ADF。
- 用户标识：`name`（用户名），用户查询 `GET /user/search?username=`。
- 常用端点：`GET /myself`、`GET /project`、`GET /status`、`GET /project/{key}/statuses`、`GET /field`、`GET /issuetype`、`GET /issue/{key}`、`GET/POST /issue/{key}/comment`、`GET/POST /issue/{key}/transitions`、`PUT /issue/{key}/assignee`、`GET /issue/createmeta?projectKeys=...&issuetypeNames=...&expand=projects.issuetypes.fields`。
- 创建 Issue 元数据：`createmeta` 返回各「项目×问题类型」的字段清单与 `required` 标记；必填字段可包含 `customfield_*`，自定义字段 ID 跨实例不唯一，值形状按字段类型各异。
- 附件 multipart 需 `X-Atlassian-Token: no-check`。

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
