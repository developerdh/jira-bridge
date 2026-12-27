# mcp-transport Specification

## Purpose

Defines the MCP server transport, session, and deployment security contract, enabling one server process to serve multiple clients with isolated Jira identities and per-request credentials.

## Requirements

### Requirement: 传输与会话抽象边界
系统 SHALL 将传输实现与会话管理置于可替换边界之后，使后续增加 stdio 传输时不改变工具定义与核心行为。

#### Scenario: 增加 stdio 传输
- **WHEN** 后续引入 stdio transport
- **THEN** 工具定义与核心查询服务保持不变

### Requirement: Streamable HTTP 端点
系统 SHALL 提供单端点：POST 每条 JSON-RPC 消息独立请求并接受 JSON 与 SSE 两种响应类型，通知与响应返回 202；GET MUST 固定返回 405 Method Not Allowed，首期不提供 SSE 推送流；POST 请求体上限默认 1 MiB（超限返回 413），非 `application/json` 返回 415，非法 JSON 返回 400 + `-32700`，JSON-RPC Batch 数组返回 400 + `-32600`。

#### Scenario: 客户端发送初始化请求
- **WHEN** 客户端 POST 初始化请求并声明接受 JSON 与 SSE 且通过鉴权与本地校验
- **THEN** 端点返回合法初始化响应及协商的协议版本

#### Scenario: 端点不支持服务端推送
- **WHEN** 客户端发起 GET 监听
- **THEN** 端点返回 405 Method Not Allowed

#### Scenario: 超大或非法 POST 请求体
- **WHEN** 客户端 POST 请求体超过 1 MiB、非 `application/json`、包含非法 JSON 或发送 JSON-RPC Batch 数组
- **THEN** 端点分别返回 HTTP 413、415、400 + `-32700` 或 400 + `-32600`

### Requirement: 强制会话、配置与协议版本
系统 SHALL 在初始化时下发 `Mcp-Session-Id`，后续请求 MUST 携带并校验；失效返回 404 后客户端重新初始化；客户端可 DELETE 终止；会话空闲过期窗口由 `session.ttlMs` 配置（默认 `1800000` ms，范围 `60000~86400000`，滑动续期），活动会话数上限由 `session.maxSessions` 配置（默认 `100`，范围 `1~10000`），越界或非整数拒绝启动；活动会话数按已创建且未过期、未 DELETE 的会话计；满额时先清理过期会话，仍满 MUST 拒绝新初始化并返回 HTTP 503 + JSON-RPC error `-32000`，现有会话不受影响；首期不提供无会话模式。

#### Scenario: 会话失效
- **WHEN** 客户端携带已失效的会话标识请求
- **THEN** 返回 404，客户端重新初始化后恢复

#### Scenario: 会话过期清理
- **WHEN** 会话自最后活动起超过配置的 `session.ttlMs`
- **THEN** 系统清除该会话并释放名额

#### Scenario: 缺失协议版本头
- **WHEN** 后续请求未携带协议版本头
- **THEN** 系统按默认版本 `2025-03-26` 处理

#### Scenario: 活动会话满额
- **WHEN** 清理过期会话后活动会话数仍达到 `session.maxSessions` 且客户端发起 `initialize`
- **THEN** 返回 HTTP 503 与 JSON-RPC error `-32000`，不创建会话，现有会话继续可用

#### Scenario: 非法会话配置
- **WHEN** `session.ttlMs` 或 `session.maxSessions` 非整数或超出规定范围
- **THEN** 服务启动被拒绝并指出非法配置项

### Requirement: 两层鉴权与条件 Origin 校验
系统 SHALL 分离两层鉴权：`Authorization` 经 `crypto.timingSafeEqual` 校验 `auth.tokens`（非回环必填、回环携带须命中否则 401）；服务器模式禁用共享 PAT，`connections` 仅作地址白名单，仅 `initialize` 与 `tools/call` 强制要求非空 `X-Jira-PAT`（不存会话），`DELETE`/`notifications/initialized`/`tools/list`/`ping` 豁免；非回环携带未授权 `Origin` MUST 返回 403，`auth.allowedOrigins` 非空时支持 `OPTIONS` CORS 预检（204），无 Origin 非浏览器客户端经鉴权放行，回环不校验 Origin。

#### Scenario: 默认本机启动
- **WHEN** 未指定监听地址且未配置 `session`
- **THEN** 仅绑定 `127.0.0.1`，会话 TTL 为 1800000 ms、活动会话上限为 100，Jira PAT 取自服务端 `connections` 配置

#### Scenario: 非回环无 Origin 原生客户端
- **WHEN** 非回环监听下客户端携带合法 `Authorization` 与 `X-Jira-PAT` 且未携带 Origin
- **THEN** 请求通过鉴权并进入工具处理

#### Scenario: 非回环带未授权 Origin
- **WHEN** 非回环监听下请求携带不在 `auth.allowedOrigins` 中的 Origin
- **THEN** 系统返回 HTTP 403 Forbidden

#### Scenario: 非回环 CORS 预检
- **WHEN** 非回环监听且 `auth.allowedOrigins` 非空，浏览器发送带白名单 Origin 的 `OPTIONS` 预检
- **THEN** 端点返回 HTTP 204 并附带允许的方法/头及 `Access-Control-Expose-Headers: Mcp-Session-Id`

#### Scenario: 服务器模式 `initialize` 或 `tools/call` 未携带 Jira PAT
- **WHEN** 非回环监听下客户端发起 `initialize` 或 `tools/call` 未携带 `X-Jira-PAT` 或值为空
- **THEN** 返回 HTTP 400 与 JSON-RPC error `-32602`，不创建会话、不调用 Jira，不回退到服务端共享 PAT

#### Scenario: 服务器模式 `DELETE` 或 `tools/list` 豁免 Jira PAT
- **WHEN** 非回环监听下客户端携带合法 `Authorization` 与有效 `Mcp-Session-Id` 发送 `DELETE` 或 `tools/list` 且未携带 `X-Jira-PAT`
- **THEN** 请求正常处理并释放会话或返回工具清单

#### Scenario: 回环携带错误 Authorization
- **WHEN** 回环监听下客户端携带不匹配 `auth.tokens` 的 `Authorization`
- **THEN** 系统返回 401

#### Scenario: 每请求 PAT 更新即可生效
- **WHEN** 客户端在同一会话的后续请求携带新的 `X-Jira-PAT`
- **THEN** 该请求使用新 PAT 调用 Jira，无需更换会话

#### Scenario: X-Jira-Connection 仅在初始化生效
- **WHEN** 客户端在 `initialize` 指定有效连接名，后续请求携带不同 `X-Jira-Connection`
- **THEN** 会话保持初始化时的 `connectionName` 与 `baseUrl`，后续头被忽略

#### Scenario: 服务器模式连接名无效
- **WHEN** 非回环监听下 `initialize` 指定的 `X-Jira-Connection` 不在 `connections` 中
- **THEN** 返回 HTTP 400 与 JSON-RPC error `-32602`，不创建会话

#### Scenario: 未传 X-Jira-Connection 取首项
- **WHEN** `initialize` 未携带 `X-Jira-Connection` 且 `connections` 非空
- **THEN** 会话绑定 `connections` 首项的 `name` 与规范化 `baseUrl`
