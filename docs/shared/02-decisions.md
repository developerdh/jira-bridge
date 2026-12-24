# 决策台账

本台账是全部已定决策的唯一裁决来源。其它文档只引用编号，不另立结论。

「状态/替代说明」列仅用于标注被后续决策替代的子句，不改写原决策与理由文字（D-26）。

## 接入与版本

| ID | 决策 | 理由 | 状态/替代说明 |
|---|---|---|---|
| D-01 | 直连 Jira REST API，不引入 Atlassian MCP 或其它中间层；core 按 transport 无关设计 | 减少中间层；保留多入口能力 | |
| D-02 | 首期仅实装 Jira Data Center v8.21.0（REST `/rest/api/2`、PAT Bearer）；Cloud v3 只留接口与配置位 | 无 Cloud 验证环境，避免产出未经验证的假适配器 | |
| D-03 | `JiraApiProfile` 策略接口 + 统一 DTO 归一化；差异切面固定为认证、搜索/分页、富文本、用户标识、端点路径；连接配置预留 `apiVersion/deploymentMode`，首期 UI 不暴露 | 后续加版本只新增 profile 与归一化适配器，不动上层 | |

## 项目与依赖

| ID | 决策 | 理由 | 状态/替代说明 |
|---|---|---|---|
| D-04 | 两个独立逻辑项目：`jira-bridge`（core + mcp-server）与 `dsh-jira-panel`（dsh 壳），同置于当前工作区子目录 | 按「是否与 agent 无关」切分；包边界等同仓库边界，可随时拆仓 | 仓库边界与包边界的区分见 `01-charter.md` |
| D-05 | core 与 mcp-server 为独立包，MCP 选装；dsh 壳仅依赖 core | 非 dsh 接入不携带 dsh 内容；core 不绑定任何入口 | |
| D-06 | 单向依赖 `壳 → core`；core 零 dsh/agent 依赖；core 只认 Jira 语义参数，不出现工作区/分组/会话等壳概念；CI 加依赖方向检查 | 一处修复所有入口受益；杜绝 core 反向依赖壳 | |
| D-07 | core 仅定义 `CredentialsProvider`、`ConfigStore`、`Logger` 三个可选 port；未注入时初始化不抛错，受影响工具不注册或返回 `capability_unavailable`，其余能力正常运行；单测覆盖 | 保证 core 外壳无关与优雅降级 | 降级二选一由 D-32 替代：统一注册工具、调用时返回 `capability_unavailable` |
| D-08 | `ToolDefinition`（name/group/requiredCapabilities/requiredProfileFeatures）+ `ToolRegistry` + `ToolSelectionPolicy`（`mode: 'all' \| 'allowlist'` + `enabledTools`）；首期 `all` 全量注册 | 未来切换「默认 deny + 显式开启」无需改 core 与注册代码 | `requiredCapabilities` 范围由 D-31 明确 |

## 能力范围

| ID | 决策 | 理由 | 状态/替代说明 |
|---|---|---|---|
| D-09 | 只读能力：JQL 搜索、Issue 详情与评论、项目/状态/用户字典、`/myself`、`/field`、`/issuetype`、`/issue/{key}/transitions`、`/issue/createmeta`；其中 `transitions` 与 `user/search` 暴露为工具，其余按内部查询提供 | 覆盖写操作与面板展示的全部依赖查询，不缺底层能力 | 「其余按内部查询提供」子句由 D-28 替代：工具集以 D-28 的 14 个为唯一集合，其余端点由 service 提供 |
| D-10 | 写能力：添加评论、流转状态、指派；默认注册，不设 `enableWriteTools` 开关，仅受凭据与 core port 能力约束 | 三项写操作依赖清晰、风险可控 | 流转字段能力由 D-38 补齐；写操作入口范围见 D-38 |
| D-11 | 首期移除创建 Issue；保留 core 接口与 `createmeta` 只读工具 | 必填字段随「项目×问题类型」变化，`customfield_*` ID 跨实例不唯一，基础字段提交会在有必填自定义字段的项目上失败 | 「保留 core 接口」层级由 D-42 明确：仅 service 层声明接口 |
| D-12 | JQL 安全：`projectKey` 校验 `^[A-Za-z][A-Za-z0-9_]*$` 并转义双引号字面量；`projectKey` 与 `jql` 互斥；`jql` 仅经 POST body 传递、不拼 URL；长度上限、禁控制字符、`fields` 显式白名单、`maxResults`/超时上限；MCP 参数 JSON Schema 约束；core 提供 `normalizeScope`/`escapeJqlLiteral` 供两壳共用 | 防止特殊字符破坏查询结构与参数注入，两壳行为一致 | 数值上限与 `fields` 白名单语义由 D-42、D-56 明确；非法 `projectKey` 固定拒绝依据为本决策与 `jira-query` spec（原误引 D-48） |

