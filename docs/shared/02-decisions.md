# 决策台账

本台账是全部已定决策的唯一裁决来源。其它文档只引用编号，不另立结论。

## 接入与版本

| ID | 决策 | 理由 |
|---|---|---|
| D-01 | 直连 Jira REST API，不引入 Atlassian MCP 或其它中间层；core 按 transport 无关设计 | 减少中间层；保留多入口能力 |
| D-02 | 首期仅实装 Jira Data Center v8.21.0（REST `/rest/api/2`、PAT Bearer）；Cloud v3 只留接口与配置位 | 无 Cloud 验证环境，避免产出未经验证的假适配器 |
| D-03 | `JiraApiProfile` 策略接口 + 统一 DTO 归一化；差异切面固定为认证、搜索/分页、富文本、用户标识、端点路径；连接配置预留 `apiVersion/deploymentMode`，首期 UI 不暴露 | 后续加版本只新增 profile 与归一化适配器，不动上层 |

## 项目与依赖

| ID | 决策 | 理由 |
|---|---|---|
| D-04 | 两个独立逻辑项目：`jira-bridge`（core + mcp-server）与 `dsh-jira-panel`（dsh 壳），同置于当前工作区子目录 | 按「是否与 agent 无关」切分；包边界等同仓库边界，可随时拆仓 |
| D-05 | core 与 mcp-server 为独立包，MCP 选装；dsh 壳仅依赖 core | 非 dsh 接入不携带 dsh 内容；core 不绑定任何入口 |
| D-06 | 单向依赖 `壳 → core`；core 零 dsh/agent 依赖；core 只认 Jira 语义参数，不出现工作区/分组/会话等壳概念；CI 加依赖方向检查 | 一处修复所有入口受益；杜绝 core 反向依赖壳 |
| D-07 | core 仅定义 `CredentialsProvider`、`ConfigStore`、`Logger` 三个可选 port；未注入时初始化不抛错，受影响工具不注册或返回 `capability_unavailable`，其余能力正常运行；单测覆盖 | 保证 core 外壳无关与优雅降级 |
| D-08 | `ToolDefinition`（name/group/requiredCapabilities/requiredProfileFeatures）+ `ToolRegistry` + `ToolSelectionPolicy`（`mode: 'all' \| 'allowlist'` + `enabledTools`）；首期 `all` 全量注册 | 未来切换「默认 deny + 显式开启」无需改 core 与注册代码 |

## 能力范围

| ID | 决策 | 理由 |
|---|---|---|
| D-09 | 只读能力：JQL 搜索、Issue 详情与评论、项目/状态/用户字典、`/myself`、`/field`、`/issuetype`、`/issue/{key}/transitions`、`/issue/createmeta`；其中 `transitions` 与 `user/search` 暴露为工具，其余按内部查询提供 | 覆盖写操作与面板展示的全部依赖查询，不缺底层能力 |
| D-10 | 写能力：添加评论、流转状态、指派；默认注册，不设 `enableWriteTools` 开关，仅受凭据与 core port 能力约束 | 三项写操作依赖清晰、风险可控 |
| D-11 | 首期移除创建 Issue；保留 core 接口与 `createmeta` 只读工具 | 必填字段随「项目×问题类型」变化，`customfield_*` ID 跨实例不唯一，基础字段提交会在有必填自定义字段的项目上失败 |
| D-12 | JQL 安全：`projectKey` 校验 `^[A-Za-z][A-Za-z0-9_]*$` 并转义双引号字面量；`projectKey` 与 `jql` 互斥；`jql` 仅经 POST body 传递、不拼 URL；长度上限、禁控制字符、`fields` 显式白名单、`maxResults`/超时上限；MCP 参数 JSON Schema 约束；core 提供 `normalizeScope`/`escapeJqlLiteral` 供两壳共用 | 防止特殊字符破坏查询结构与参数注入，两壳行为一致 |

## MCP 入口

| ID | 决策 | 理由 |
|---|---|---|
| D-13 | 首期 Streamable HTTP（MCP 2025-06-18）；一次定义 `TransportAdapter` + `SessionStore` 双接口、`Mcp-Session-Id` 会话管理、协议版本头、按客户端隔离连接与凭据；stdio 留作后续 adapter | 架构一次定到位，不为首期简化留重构债；单进程可服务多客户端 |
| D-14 | `host` 可配（默认 `127.0.0.1`）；服务器模式 `0.0.0.0` + TLS 反代，非回环强制鉴权 + `Origin` 校验；默认本地安全、远程部署无需改架构 | 兼顾本机安全与服务器部署 |
| D-15 | MCP 壳不预置工作区/分组绑定存储，由工具参数直接传 `projectKey`/`jql`，或由 MCP 壳自身分组概念解析 | MCP 无工作区概念，避免引入无关抽象 |

