# AGENTS.md

面向在本仓库工作的 AI 代理（及人类贡献者）的操作手册。**先读本文件，再动手**。
流程性说明（发布、PR）以 [CONTRIBUTING.md](CONTRIBUTING.md) 为准，本文不重复。

## 1. 项目是什么

面向 Jira Data Center（当前接入基于 v8.21 REST API v2）的 Agent 无关能力层，包含两个独立包：

- **`@jira-bridge/core`**：零运行期外部依赖的核心库，提供 Jira REST API v2 客户端、DTO 归一化、20 个工具与规范 JSON Schema、输出脱敏与可选 Port 注入。
- **`@jira-bridge/mcp-server`**：选装 Streamable HTTP MCP 服务端（支持 MCP 2025-06-18），提供会话管理、两层鉴权（`Authorization` + `X-Jira-PAT`）与 CORS 白名单。

硬性约束（改动前先确认没破坏）：

- **单向依赖与零壳依赖（C-01）**：依赖方向严格为 `壳 → core`，CI 依赖方向检查为硬约束；`@jira-bridge/core` 不得引入任何 dsh、Agent 框架或第三方运行期依赖。
- **壳概念隔离（C-02）**：core 不感知工作区、分组、会话等壳概念，`requestScope` 作为不透明值透传。
- **凭据隔离与输出脱敏**：PAT 仅用于当前 `boundBaseUrl` 匹配的实例请求，永不进日志或错误文案；所有工具返回送入模型前统一经脱敏器处理（含 `environment` 结构化 Mock）。
- **随包契约与告警语义（C-15）**：`prepack` 将 `docs/core-contract.md` 与 `docs/shared/07-config-and-constraints.md` 复制到 `packages/core` 根目录随包同版本发布；下游壳对此两份文件的版本校验仅输出警告（exit 0），不阻断构建。

## 2. 快速开始

```sh
pnpm install
pnpm typecheck        # 全仓 tsc 类型检查
pnpm build            # 编译 packages/core 与 packages/mcp-server
pnpm check:boundary   # 依赖方向与零外部依赖边界检查（硬约束）
pnpm test             # vitest 单测
pnpm verify:core      # 仅校验 @jira-bridge/core
pnpm verify:all       # 依次执行 build、typecheck、check:boundary、test
```

- 提交前至少跑通 `pnpm verify:all`。
- `packages/*/dist/` 与 `*.tgz` 是构建产物：**不要手改、不要提交**。
- 修改 `docs/core-contract.md` 或 `docs/shared/07-config-and-constraints.md` 后，执行 `node scripts/prepack-core.mjs` 同步至 `packages/core/`（发包前自动触发）。

## 3. 代码地图

| 路径 | 职责 |
|---|---|
| `packages/core/src/index.ts` | core 入口：`createJiraCore()` 装配与公共类型/工具导出 |
| `packages/core/src/dto/types.ts` | 对外 DTO（`Issue`、`TimeTracking`、`Worklog`、`Comment`、`ActivityPage` 等）与接口契约 |
| `packages/core/src/profile/dcV821Profile.ts` | Jira DC v8.21 REST API v2 协议适配（请求、分页、直写） |
| `packages/core/src/profile/normalizers.ts` | 字段归一化、`timeTracking` / `worklog` 解析与时间格式转换 |
| `packages/core/src/services/jiraServices.ts` | 业务服务层：入参校验、必填字段校验、字段目录缓存与连接解析 |
| `packages/core/src/tools/schemas.ts` | 20 个工具的规范 JSON Schema（`TOOL_INPUT_SCHEMAS`） |
| `packages/core/src/tools/registry.ts` | `ToolRegistry` 注册表（`read` / `write` / `metadata`）、策略过滤与脱敏包装 |
| `packages/core/src/security/` | 敏感信息脱敏、`environment` 结构化 Mock 与 `boundBaseUrl` 校验 |
| `packages/core/src/ports/` | 可选 Port（`CredentialsProvider` / `ConfigStore` / `Logger`）默认实现与降级 |
| `packages/core/src/query/` | `JiraQueryScope` 归一化与 JQL 组装 |
| `packages/core/src/errors/` | 统一错误类型 `JiraBridgeError` 与 HTTP 错误映射 |
| `packages/mcp-server/src/` | Streamable HTTP 传输层、会话管理、两层鉴权与 MCP 协议处理 |
| `scripts/` | `check-boundary.mjs`（边界检查）、`prepack-core.mjs`（随包规范同步） |
| `openspec/` | 本仓能力规格与变更记录 |
| `docs/` | `core-contract.md`、`shared/`（跨仓基线与 `C-xx`）、`core-design.md`、`mcp-design.md`、`environment.md` |

## 4. 代码与契约约定