## MCP 入口

| ID | 决策 | 理由 | 状态/替代说明 |
|---|---|---|---|
| D-13 | 首期 Streamable HTTP（MCP 2025-06-18）；一次定义 `TransportAdapter` + `SessionStore` 双接口、`Mcp-Session-Id` 会话管理、协议版本头、按客户端隔离连接与凭据；stdio 留作后续 adapter | 架构一次定到位，不为首期简化留重构债；单进程可服务多客户端 | 凭据通道与会话下发由 D-34、D-35 具体化；会话不驻留 PAT 与每请求携带规则由 D-52 细化，会话容量/过期可配置由 D-54 细化 |
| D-14 | `host` 可配（默认 `127.0.0.1`）；服务器模式 `0.0.0.0` + TLS 反代，非回环强制鉴权 + `Origin` 校验；默认本地安全、远程部署无需改架构 | 兼顾本机安全与服务器部署 | `auth` 结构与 Origin 策略由 D-34、D-36、D-37 具体化 |
| D-15 | MCP 壳不预置工作区/分组绑定存储，由工具参数直接传 `projectKey`/`jql`，或由 MCP 壳自身分组概念解析 | MCP 无工作区概念，避免引入无关抽象 | |

## dsh 壳与界面

| ID | 决策 | 理由 | 状态/替代说明 |
|---|---|---|---|
| D-16 | dsh 集成覆盖完整宿主面：右侧栏两段式注册 + 全局侧栏入口/启动器 + 开始页卡片 + 快捷键；配置页三入口同源 `SettingsCard` + 面板齿轮覆盖层；host routes + client `callApi`；单文件 CSS + 构建期注入 | 与宿主既有插件体验一致 | 路由前缀由 D-45 明确；快捷键组合由 D-46 明确 |
| D-17 | 快捷键 `K`（指本面板，非 Jira Agile 看板）；插件 ID、槽位 key 与数据属性独立 | 避让已装 `dsh-jenkins-panel` 与 `dsh-jira-tasks` | 具体组合由 D-46 明确 |
| D-18 | `WorkspaceBinding = { projectKey?: string; jql?: string }` 按 `workspaceId` 索引，**仅属于 dsh 壳**；解析沿用宿主 `workspaceRegistry.resolveByPath(cwd)` + `sessionIds` 兜底；配置页统一管理；未绑定不查询不展示，无全局默认 JQL 回落；面板内提供内联绑定/编辑/解绑入口，与配置页共用读写函数 | core 不感知工作区；绑定关系明确、无脏数据展示 | 并发合并规则由 D-47 明确 |
| D-19 | dsh 壳提供 `jira_panel_bind/get/unbind` 工具供 AI 对话配置绑定，写入后触发面板刷新；不进 core 与 MCP | 绑定配置是 dsh 壳能力，提供便捷入口 | 工具全名与错误语义由 D-44 替代 |
| D-20 | 页签式紧凑 tab 条；轻量 tab 列表，每 tab 自带 `id`/`label`/`render`、共享查询上下文（绑定 scope、连接、刷新令牌）、各自决定展示形态；首期仅 `issues` tab；列表与详情的 loading/error/empty 与刷新统一封装 | 紧凑页签不占满整行；未来可加非列表形态 tab，不引入重框架 | |
| D-21 | 列表行展示状态点 + Key + Summary + 状态/类型/优先级 + 指派人 + 更新时间，顶部显示绑定来源与刷新/会话切换，自定义字段经 `/field` 映射按需扩展、不写死 `customfield_*`；点击行钻取详情（描述、评论列表与新增评论，操作条含流转/指派，先查 `transitions` 与 `user/search`） | 信息与操作闭环，字段可后续调整而不影响 core | 详情写操作入口子句由 D-38 替代：面板改为只读详情 + 跳转链接，写操作由 AI 经 core 工具完成 |
| D-22 | 配置归属：`dsh-jira-panel` 持有 `connections[]`、`defaultConnection`、`workspaceBindings`、`panel.defaultWidth`、`panel.refreshIntervalMs`（token 走 credential-ref）；`mcp-server` 持有 `host`、`port`、`auth`、`connections`、`toolPolicy`；core 无配置 | 配置与职责严格对齐 | `connections` 补 `deploymentMode?`（D-03）；`auth` 结构由 D-34/D-36 明确；绑定并发规则由 D-47 明确 |
| D-23 | 样式单文件 CSS + 构建期注入，token 覆盖（`:root` 浅色 / `body[data-ds-dark-theme]` 深色），`jira_` 类名前缀与 `data-dsh-jira-panel-*` 属性 | 与 dsh 宿主 UI 风格一致、样式隔离 | 富文本渲染样式由 D-41 补充 |

