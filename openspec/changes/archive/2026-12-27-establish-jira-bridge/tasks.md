# Tasks

## 1. 包骨架与依赖边界

- [x] 1.1 建立 `@jira-bridge/core` 与选装 `@jira-bridge/mcp-server` 独立包结构、导出入口与初始版本 `0.1.0`，验证两包可独立安装且 core 的 package.json 不含任何壳依赖（C-01）
- [x] 1.2 配置构建、类型检查与依赖方向检查脚本，验证 core 源码出现壳概念或壳依赖时检查失败
- [x] 1.3 配置 prepack 复制 `docs/core-contract.md`、`docs/shared/07-config-and-constraints.md` 到 `packages/core` 包根目录，验证打包产物同时包含两份规范文件（C-15）

## 2. API Profile、DTO 与错误归一化

- [x] 2.1 定义 `JiraApiProfile` 契约、统一 DTO 与类型、统一错误码（含 `internal`）及 `JiraBridgeError`，验证契约覆盖认证/搜索分页/富文本/用户标识/端点路径五项切面且错误可归一化
- [x] 2.2 实装 dc-v8.21 profile（REST v2、Bearer PAT、offset 分页与精确总数、`redirect: 'manual'` 禁止跨源自动重定向），验证 DC v8.21 契约测试与重定向防护单测通过
- [x] 2.3 建立 Cloud v3 配置预留与未实装 profile 的拒绝行为，验证选择未实装 profile 时不发出 HTTP 请求并返回 `capability_unavailable`
- [x] 2.4 实现 HTTP 状态码、3xx SSO 跳转/非 JSON 登录页与网络异常到统一错误码的映射，验证 401/403/404/429/5xx/3xx/HTML 登录页/超时/未知异常均有测试、不落入 `internal` 且用户文案不含凭据
- [x] 2.5 实现状态与字段归一化，验证 `statusCategory.key` 三类映射与未知归 `UNKNOWN`、状态名原样透传、`getStatuses` 按 id 去重、`getCreateMeta` 用 `issueTypeId`、`Issue.fields` 按 `schemaType` 归一化（string/number/option/array/user）、`Attachment.content` 绝对化、`Comment` 不含 `attachments`

## 3. 连接上下文、可选 Port 与降级

- [x] 3.1 定义 `JiraConnectionConfig`、`JiraCredential`、`CoreContext` 与三个可选 port（`CredentialsProvider.resolve` 为异步并接受 `requestScope`），验证空能力集与任意子集注入均可成功构造
- [x] 3.2 实现唯一降级行为：port 或凭据缺失时工具仍注册、调用返回 `capability_unavailable`，验证单测覆盖「无凭据」「无日志」「直连旁路」「未实装 profile」且 `tools/list` 不变
- [x] 3.3 实现工具参数 `connection` > `CoreContext.connectionName` > 壳默认连接的优先级与 `ConfigStore` 连接发现，验证多连接路由不串号
- [x] 3.4 实现 `credential.boundBaseUrl` 与选定连接 `baseUrl` 不一致时返回 `validation` 且不发 HTTP 请求，验证跨地址复用凭据被拒绝

## 4. 查询范围与搜索

- [x] 4.1 实现 `JiraQueryScope` 互斥与非法 `projectKey` 固定拒绝，验证同时传入、均缺失、含引号/反斜杠/空格的输入均返回 `validation` 且不发 Jira 请求
- [x] 4.2 实现 JQL ≤ 4096、禁控制字符、动态 `fields` 白名单并集语义（按规范化 `baseUrl` 缓存 + 15 分钟 TTL + 并发单飞，不因单个非法字段击穿缓存，`listFields` 刷新缓存）、列表默认 9 项轻量字段（不拉 `description`/`attachment`）、`maxResults` 默认 30/最大 100、`startAt` 默认 0，搜索超时 `min(30000, connection.timeoutMs)`，验证 JQL 仅出现在 POST body、非法字段与超限请求返回 `validation` 且不发 `POST /search`、缓存有效时非法字段不触发 `GET /field`
- [x] 4.3 实现统一 Issue 搜索与分页归一化（`Page.items` 与 `Page.hasMore`），验证 DC 搜索结果映射为统一 DTO、显式 `fields` 返回自描述 `IssueFieldValue` 且权限错误按归一化错误码返回

## 5. 服务层与依赖闭环

