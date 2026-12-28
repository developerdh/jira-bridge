# Spec Delta

## ADDED Requirements

### Requirement: AI 工具出口对 `environment` 字段执行结构化 Mock 脱敏
系统 SHALL 在 `@jira-bridge/core` 面向 AI 工具输出的脱敏管线中，对 `environment` 字段（包括 `Issue.environment` 与自描述 `Issue.fields` 中 `id === 'environment'` 的值）应用专用结构化 Mock 脱敏：既有高置信度密钥规则（PEM 私钥、`Authorization` 头、JWT、常见平台密钥前缀）MUST 全屏蔽为 `[REDACTED:...]` 且不保留首尾字符；URL/域名/IPv4/IPv6/端口/邮箱/账密对/非白名单英文或混合串及 `>= 6` 位纯数字串 MUST 执行固定 `***` 打码（长度 `>= 5` 仅保留首尾各 1 位字母或数字，长度 `< 5` 全屏蔽为 `***`）；无害环境词白名单与短版本号（如 `v2.3.1`、`128`）MUST 原样保留。该处理仅作用于 AI 工具输出，不修改 Jira 原始数据。

#### Scenario: 混合环境文本保留安全词并打码地址与账密
- **WHEN** `jira_get_issue` 返回的 `environment` 同时包含中文描述、安全环境词（如 `Windows`、`Chrome`、`128`）、带端口与路径的 HTTPS 地址、中文逗号分隔的内网 IPv4 及斜杠账密对与短数字密码
- **THEN** 工具返回值保留安全环境词与协议头，URL 在中文逗号处正确截断且不包含原始域名、端口、路径、IP 或账密原文

#### Scenario: 高置信度密钥不留首尾直接全屏蔽
- **WHEN** `environment` 中包含 JWT、AWS Key、GitHub Token 或 PEM 私钥
- **THEN** 对应片段被替换为 `[REDACTED:JWT]`、`[REDACTED:AWS_KEY]`、`[REDACTED:GITHUB_TOKEN]` 或 `[REDACTED:PRIVATE_KEY]`，且不保留首尾字符

#### Scenario: URL 密码含 `@` 时正确定位 host
- **WHEN** `environment` 包含带内嵌凭据且密码本身含有 `@` 字符的 JDBC 连接串
- **THEN** 系统按 `authority.lastIndexOf('@')` 区分凭据与主机，输出中不包含原始用户名、密码、主机地址、端口或库名

#### Scenario: 短串与特殊符号边界全屏蔽
- **WHEN** `environment` 包含 `密码: A!9b` 或长度 `< 5` 的非白名单 token
- **THEN** 输出为 `***`（不输出 `A***b`，防止短密码泄露比例过高）

#### Scenario: 全角字符与空格拆分 IP 绕过防护
- **WHEN** `environment` 包含全角 ASCII 形式的 URL/IP/账密或空格拆分的 IPv4 地址（如 `10 . 12 . 34 . 56`）
- **THEN** 归一化与匹配规则将其正常识别并打码，输出中不包含原始地址与凭据
