# 安全策略

## 报告漏洞

请**不要**通过公开 Issue 报告安全漏洞。请在 GitHub 仓库页面通过 **Security → Advisories → Report a vulnerability** 提交私密漏洞报告，或通过仓库 Owner 的 GitHub 主页联系方式私信报告。

请在报告中包含：受影响包与版本（`@jira-bridge/core` 或 `@jira-bridge/mcp-server`）、复现步骤、影响面（如 PAT 泄露、跨实例凭据误发、JQL 注入、鉴权绕过等），以及可行的修复建议。收到后将在 7 天内确认，并在修复发布后按你的意愿公开致谢。

## 支持范围

只对最新发布的次版本提供安全修复；预发布版本（`-rc.N`）仅跟进最新 rc。

## 安全设计要点

- **凭据不落盘、不入日志与错误详情**：`JiraCredential.token` 仅在内存中使用；错误对象、日志与返回结果均经过敏感信息脱敏（`sanitizeSecret` / `redactSensitiveText`），不回显 PAT。
- **跨实例凭据地址隔离**：当凭据携带 `boundBaseUrl` 时，`@jira-bridge/core` 在发送任何 Jira HTTP 请求前校验其与目标连接 `baseUrl`（规范化去尾斜杠后）精确一致，不一致直接返回 `validation` 且不发请求。
- **JQL 注入防护与受控写入**：`projectKey` 与 `jql` 互斥且不拼接原始字符串；所有查询范围统一经 `normalizeScope` / `escapeJqlLiteral` 校验；状态流转在本地校验必填字段，失败不发写请求。
- **MCP 服务器模式两层鉴权**：非回环监听（如 `0.0.0.0`）时，强制要求传输层 `Authorization: Bearer`（`crypto.timingSafeEqual` 常量时间比对）与业务层每请求 `X-Jira-PAT`（不存会话、禁用共享连接 PAT），并校验 `Origin` 白名单与请求体/会话上限。
- **最小权限原则**：工具权限严格受限于调用方 PAT 在 Jira 中的实际权限，建议为不同用途签发最小必要权限的 PAT，并将非回环 MCP 服务部署在 TLS 反向代理之后。

如你在部署或集成中发现上述边界可被绕过，请按上述流程私密报告。