## dsh 壳与界面

| ID | 决策 | 理由 |
|---|---|---|
| D-16 | dsh 集成覆盖完整宿主面：右侧栏两段式注册 + 全局侧栏入口/启动器 + 开始页卡片 + 快捷键；配置页三入口同源 `SettingsCard` + 面板齿轮覆盖层；host routes + client `callApi`；单文件 CSS + 构建期注入 | 与宿主既有插件体验一致 |
| D-17 | 快捷键 `K`（指本面板，非 Jira Agile 看板）；插件 ID、槽位 key 与数据属性独立 | 避让已装 `dsh-jenkins-panel` 与 `dsh-jira-tasks` |
| D-18 | `WorkspaceBinding = { projectKey?: string; jql?: string }` 按 `workspaceId` 索引，**仅属于 dsh 壳**；解析沿用宿主 `workspaceRegistry.resolveByPath(cwd)` + `sessionIds` 兜底；配置页统一管理；未绑定不查询不展示，无全局默认 JQL 回落；面板内提供内联绑定/编辑/解绑入口，与配置页共用读写函数 | core 不感知工作区；绑定关系明确、无脏数据展示 |
| D-19 | dsh 壳提供 `jira_panel_bind/get/unbind` 工具供 AI 对话配置绑定，写入后触发面板刷新；不进 core 与 MCP | 绑定配置是 dsh 壳能力，提供便捷入口 |
| D-20 | 页签式紧凑 tab 条；轻量 tab 列表，每 tab 自带 `id`/`label`/`render`、共享查询上下文（绑定 scope、连接、刷新令牌）、各自决定展示形态；首期仅 `issues` tab；列表与详情的 loading/error/empty 与刷新统一封装 | 紧凑页签不占满整行；未来可加非列表形态 tab，不引入重框架 |
| D-21 | 列表行展示状态点 + Key + Summary + 状态/类型/优先级 + 指派人 + 更新时间，顶部显示绑定来源与刷新/会话切换，自定义字段经 `/field` 映射按需扩展、不写死 `customfield_*`；点击行钻取详情（描述、评论列表与新增评论，操作条含流转/指派，先查 `transitions` 与 `user/search`） | 信息与操作闭环，字段可后续调整而不影响 core |
| D-22 | 配置归属：`dsh-jira-panel` 持有 `connections[]`、`defaultConnection`、`workspaceBindings`、`panel.defaultWidth`、`panel.refreshIntervalMs`（token 走 credential-ref）；`mcp-server` 持有 `host`、`port`、`auth`、`connections`、`toolPolicy`；core 无配置 | 配置与职责严格对齐 |
| D-23 | 样式单文件 CSS + 构建期注入，token 覆盖（`:root` 浅色 / `body[data-ds-dark-theme]` 深色），`jira_` 类名前缀与 `data-dsh-jira-panel-*` 属性 | 与 dsh 宿主 UI 风格一致、样式隔离 |

## 工程与文档管理

| ID | 决策 | 理由 |
|---|---|---|
| D-24 | 两仓同置于本地容器（容器名不限、不建 git）；`jira-bridge/` 与 `dsh-jira-panel/` 各自独立 git 仓（暂不初始化）。全部设计文档归 `jira-bridge/docs/`，分 `shared/`、`core/`、`shells/<壳名>/`；`dsh-jira-panel/` 仅放索引页与 `AGENTS.md`。跨仓引用以 `D-xx` 为唯一稳定锚点，core 包随包附带 `docs/shared/02-decisions.md`，已发布文档路径不做静默重命名；跨仓锚点校验在 CI 中只输出警告、不使构建失败；规则写入两仓 `AGENTS.md` | 单一事实源、避免多机同步与跨仓路径漂移；警告语义避免非阻断性漂移影响构建 |
| D-25 | 调整 D-24 的文档归属：`docs/shared/` 收敛为跨仓权威基线，仅保留落档规划、charter、决策台账、总体架构、配置与约束、架构图；各仓实现设计、环境前置与验证入口、跨仓依赖与联调方式归各自仓库 `docs/`；API 与协议规范事实归 `jira-bridge/docs/reference-facts.md`；过程性交接文档不入库；正常文档不含其它项目的说明；两仓补根 `README.md` 并指向 `openspec/` | 基线只承载规划本身，非规划变更不改；开发细节就近维护；仓库文档自包含、不混入过程记录 |
