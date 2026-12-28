# Change Proposal: 对 AI 出口的 `environment` 字段执行结构化 Mock 脱敏

## Why

企业 Jira 的标准系统字段 `environment` 通常自由填写，常出现未按规范格式书写的内网地址、域名、IP/端口及裸账密（如 `10.12.34.56:8080 admin/P@ssw0rd!`），常规基于关键词（`password=`、`token=`）的高置信度脱敏规则难以完全覆盖。

本变更在 `@jira-bridge/core` 的 AI 工具输出脱敏管线中，对 `environment` 字段引入专用的结构化 Mock 规则：默认屏蔽 URL 主机/端口/路径、IPv4/IPv6 与端口、裸域名、邮箱、账密对、非白名单英文/特殊字符混合串及 ≥ 6 位纯数字串；对长度 ≥ 5 的一般值仅保留首尾各 1 位字母/数字并以固定 `***` 填充，短串（`< 5`）全屏蔽为 `***`，从而在保留基本环境可读性的同时显著降低敏感信息进入 AI 上下文的风险。

## What Changes

- **仅作用于 AI 工具输出出口**：在 `@jira-bridge/core` 的 `redactToolValue` / 脱敏管线中，识别 `environment` 字段并应用专用 `mockEnvironmentText` 函数；不修改 Jira 原始数据，也不影响外壳 UI 直接展示的原始文本。
- **分层 Mock 规则（按优先级执行）**：
  1. 先执行既有高置信度密钥规则（PEM 私钥、`Authorization` 头、JWT、云厂商/GitHub/GitLab/`sk-`/Slack 密钥），**全屏蔽为 `[REDACTED:...]` 且不留首尾**；
  2. 全角 ASCII 归一化后依次识别 `jdbc:` 与常见协议 URL（以空白、引号、标点及中文字符为终止符，使用 `lastIndexOf('@')` 解析 authority 避免密码含 `@` 时偏移）、邮箱、IPv6（含压缩与 `[addr]:port`）、IPv4（含 `:port` / CIDR 与空格拆分 `10 . 12 . 34 . 56`）、裸 `host:port`、无回溯限定层数域名；
  3. 识别高置信度中英文键标签（含冒号/等号/空格分隔，如 `密码 1234`、`端口 8080`）与斜杠账密对（放行 `iOS/Android`、`H5/Web` 等安全环境词对）；
  4. 对剩余非白名单英文/混合/特殊字符 token 及 `>= 6` 位纯数字串执行 `首***尾`（`< 5` 位全屏蔽为 `***`），安全环境词白名单（`dev`/`sit`/`uat`/`prod`/`windows`/`chrome`/`ios`/`android` 等）与短版本号（如 `128`、`v2.3.1`、`2026`）原样保留。
- **明确记录 3 类已知固有边界**：无前缀且恰好等于白名单英文词的裸密码（如裸写 `test`）、无前缀 4 位纯数字短口令（如 `9527`）、刻意拆成单字母空格的绕过写法（如 `a d m i n / p a s s`）。
- **契约与导出**：从 `@jira-bridge/core` 导出 `mockEnvironmentText`（供外壳客户端对齐语义与单测），同步更新随包发布的 `docs/core-contract.md` 中关于敏感信息脱敏与已知边界的说明。

## Capabilities

### Modified Capabilities
- `core-tool-registry`：补充 AI 工具返回值中 `environment` 字段结构化 Mock 脱敏要求与已知边界场景。

## Impact

- **`jira-bridge`**：
  - `packages/core/src/security/redactor.ts`：新增 `mockEnvironmentText` 并在 `redactToolValue` 中对 `environment` 字段调用。
  - `packages/core/src/index.ts`：导出 `mockEnvironmentText`。
  - `packages/core/test/`：新增覆盖 URL/CJK 边界、含 `@` 密码、IPv4/IPv6、全角绕过、短串全屏蔽、白名单放行、高置信度密钥全屏蔽与 ReDoS 压测的单元测试。
  - `docs/core-contract.md`：同步记录 `environment` 字段 Mock 规则及 3 类已知边界。
- **`dsh-jira-panel`**：由配套变更 `mock-environment-field` 跟进升级 `@jira-bridge/core` 依赖版本并同步客户端引用块规则。
