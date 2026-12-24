# 环境前置与联调

本文件描述本仓的开发、验证与跨仓联调方式，非规划基线；权威决策见 `docs/shared/02-decisions.md`。

## 环境前置

- Node.js 与包管理器：以各包 `package.json` 的 `engines` 与 `packageManager` 为准，建议使用受管 Node LTS 与 pnpm。
- Jira 验证环境：Jira Data Center v8.21.0 实例及具备相应项目权限的 PAT（Bearer 认证）。无实例时仅能运行契约测试与模拟 fixture，不承担端到端验证。
- 无 Cloud 验证要求：Cloud v3 首期仅保留接口与配置位。

## 包关系与本地联调

- 本仓含两个独立包：`@jira-bridge/core` 与选装 `@jira-bridge/mcp-server`；core 不依赖 MCP，两包均不依赖任何 agent 壳。
- 发布顺序：先 core，再 mcp-server；下游壳按 `@jira-bridge/core` 的具体版本依赖。
- 本地联调：下游 `dsh-jira-panel` 通过包管理器 link 指向本仓 core 的构建产物；core 变更后重新构建，下游再刷新依赖与类型。
- 跨仓设计引用以 `D-xx` 为锚点，core 包发布时附带 `docs/shared/02-decisions.md`；跨仓锚点 CI 校验只输出警告，不使构建失败。

## 验证入口

| 层次 | 验证内容 |
|---|---|
| 依赖边界 | core 的依赖方向检查：源码不得出现壳概念或壳依赖（C-01、C-02） |
| core 契约 | dc-v8.21 profile 契约、五项差异切面、错误归一化、JQL 安全与互斥 |
| 降级路径 | 空能力集、部分注入、凭据缺失、日志缺失 |
| 服务与工具 | 只读查询闭环、评论/流转/指派、createmeta、全量注册与 allowlist 切换 |
| MCP | Streamable HTTP 端点、会话标识、协议版本头、Origin 与鉴权、多客户端隔离 |
| 端到端 | 连接真实 DC v8.21.0 实例执行查询与写操作 |

## 开放指导

具体构建脚本、测试命令与依赖版本以各包配置为准；新增能力先核对 `openspec/` 中当前生效的能力契约（未归档变更在 `openspec/changes/`，已归档能力在 `openspec/specs/`）。