- [x] 5.1 实现只读查询闭环（详情支持可选 `fields` 并集语义，默认拉 `*navigable` 返回 11 项基础 + 8 项非空扩展系统字段 + 全部非空自定义字段并过滤 LexoRank、`Issue.fields` 为自描述 `IssueFieldValue` 并含 Sprint/parent/issuelinks 归一化；评论内部翻页上限 200 条超限记 `warn`；流转含 `expand=transitions.fields` 与 `requiredFields`/`screenFields`/`schemaItems?`/`schemaSystem?`；用户搜索透传 `maxResults` 默认 20/最大 50；当前用户、项目、状态、字段、问题类型、createmeta），验证每项均有契约测试
- [x] 5.2 实现添加评论（1~32767 字符且非纯空白）与带必填字段流转：流转工具内部读取一次 transitions 元数据；`transitionId` 不在可用流转、字段未命中 `screenFields`、必填缺失（`hasDefaultValue !== true` 时）、类型不符、`allowedValues`（兼容 `{ id }`/`{ value }`/`{ name }` 与裸值）不符、`supported: false` 均在本地拦截并返回自描述 `validation` 且不发送 `POST /transitions`；`hasDefaultValue === true` 缺省豁免；支持类型清单覆盖 `string`/`number`/`option`/`array`/`date`/`datetime`/`user`/`resolution`/`priority`/`version`/`component`；validator 400 归一化并附 Jira 原始明细
- [x] 5.3 实现指派与「指派给我」，验证 `user`（非纯空白）/`toCurrentUser` 互斥必填其一、首期不支持取消指派、DC 取 `User.name`、`user/search` 最小 2 字符与默认 20/最多 50 条
- [x] 5.4 仅 service 层声明 `createIssue` 接口且调用返回 `capability_unavailable`，Profile 与工具均不设方法；验证 createmeta 能返回必填字段与类型

## 6. 工具注册模型

- [x] 6.1 定义 `ToolDefinition`（含规范 JSON Schema `inputSchema` 与 `execute`）、`ToolRegistry`、`ToolSelectionPolicy` 与 `TOOL_INPUT_SCHEMAS`，验证 `requiredCapabilities` 仅含 `'credentials'`、`ToolResult` 判别联合与错误转换边界符合契约
- [x] 6.2 实现默认全量注册与 allowlist 切换，验证首期精确注册 14 个工具（含三项写工具、不含创建 Issue）、每个工具含可选 `connection` 且切换策略不改变定义与执行器
- [x] 6.3 实现能力约束过滤，验证宿主能力缺失时 `tools/list` 仍为全集且调用返回 `capability_unavailable`

## 7. MCP 传输与会话

- [x] 7.1 定义 `TransportAdapter`、`CreateSessionInput` 与 `SessionStore` 抽象（会话不保存 PAT，仅存连接名与 `baseUrl`），验证新增传输 adapter 不需要改动工具定义
- [x] 7.2 实装 Streamable HTTP 单端点（POST、DELETE、OPTIONS、Accept、202、协议版本头校验，GET 固定 405；POST 上限 1 MiB 超限 413、非 `application/json` 返回 415、非法 JSON 返回 400 + `-32700`、Batch 数组返回 400 + `-32600`），验证初始化、通知、异常请求体与 GET 返回行为符合规范
- [x] 7.3 实装强制 `Mcp-Session-Id` 下发与校验、失效 404 重初始化、DELETE 终止、`session.ttlMs`（默认 1800000）滑动续期与 `session.maxSessions`（默认 100）配置校验与过期清理，满额拒绝新初始化返回 HTTP 503 + JSON-RPC `-32000`，验证多客户端会话互不串扰
- [x] 7.4 实装可配 host（默认回环）、`auth.tokens` 白名单（`crypto.timingSafeEqual` 常量时间比对）、非回环 `initialize`/`tools/call` 必填 `X-Jira-PAT`（`DELETE`/`notifications/initialized`/`tools/list`/`ping` 豁免；缺失/空值返回 400 + JSON-RPC `-32602`，不存会话、不进日志）、`X-Jira-Connection` 仅初始化生效与默认取首项、服务器模式 `connections` 仅作地址白名单、回环 `Authorization` 携带即校验、条件 Origin 校验（未授权返回 403）与 `OPTIONS` CORS 预检（204 + `Access-Control-Expose-Headers: Mcp-Session-Id`），验证 401/403/400/204、无 Origin 原生客户端放行、回环缺省放行与 `DELETE`/`tools/list` 豁免 `X-Jira-PAT`
- [x] 7.5 实现 `mcp-server` 的 `ConfigStore`（默认连接为 `connections[0]`），验证连接解析与地址白名单生效

## 8. MCP 工具暴露

- [x] 8.1 从 core 注册表派生 `tools/list` 与 `tools/call`，每次 `tools/call` 同时注入 `CoreContext.connectionName = session.connectionName` 与 `CoreContext.credential`（含 `boundBaseUrl = session.baseUrl`），验证多连接下未传 `connection` 参数路由到会话绑定连接且输出与 `core-contract.md` 一致
- [x] 8.2 实现参数结构校验与 scope 直传，验证非法参数或跨实例 `connection` 参数不发起 Jira 请求、错误映射为 `isError: true` text content block、`void` 结果映射为空文本 content block

## 9. 集成校验与发布约定

- [x] 9.1 运行整包 typecheck、测试与依赖方向检查（C-01），验证全部通过且随包两份规范文件（`core-contract.md` 与 `07-config-and-constraints.md`）与 `0.1.0` 版本一致（C-15）