## 工程与文档管理

| ID | 决策 | 理由 | 状态/替代说明 |
|---|---|---|---|
| D-24 | 两仓同置于本地容器（容器名不限、不建 git）；`jira-bridge/` 与 `dsh-jira-panel/` 各自独立 git 仓（暂不初始化）。全部设计文档归 `jira-bridge/docs/`，分 `shared/`、`core/`、`shells/<壳名>/`；`dsh-jira-panel/` 仅放索引页与 `AGENTS.md`。跨仓引用以 `D-xx` 为唯一稳定锚点，core 包随包附带 `docs/shared/02-decisions.md`，已发布文档路径不做静默重命名；跨仓锚点校验在 CI 中只输出警告、不使构建失败；规则写入两仓 `AGENTS.md` | 单一事实源、避免多机同步与跨仓路径漂移；警告语义避免非阻断性漂移影响构建 | git 状态、文档分层、壳仓文档归属与随包契约子句由 D-25、D-27 替代；稳定锚点、仅警告与不静默移动仍有效 |
| D-25 | 调整 D-24 的文档归属：`docs/shared/` 收敛为跨仓权威基线，仅保留落档规划、charter、决策台账、总体架构、配置与约束、架构图；各仓实现设计、环境前置与验证入口、跨仓依赖与联调方式归各自仓库 `docs/`；API 与协议规范事实归 `jira-bridge/docs/reference-facts.md`；过程性交接文档不入库；正常文档不含其它项目的说明；两仓补根 `README.md` 并指向 `openspec/` | 基线只承载规划本身，非规划变更不改；开发细节就近维护；仓库文档自包含、不混入过程记录 | |

## 契约、连接、MCP 安全与交互基线（D-26~D-49）