- TypeScript ESM；**相对导入必须带 `.js` 后缀**（NodeNext）。仅类型导入使用 `import type`。
- `strict` 开启；禁止无理由 `any`、`@ts-ignore`；外部未知 JSON 响应先经 `asRecord` / 类型守卫收窄再访问。
- 注释用中文，只写「为什么 / 协议约束 / 兼容依据」，不复述代码字面逻辑。
- **纯函数抽出来单独导出**（归一化、时间格式转换、JQL 组装、脱敏、参数校验），协议层与服务层只做编排，单测直接打纯函数。
- 错误统一抛 `JiraBridgeError`（带规范错误码），禁止把原始 PAT、请求头或堆栈泄漏进错误文案。
- 新增或修改工具时，`dto/types.ts`、`services/jiraServices.ts`、`tools/schemas.ts`、`tools/registry.ts` 与 `docs/core-contract.md` 必须逐字段一致。
- 写工具禁止不必要的隐式前置查询（例如 `jira_add_worklog` 单次直写 `POST`）；仅在协议明确需要校验元数据（如 `jira_transition_issue` 必填字段）时才按需查询。

## 5. 测试约定

- 测试放在 `packages/core/test/*.test.ts` 与 `packages/mcp-server/test/*.test.ts`。
- 新增或改动行为**必须配测试**；优先测纯函数，其次通过注入假 `fetch` 测试协议与服务层（不打真实 Jira）。
- 修 bug 时先写能复现问题的用例，再改实现。
- 工具数量、Schema 或脱敏规则变更时，同步更新 `tools-registry.test.ts`、`ports-and-context.test.ts`、`tool-exposure.test.ts`、`streamable-http.test.ts` 及对应契约文档。

## 6. 文档撰写风格

### 6.1 权威优先级与单一事实源
- 冲突裁决顺序：`docs/core-contract.md` > `docs/shared/07-config-and-constraints.md`（`C-xx`）> `openspec/` 能力规格 > 各仓 `docs/` 实现设计。
- `C-xx` 硬约束编号保持稳定；已随版本发布的文档路径不做静默重命名或移动。
- 同一内容只在一处写，其它地方给链接；跨仓版本以壳 `package.json` 精确依赖的 `@jira-bridge/core` 版本为锚点，不硬编码本机绝对路径或其它仓路径。

### 6.2 语言与结构
- 中文、书面语、结论先行；**不写 emoji、感叹号、营销形容词**（如"强大 / 优雅 / 无缝"）。
- 一段只讲一件事，单行不过长；能用表格或短句列表就不用长段落。
- 术语固定：连接（connection）、凭据（credential）、工作日志（worklog）、时间跟踪（time tracking）、脱敏（redaction）。字段名、工具名、错误码用反引号标出。

### 6.3 `CHANGELOG.md`
- 面向**使用者 / 下游集成方**写「变化了什么、影响什么」，不写实现内幕、不做技术论证、不带任务编号。
- 每条 1–2 行，分类只用 `新增 / 变更 / 修复 / 移除`；不带「用户报障」「实测」「勘误」等来源标记。

### 6.4 `docs/*`
- 只写**当前**事实与契约：现在时、陈述句；代码与 `openspec/` 是唯一依据，文档随实现更新。
- **禁止**：讨论过程、返工记录、临时方案、未采纳候选或废弃方案对比（`~~旧方案~~ → 新方案`）；需要长期保留的协议原因写进代码注释。

### 6.5 对比示例

| 场景 | 不要写 | 应当写 |
|---|---|---|
| CHANGELOG | 在 `dcV821Profile.ts` 中将 `fieldsParam` 从 `*navigable,attachment` 改为显式追加 `timetracking`…… | `Issue` 详情归一化新增可选 `timeTracking` 字段，并在默认详情查询中稳定返回时间跟踪信息。 |
| 契约文档 | ~~最初打算在 addWorklog 前先查一次 Issue~~ → 后来改成直写 | `jira_add_worklog` 单次直写 `POST /issue/{key}/worklog`，无需前置查询。 |

### 6.6 改动纪律
- 改行为或契约就同步更新对应文档；改文档不顺带重排无关段落，减少 diff 噪声。
- 提交前自检：新增内容是否描述「当前是什么」而非「当初为什么」？是否与契约、类型逐字段一致？

## 7. 提交与自检

提交信息用 Conventional Commits + 中文标题（`feat:` / `fix:` / `docs:` / `chore:` / `ci:`），一个提交只做一件事；发布流程见 [CONTRIBUTING.md](CONTRIBUTING.md)。

提交前检查：

- [ ] `pnpm verify:all`（`build`、`typecheck`、`check:boundary`、`test`）全绿
- [ ] 行为或契约变更配了测试，并同步更新了 `docs/core-contract.md` 与 `prepack` 产物
- [ ] 没有提交 `dist/`、`*.tgz` 或本机绝对路径
- [ ] 文档符合 §6，没有把过程讨论与实现内幕写进 `CHANGELOG.md` 或 `docs/*`
