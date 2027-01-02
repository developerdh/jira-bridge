# 环境前置与联调

本文件描述本仓的开发、验证与跨仓联调方式，非规划基线；对外契约见 `docs/core-contract.md`，硬约束见 `docs/shared/07-config-and-constraints.md`，能力规格见 `openspec/`。

## 环境前置

- Node.js 与包管理器：Node >= 22、pnpm >= 10；具体以各包 `package.json` 的 `engines` 与 `packageManager` 为准。
- Jira 验证环境：Jira Data Center v8.21.0 实例及具备相应项目权限的 PAT（Bearer 认证）。无实例时仅能运行契约测试与模拟 fixture，不承担端到端验证。
- 无 Cloud 验证要求：Cloud v3 首期仅保留接口与配置位。

## 包关系与本地联调

- 本仓含两个独立包：`@jira-bridge/core`（当前版本 `0.1.3`）与选装 `@jira-bridge/mcp-server`（当前版本 `0.1.2`）；core 不依赖 MCP，两包均不依赖任何 agent 壳。
- 发布顺序：先 `@jira-bridge/core`，再 `@jira-bridge/mcp-server`；下游壳按 `@jira-bridge/core` 的精确版本依赖。
- 本地联调：下游 `dsh-jira-panel` 通过包管理器 link 指向本仓 core 的构建产物；core 变更后重新构建，下游再刷新依赖与类型。
- 随包文件：prepack 将 `docs/core-contract.md` 与 `docs/shared/07-config-and-constraints.md` 两份规范文件复制到 `packages/core` 包根目录并随包同版本发布（C-15）。
- 跨仓版本以壳 `package.json` 精确依赖的 `@jira-bridge/core` 版本为准；壳对依赖版本与随包两份规范文件的 CI 校验均只输出警告（exit 0），不使构建失败；依赖方向检查为硬约束（C-01、C-15）。

## 验证入口

| 层次 | 验证内容 |
|---|---|
| 依赖边界 | core 的依赖方向检查：源码不得出现壳概念或壳依赖（C-01、C-02） |
| core 契约 | dc-v8.21 profile 契约、五项差异切面、错误归一化、JQL 安全与互斥、状态与字段归一化、DTO 与数值上限 |
| 降级路径 | 空能力集、部分注入、凭据缺失、日志缺失、直连旁路、未实装 profile、`boundBaseUrl` 不一致拒绝 |
| 服务与工具 | 17 工具全集与规范 JSON Schema、只读查询闭环、版本列表与并发计数、活动流展平与分页水位、带必填字段流转（内部读元数据 + 本地校验失败不发 POST + `hasDefaultValue` 豁免 + `screenFields`）、指派参数互斥、createmeta、全量注册与 allowlist 切换、`ToolResult` 错误模型 |
| MCP | Streamable HTTP 端点、强制会话标识、协议版本头、两层鉴权（每请求 `X-Jira-PAT`、缺 PAT 400）、回环 `Authorization` 规则、会话 `session.ttlMs`/`maxSessions` 配置与满员 503、多客户端隔离、结果序列化 |
| 端到端 | 连接真实 DC v8.21.0 实例执行查询与写操作 |

## 开放指导

具体构建脚本、测试命令与依赖版本以各包配置为准；新增能力先核对 `openspec/` 中当前生效的能力契约（未归档变更在 `openspec/changes/`，已归档能力在 `openspec/specs/`）。