| ID | 决策 | 理由 | 状态/替代说明 |
|---|---|---|---|
| D-26 | 决策台账增设「状态/替代说明」列，仅用于标注被后续决策替代的子句，不改写 D-01~D-25 原决策与理由文字；新增决策落地时同步标注受影响条目并更新全部载体 | 在不改写历史结论前提下表达部分废止 | |
| D-27 | core 对外契约附录抽离为独立契约文件，经 prepack 复制随 `@jira-bridge/core` 同版本发布；下游壳对契约版本与 `D-xx` 锚点的 CI 校验均只输出警告（exit 0），不硬阻断壳 CI | 契约随包可核对，文档漂移不应中断构建 | 替代 D-24 随包附带单文件的范围；随包文件由 D-60 扩展为契约、决策台账、约束表三份 |
| D-28 | 首期 core 工具全集固定为 `jira_search_issues`、`jira_get_issue`、`jira_get_comments`、`jira_add_comment`、`jira_get_transitions`、`jira_transition_issue`、`jira_assign_issue`、`jira_search_users`、`jira_get_myself`、`jira_list_projects`、`jira_list_statuses`、`jira_list_fields`、`jira_list_issuetypes`、`jira_get_createmeta`（共 14 个）；创建 Issue 不注册 | `tools/list` 与 `ctx.tools.register` 有确定预期，契约测试可写 | 替代 D-09「其余按内部查询提供」子句 |
| D-29 | core 定义 `JiraConnectionConfig`、`JiraCredential`、`CoreContext` 与异步 `CredentialsProvider.resolve(connectionName?, requestScope?)`；`requestScope` 为不透明作用域值，core 不解释其语义；保留只读 `ConfigStore` 用于连接发现；`JiraApiProfile` 实例按连接构造并接收连接上下文 | 补齐签名级断裂，支持多连接与会话隔离且不违反 C-02 | 公开类型与错误传播模型见 D-51；`JiraCredential.boundBaseUrl` 跨实例校验与 MCP 会话接线见 D-52 |
| D-30 | 14 个 core 工具统一支持可选 `connection?: string`；连接选择优先级：工具参数 `connection` > `CoreContext.connectionName` > 壳默认连接 | 兼顾单连接 UI 与多连接 MCP/AI 切换 | |
| D-31 | `ToolDefinition.requiredCapabilities` 仅保留 `'credentials'`，`ConfigStore` 不作为工具注册门禁 | 消除「哪个工具依赖 config」歧义，直连旁路不被阻塞 | |
| D-32 | 宿主 port 或凭据缺失时，core 仍注册全部工具，调用受影响工具返回 `capability_unavailable` 结构化错误；其余能力照常执行；初始化不抛错 | `tools/list` 稳定，无需动态变更工具列表 | 替代 D-07 降级二选一；错误传播模型见 D-51 |
| D-33 | 允许调用方经 `CoreContext.connection` 与 `CoreContext.credential` 直接提供连接与认证信息，优先级高于 `CredentialsProvider`；该路径不依赖凭据 port | 与三 port 全可选一致，支持纯 Node 调用与单测 | |
| D-34 | MCP 服务端鉴权与 Jira 凭据独立：`Authorization` 仅校验 MCP 服务端访问令牌（`auth.tokens` 白名单，建议带 `label` 便于吊销）；回环模式 Jira PAT 取自服务端 `connections`；服务器模式客户端经初始化头 `X-Jira-PAT` 提供自有 PAT（可选 `X-Jira-Connection`），仅存于会话内存；Jira PAT 不进入工具参数或日志 | 两层鉴权互不覆盖，凭据不进模型上下文 | `X-Jira-PAT` 携带时机与会话不驻留 PAT 由 D-52 替代：非回环每请求携带，不存会话；`X-Jira-Connection` 仅初始化生效；回环 `Authorization` 规则见 D-53 |
| D-35 | MCP 初始化 MUST 下发 `Mcp-Session-Id`，后续请求 MUST 携带并校验；失效返回 404 触发重新初始化；首期不提供无会话模式；会话内 Jira 凭据随会话销毁 | 统一会话行为，凭据有唯一挂载点 | 「会话内 Jira 凭据随会话销毁」由 D-52 替代为会话不存 PAT；会话 TTL 与容量可配置见 D-54，满员处理见 D-53 |
| D-36 | MCP Origin 校验仅适用于非回环监听：携带 Origin 时须命中 `auth.allowedOrigins` 白名单（默认空）；未携带 Origin 的非浏览器客户端在通过 `Authorization` 鉴权后放行；回环监听不校验 Origin | 防 DNS rebinding 且不误杀原生 MCP 客户端 | 细化 D-14 Origin 校验范围 |
| D-37 | 服务器模式（非回环监听）禁用服务端共享 `connections` PAT，客户端须提供自有 Jira PAT；`toolPolicy` 首期保持服务器全局粒度，写工具权限以客户端 PAT 自身权限为界 | 与会话隔离一致，消除共享身份写风险 | 服务器模式 `connections` 仅作 `baseUrl` 白名单及默认取首项、会话 PAT 绑定 `baseUrl` 防跨实例复用由 D-52 细化 |
| D-38 | 首期完整支持 AI 经 core 工具执行带必填字段的流转：`getTransitions` 使用 `expand=transitions.fields` 返回 `requiredFields`，`jira_transition_issue` 接受 `fields` 并做本地 schema 前置校验与自描述 `validation` 错误（附必填字段清单与 Jira 原始明细），常见类型透传、不支持类型显式拒绝；工具描述给出字段值形状示例以提高一次成功率；dsh 面板只读详情并展示 `<baseUrl>/browse/<key>` 跳转链接，不设写操作入口 | 带字段流转作为完整 AI 能力一次做到；面板保持只读简洁 | 替代 D-21 详情写操作子句；写操作由 AI 经 core 工具完成；元数据取得方式、`hasDefaultValue` 豁免与 `screenFields` 由 D-50 细化；本地校验错误不含 Jira 原始明细，仅 validator 400 附原始明细 |
| D-39 | 写操作所需候选（可用流转、用户搜索、Issue 与评论）统一由 core 只读查询提供；调用方先查后写；core 写操作校验入参格式与合法性但不重复发起预查请求 | 两入口一致，无重复 Jira 请求 | 替代 C-08；适用范围由 D-50 修订：评论写不预查、指派仅 `toCurrentUser` 解析 `/myself`、`jira_transition_issue` 内部读取一次 transitions 元数据用于本地校验 |
| D-40 | `jira_assign_issue` 的 `user` 与 `toCurrentUser` 互斥且必填其一；DC 下 `user` 取 `User.name`（非 `id`），`toCurrentUser=true` 时 core 先解析 `/myself` 的 `name`；`user/search` 查询长度下限 2 字符 | 与 DC 用户标识一致，避免指派错人 | |
| D-41 | core DTO 预留 `format?: 'plain' \| 'wiki' \| 'adf'`，DC v8.21 归一化为 `wiki`；dsh 前端对 `wiki` 做只读渲染并经白名单 HTML 消毒（禁 `script`/`on*`/`javascript:`，B1 渲染器）；评论与流转文本字段提交使用纯文本（wiki 兼容子集），首期不提供富文本编辑框；MCP 返回原始文本供 AI 消费，不涉及渲染依赖 | 解决 wiki 展示可读性，XSS 面与前端复杂度可控 | `format?` 字段名由 D-58 替代为 `descriptionFormat?`/`bodyFormat?`；删除「B1 渲染器」表述，渲染白名单与协议限制见 D-58 |
| D-42 | 首期数值与参数基线：`Page<T>` 列表字段统一为 `items`；JQL ≤ 4096 字符、禁控制字符；`maxResults` 默认 50 / 最大 100，支持 `startAt`（默认 0）；core 不改写用户 JQL 排序，面板默认按 `updated` 降序展示当前页；查询超时 30000 ms；`fields` 默认系统字段白名单，调用方可传白名单内显式字段，自定义字段经 `/field` 映射按需加入；`user/search` 最小 2 字符、最多 50 条；MCP Session TTL `1800000` ms（滑动续期）与并发上限 100（固定默认值，首期不作配置项）；`createIssue` 仅 service 层声明接口且调用返回 `capability_unavailable`，Profile 与工具均不设方法；Node >= 22、pnpm >= 10 | 消除数值与对外契约字段缺口 | 明确 D-11 预留层级；`fields` 动态白名单、默认集合与搜索超时关系见 D-56；MCP 会话 TTL 与活动会话数上限改为可配置（默认值不变）见 D-54 |
| D-43 | `Issue` 与 `Comment` DTO 包含 `attachments` 元数据（`id`/`filename`/`size`/`mimeType`/`created`/`content` 完整 URL）；dsh 详情展示附件清单，图片与非图片均提供点击后浏览器打开的完整链接并附 Issue 页链接；wiki `[^file]`/`!image!` 统一转为链接文本，不在面板内联加载图片；不设附件代理、上传或下载工具 | 与只读面板一致；浏览器未登录 Jira 时由 Jira 引导登录，规避 DC `/secure/attachment` 代理缺陷 | `Comment.attachments` 由 D-59 移除，附件元数据仅 `Issue.attachments`；附件语法匹配、未命中回退与 `content` 绝对化见 D-58 |
| D-44 | dsh 壳 AI 绑定工具全名固定为 `jira_panel_bind`、`jira_panel_get_binding`、`jira_panel_unbind`，均复用壳当前工作区解析，解析失败返回结构化错误；所有绑定写入入口经 core `normalizeScope` 校验 | 统一工具名并消除非法 JQL 落库 | 替代 D-19 工具名缩写写法 |
| D-45 | dsh 壳 host/client 自建路由统一使用 `/jira/api` 前缀 | 与宿主路由隔离、口径一致 | |
| D-46 | 面板快捷键语义键 `K`，桌面绑定 `primary+K`、Web 绑定 `primary+alt+K`，插件标识与槽位 key 独立；实际冲突在安装验证时核对 | 明确跨平台组合，不臆测冲突事实 | 细化 D-17 |
| D-47 | `workspaceBindings` 写入按 `workspaceId` 合并（请求体仅含目标工作区的 binding 或 `null` 解绑），三入口共用同一读写函数；`settings.update` 仍整段原子写连接与面板配置；孤儿绑定保留不自动清理 | 消除三入口并发覆盖，兼顾工作区临时移除后恢复 | `settings.update` 入参不含 `workspaceBindings`、绑定唯一经 `bindings.update` 写入由 D-55 细化；请求体实际字段为 `workspaceId` + `binding` |
| D-48 | core profile 归一化层处理：`statusCategory.key` 映射 `new→TODO`、`indeterminate→IN_PROGRESS`、`done→DONE`，未知或缺失归 `UNKNOWN` 并保留原始 `statusCategoryKey`（面板中性色），`Status.name` 原样透传；`getStatuses` 按 `status.id` 去重归并；`getCreateMeta` 以 `issueTypeId` 定位问题类型；`Issue.fields` 自定义字段值按 `Field.schemaType` 归一化 | 兼容 Jira 自定义状态名称，消除 DC 原始形状与统一 DTO 的映射缺口 | `schemaType` 归一化目标形状见 D-59；`Issue.fields` key 与默认字段见 D-56 |
| D-49 | 错误码补 `internal` 兜底；dsh `/jira/api/*` 全部统一 POST，`sessionId` 缺失返回 `validation`；MCP `tools/call` 错误映射为 `isError: true` 的 text content block（含 `code`/`message`/`detail?`），`void` 结果映射为空文本 content block | host 路由与 MCP 错误语义一致 | `sessionId` 必填范围由 D-55 修订（全局配置路由豁免、会话路由必填并由 host 校验）；错误传播层见 D-51；MCP 拒绝细节见 D-52/D-53 |

