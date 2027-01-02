# jira-bridge

[![license](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

面向 Jira Data Center（当前接入基于 v8.21 REST API v2）的 Agent 无关能力层，包含核心库 `@jira-bridge/core` 与选装 Streamable HTTP 服务 `@jira-bridge/mcp-server`。统一提供 20 个结构化 Jira 工具、输出脱敏与稳定对外契约，内置 PAT 鉴权、多连接与 `boundBaseUrl` 凭据隔离，供 [`dsh-jira-panel`](https://github.com/developerdh/dsh-jira-panel) 等插件壳或任意 MCP 客户端共用。

> Agent-independent Jira Data Center (v8.21 REST API v2) capability layer: `@jira-bridge/core` (20 typed tools, issue attachments, time tracking & worklogs, output redaction, PAT auth & credential isolation) and optional `@jira-bridge/mcp-server` (Streamable HTTP MCP endpoint).

## 包含的包

| 包名 | 说明 | 文档 |
|---|---|---|
| `@jira-bridge/core` | 零运行期外部依赖核心库：Jira v8.21 REST API v2 客户端、DTO 归一化、20 个工具与规范 Schema、输出脱敏、可选 Port 注入 | [packages/core/README.md](./packages/core/README.md) |
| `@jira-bridge/mcp-server` | 选装 Streamable HTTP MCP 服务端（支持 MCP 2025-06-18），提供会话管理、两层鉴权（`Authorization` + `X-Jira-PAT`）与 CORS 白名单 | [packages/mcp-server/README.md](./packages/mcp-server/README.md) |

## 核心能力（20 个工具）

| 类别 | 工具清单 | 能力摘要 |
|---|---|---|
| **只读查询（`read`，9 个）** | `jira_search_issues`、`jira_get_issue`、`jira_get_comments`、`jira_get_worklogs`、`jira_get_transitions`、`jira_search_users`、`jira_get_myself`、`jira_get_version_counts`、`jira_get_activity` | JQL 搜索、Issue 详情（含 `timeTracking`）、评论与工作日志、流转选项、用户、版本计数与活动流 |
| **受控写入（`write`，5 个）** | `jira_add_comment`、`jira_issue_attachment`、`jira_add_worklog`、`jira_transition_issue`、`jira_assign_issue` | 新增评论、附件上传 / 列表 / 删除、单次直写工作日志、带必填字段校验的状态流转、指派经办人 |
| **元数据（`metadata`，6 个）** | `jira_list_projects`、`jira_list_statuses`、`jira_list_fields`、`jira_list_issuetypes`、`jira_get_createmeta`、`jira_list_versions` | 项目、状态、字段目录、问题类型、创建元数据与发布版本列表 |

工具返回在送入模型上下文前自动执行敏感信息脱敏（并对 `environment` 字段做结构化 Mock）。完整入参 Schema、DTO、错误码与数值上限见 **[docs/core-contract.md](./docs/core-contract.md)**。

## 快速上手

前置要求：Node.js ≥ 22.0.0、pnpm ≥ 10.0.0、Jira Data Center（已针对 v8.21.0 REST API v2 验证）及 PAT。

### 使用 `@jira-bridge/core`

```ts
import { createJiraCore } from '@jira-bridge/core';

const core = createJiraCore();
const page = await core.searchIssues(
  { scope: { projectKey: 'DEMO' }, maxResults: 30 },
  {
    connection: {
      name: 'default',
      baseUrl: 'https://jira.example.com',
      timeoutMs: 30000,
    },
    credential: {
      type: 'pat',
      token: process.env.JIRA_PAT!,
      boundBaseUrl: 'https://jira.example.com',
    },
  },
);
```

更多 Port 注入（`CredentialsProvider` / `ConfigStore` / `Logger`）与工具注册用法见 [packages/core/README.md](./packages/core/README.md)。

### 启动 `@jira-bridge/mcp-server`

```ts
import { createStreamableHttpServer } from '@jira-bridge/mcp-server';

const server = createStreamableHttpServer({
  host: '127.0.0.1',
  port: 3000,
  connections: [
    {
      name: 'default',
      baseUrl: 'https://jira.example.com',
      pat: process.env.JIRA_PAT,
    },
  ],
});

await server.start();
```

非回环服务器模式（`host: '0.0.0.0'`）强制要求传输层 `Authorization: Bearer <token>` 与每请求业务层 `X-Jira-PAT`，详细配置与请求头规范见 [packages/mcp-server/README.md](./packages/mcp-server/README.md) 与 [docs/mcp-design.md](./docs/mcp-design.md)。

## 本地开发

```sh
pnpm install
pnpm verify:all   # 执行全仓 typecheck、build、check:boundary、test
```

单独校验核心包：

```sh
pnpm verify:core
```

## 文档

| 文档 | 内容 |
|---|---|
| [docs/core-contract.md](./docs/core-contract.md) | `@jira-bridge/core` 对外契约（DTO、Ports、20 工具规范 Schema、脱敏规则与错误码），随包同版本发布 |
| [docs/shared/README.md](./docs/shared/README.md) | 跨仓权威设计基线与架构总览 |
| [docs/shared/07-config-and-constraints.md](./docs/shared/07-config-and-constraints.md) | 跨仓配置归属与 `C-01`~`C-15` 硬约束 |
| [docs/core-design.md](./docs/core-design.md) | `@jira-bridge/core` 内部实现设计 |
| [docs/mcp-design.md](./docs/mcp-design.md) | `@jira-bridge/mcp-server` 传输层、会话与两层鉴权设计 |
| [docs/environment.md](./docs/environment.md) | 环境前置、跨仓联调与验证入口 |
| [CHANGELOG.md](./CHANGELOG.md) | 版本更新日志 |
| [CONTRIBUTING.md](./CONTRIBUTING.md) | 贡献指南、边界约束与发版顺序 |
| [SECURITY.md](./SECURITY.md) | 安全策略与漏洞私密报告方式 |

## 参与贡献

欢迎在 GitHub 仓库提交 Issue 与 PR，贡献规范见 [CONTRIBUTING.md](./CONTRIBUTING.md)。安全漏洞请按 [SECURITY.md](./SECURITY.md) 私密报告，不要创建公开 Issue。

## 商标声明

- **Jira®** 是 Atlassian Pty Ltd 的注册商标。
- 本项目为独立的第三方开源项目，与 Atlassian 无任何隶属、赞助或背书关系；文中提及 Jira 仅用于说明兼容性与集成目标。

## License

[MIT](./LICENSE)
