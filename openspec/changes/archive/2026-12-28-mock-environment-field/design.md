# Design: `environment` 字段结构化 Mock 脱敏

## Context

- 现有 `@jira-bridge/core/src/security/redactor.ts` 仅面向高置信度凭据模式做黑名单替换，对 Jira `environment` 字段里常见的裸地址、内网 IP/端口与无关键词账密容易漏检。
- 已于独立原型验证 20 组破坏性/边界用例与 ReDoS 压测，并定位修复了 3 个实现隐患：
  1. 嵌套可选域名正则在超长输入下触发 2.5s ReDoS → 限定标签长度与层数（`{1,8}`）后压测降至 **0.75ms**；
  2. 全角逗号归一为 `,` 后 URL 正则吞掉后续中文与 IP → URL 终止符明确包含 `,`、`;`、`，`、`；` 与 `[\u4e00-\u9fff]`；
  3. URL 密码内含 `@` 时匹配首个 `@` 偏移 → 使用 `authority.lastIndexOf('@')` 拆分凭据与主机。

## Goals / Non-Goals

### Goals
- 在 `core` 的 AI 工具出口统一拦截 `environment` 字段，同时覆盖 `dsh-jira-panel` 工具与 MCP 入口。
- 固定使用 `***` 占位符，避免泄露密码/Token 精确长度。
- 全部正则保持线性无回溯（ReDoS-safe），可同步运行无卡顿。

### Non-Goals
- 不修改 Jira 原始数据或影响外壳 UI 侧的原始展示。
- 不追求通过正则 100% 解决无上下文歧义的 3 类极端对抗写法（详见 Known Limitations）。

## Decisions

### 1. 分层占位符管线（`mockEnvironmentText`）
1. **高置信度密钥优先**：复用 `redactor.ts` 既有私钥/`Authorization`/JWT/平台密钥规则，结果直接入占位符表，**不留首尾**。
2. **全角 ASCII 归一化**：将 `\uFF01-\uFF5E` 映射为半角，`\u3000` 映射为空格，阻止全角绕过。
3. **结构化地址与标识**：按 `jdbc:` URL → 标准协议 URL（`lastIndexOf('@')`、终止于空白/引号/标点/CJK）→ 邮箱 → IPv6（含压缩与 `[addr]:port`）→ IPv4（含 `:port`/CIDR 与空格拆分）→ 裸 `host:port` → 无回溯裸域名顺序识别并入占位符表。
4. **标签与账密对**：识别高置信度中英文键标签（支持 `:：=` 与空格分隔，含 `端口`/`port`）以及非白名单斜杠对（保留 `iOS/Android`、`H5/Web` 等安全对）。
5. **兜底 token 打码**：使用 `\u0000P\d+\u0000|[A-Za-z0-9...]{2,}` 单次扫描显式跳过占位符，避免二次误打码；安全环境词白名单与短版本号（`128`、`v2.3.1`、`2026`）原样保留，其余 token 及 `>= 6` 位纯数字串走 `maskKeepEnds`（长度 `< 5` 返回 `***`，否则取首尾字母/数字返回 `首***尾`）。

### 2. 在 `redactToolValue` 中的挂载位置
- 遍历对象键时，若键名为 `'environment'` 且值为字符串，调用 `mockEnvironmentText`；
- 对自描述字段数组/映射（如 `Issue.fields.environment` 或 `{ id: 'environment', value: '...' }`），同样对其字符串 `value` 应用 `mockEnvironmentText`。

## Known Limitations
1. 无前缀且恰好等于白名单英文词的裸密码（如裸写 `test`）无法与环境词区分；
2. 无前缀的 4 位纯数字短口令（如 `9527`）无法与年份/短版本号区分（`>= 6` 位纯数字已稳定拦截）；
3. 刻意拆成单字母空格的绕过写法（如 `a d m i n / p a s s`）。