## 契约、流转、MCP 会话与随包基线（D-50~D-60）

| ID | 决策 | 理由 | 状态/替代说明 |
|---|---|---|---|
| D-50 | 修订 D-39/C-08 适用范围：`jira_transition_issue` 在本地 schema 校验前内部发起一次 `GET /issue/{key}/transitions?expand=transitions.fields` 获取元数据，本地校验失败时不发送 `POST /issue/{key}/transitions`；`hasDefaultValue === true` 的字段缺省未传时豁免本地必填拦截（显式传入仍校验）；`Transition.requiredFields` 仅含必填字段，新增 `Transition.screenFields` 含全部屏幕字段元数据，`fields` 字段 ID 必须命中 `screenFields` 否则返回 `validation` | 消除 P0 死结，工具入参保持极简，本地校验完整覆盖且不误杀带默认值字段 | 细化 D-38、D-39、C-08，不改变工具入参集合 |
| D-51 | core 错误模型为 `JiraBridgeError` 异常：业务/校验/HTTP 映射层 throw，`ToolDefinition.execute` 捕获并返回 `ToolResult` 判别联合（`{ ok:true, value } \| { ok:false, error:{ code, message, detail? } }`），MCP 与 dsh 路由只做包装；`core-contract.md` 补全 `NormalizedSearchRequest`、`JsonSchema`、`ToolDefinition`、`ToolRegistry`、`ToolSelectionPolicy`、`CoreOptions`、`createJiraCore`；14 个工具给出规范 JSON Schema（`additionalProperties:false`、`oneOf`/`pattern`/`minLength`/`maximum`），core 导出 `TOOL_INPUT_SCHEMAS` 供壳复用 | 单一错误转换边界与单一 Schema 事实源，消除壳层分叉与手写漂移 | 补齐 D-29、D-32、D-49 的公开类型与错误边界 |
| D-52 | MCP 非回环模式下 `X-Jira-PAT` 每请求携带、不存会话（后续请求携带即生效，PAT 轮换/过期同会话下一请求更新即可）；缺失或空值返回 HTTP 400 + JSON-RPC `-32602`（`data.code: 'validation'`），`initialize` 不创建会话、其它请求不调用 Jira；`X-Jira-PAT` 不落盘、不进日志/错误 `detail`；`X-Jira-Connection` 仅 `initialize` 生效，决定会话 `connectionName` 与规范化 `baseUrl`，后续请求忽略；回环模式由服务端 `connections` 取 PAT，客户端 `X-Jira-PAT` 忽略；服务器模式 `connections` 仅作 `baseUrl` 白名单（只读地址/超时/预留版本字段，凭据字段忽略），未传 `X-Jira-Connection` 取首项，连接名无效或列表为空在 `initialize` 返回 400 + `-32602`；每次 `tools/call` 以本次请求 PAT 构造 `CoreContext.credential = { type:'pat', token, boundBaseUrl: 会话 baseUrl }`；core 校验 `credential.boundBaseUrl` 与选定连接 `baseUrl` 不一致时返回 `validation` 且不发 HTTP 请求；`McpSession` 仅存 `id`/`protocolVersion`/`connectionName`/`baseUrl`/`createdAt`/`lastActiveAt`，`SessionStore.create(CreateSessionInput)` 不接收凭据；mcp-server 实现 `ConfigStore`（`getDefaultConnectionName` 为 `connections[0]?.name`） | 会话凭据无驻留、轮换零会话切换，连接地址白名单与凭据绑定闭合跨实例泄露 | 替代 D-34/D-35 中「初始化头提供并存会话内存」「会话内凭据随会话销毁」子句；细化 D-37 |
| D-53 | MCP 活动会话满额（先清理过期后仍达 `session.maxSessions`）时拒绝新 `initialize`：HTTP 503 + JSON-RPC `-32000`，不创建会话、不返回 `Mcp-Session-Id`，现有会话不受影响；回环监听 `Authorization` 可缺省，携带时必须命中 `auth.tokens` 否则 401（`auth.tokens` 为空时携带亦 401）；MCP `GET` 固定返回 405，首期不提供 SSE 流；工具清单措辞统一为「从 14 个核心工具定义经 `ToolSelectionPolicy` 过滤后的工具集（默认全量 14 个）」 | 固定容量与鉴权边界，避免中断活跃会话与无需求流式实现 | 细化 D-34、D-35、D-42；替代 D-49 中 dsh 路由相关之外的 MCP GET 可选表述 |
| D-54 | `@jira-bridge/mcp-server` 新增可选配置 `session.ttlMs`（默认 `1800000`，范围 `60000~86400000`）与 `session.maxSessions`（默认 `100`，范围 `1~10000`），均为整数，启动时校验，越界或非整数拒绝启动；活动会话数按 `initialize` 创建且未过期、未 `DELETE` 的会话计（非 HTTP 请求并发数）；空闲超过 `ttlMs` 的会话在下一次清理/判断容量前失效并释放名额 | 保留安全默认值的同时允许部署侧按负载调整会话容量与空闲回收窗口 | 替代 D-42 中「固定默认值，首期不作配置项」子句 |
| D-55 | `settings.update` 仅原子更新 `connections`、`defaultConnection`、`panel` 三项，不含 `workspaceBindings`；绑定写入唯一经 `bindings.update`（按 `workspaceId` 合并，`null` 解绑），配置页、面板内联与 AI 绑定工具共用 host 侧同一绑定读写函数；全局配置路由 `settings.get/update`、`bindings.get/update` 不要求 `sessionId`，会话路由 `query.search`、`issue.get`、`issue.comment.list`、`user.search`、`myself`、`project.list`、`status.list`、`field.list`、`issuetype.list`、`createmeta.get`、`issue.transitions.get` 必须携带 `sessionId` 且 host 以 `ctx.sessions.get(sessionId)` 校验存在，缺失或不存在返回 `validation` 且不发 Jira 请求；壳路由 `sessionId` 为 dsh 宿主会话标识，与 MCP `Mcp-Session-Id` 无关；逐路由请求/响应字段固定于壳 `design.md` | 消除整段写覆盖绑定的并发缺陷与全局配置页无会话来源问题 | 细化 D-47、D-49；替代 D-47 中请求体仅含 binding 的表述 |
| D-56 | `fields` 元素为字段 ID；允许集合 = 固定 11 项内置系统字段 ID（`summary`、`description`、`status`、`issuetype`、`priority`、`assignee`、`reporter`、`labels`、`created`、`updated`、`attachment`）∪ 当前连接 `GET /field` 返回的字段 ID 集合（core 按连接缓存，未命中先查 `/field`）；集合外 ID 返回 `validation` 且不发 `POST /search`；`fields` 缺省使用上述 11 项；`Issue.fields` 以字段 ID 为 key，仅承载非顶层 DTO 固定字段的显式请求字段，未传 `fields` 时为 `{}`；搜索超时 = `min(30000, connection.timeoutMs)`，其余 Jira 请求使用 `connection.timeoutMs`，超时统一归 `network` | 闭合自定义字段展示与白名单语义，保证 DTO 完整且连接超时配置有效 | 细化 D-42、D-48 |
| D-57 | dsh 壳宿主入口注册按入口组执行，所需宿主槽位不可用时记录 `warn` 并跳过该入口注册（不展示），不等待、不重试、不阻塞其它入口、不抛未捕获异常；无工作区时 `jira_panel_*` 工具返回 `validation` 结构化错误且不写入绑定；面板轮询刷新不重置内联绑定表单未提交输入，工作区或会话切换时表单按新工作区重新初始化；AI 经 core 写工具成功返回（`ToolResult.ok === true`）后 host 递增面板刷新令牌并通知 client 立即重拉，失败不刷新（通知通道实现以宿主实测为准） | 消除无限等待、错误码空缺、轮询打断输入与写后延迟四类缺口，不臆造宿主 API | 细化 D-18、D-44、D-47 |
| D-58 | 富文本格式字段统一为 `Issue.descriptionFormat?` 与 `Comment.bodyFormat?`（`'plain' \| 'wiki' \| 'adf'`）；dsh 面板采用自研轻量 wiki→受限 HTML 转换 + 固定白名单（标签 `p`/`br`/`h1`~`h6`/`strong`/`em`/`del`/`code`/`pre`/`ul`/`ol`/`li`/`blockquote`/`a`，仅 `a[href]` 且协议限 `http`/`https`，附 `target="_blank"` 与 `rel="noopener noreferrer"`；禁 `<img>`、脚本/样式/内联事件/`style`/`class`）；`[^filename]`/`!filename!` 按 `Issue.attachments[].filename` 精确匹配首条输出完整 `content` 链接，未命中保留转义纯文本不拼假链接；`Attachment.content` 为相对路径时由 profile 归一化为绝对 URL | 统一字段名、消除未定义渲染器代号与 XSS/图片内联风险，附件链接行为确定 | 替代 D-41 `format?` 与「B1 渲染器」表述；细化 D-43 |
| D-59 | `Comment` DTO 移除 `attachments`，附件元数据仅 `Issue.attachments`；补全 DTO 类型：`Issue.issueType: IssueType`、`priority?: Priority`（`Priority = { id, name }`）、`Comment.author?: User`、`FieldMeta.allowedValues?: FieldOption[]`（`FieldOption = { id?, value }`）、`FieldMeta.operations?: string[]` 原样透传；`Issue.fields` 按 `schemaType` 归一化：`string`/`text`/`url`/`date`/`datetime`→`string`，`number`→`number`，`option`→`FieldOption \| null`，`array`→`string[]`，`user`→`User`，未识别类型原值透传 | DC REST v2 comment 实体不含附件列表，统一类型精度消除契约歧义 | 替代 D-43 中 `Comment` 含 `attachments` 子句；细化 D-48 |
| D-60 | `@jira-bridge/core` 与 `@jira-bridge/mcp-server` 初始版本均为 `0.1.0`，首期本地依赖接入（私有 registry 发布渠道待定）；版本唯一锚点为壳 `package.json` `dependencies["@jira-bridge/core"]` 的精确版本，跨仓文档引用只写 `D-xx`；prepack 复制 `core-contract.md`、`02-decisions.md`、`07-config-and-constraints.md` 三份到 `packages/core` 包根目录随同版本发布；壳 CI 校验依赖版本/随包文件/`D-xx` 锚点可解析仅警告（exit 0） | 版本只维护一处，约束表与决策台账可随包核对 | 扩展 D-27 随包文件范围；细化跨仓引用规则 |
