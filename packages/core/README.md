# @jira-bridge/core

[![license](https://img.shields.io/badge/license-MIT-blue.svg)](../../LICENSE)

Agent 无关的 Jira Data Center（REST API v2）核心能力库。零运行期外部依赖，提供连接与凭据隔离、DTO 归一化、17 个带规范 JSON Schema 的 AI 工具定义以及可选的 Port 注入机制。

## 安装

```sh
pnpm add @jira-bridge/core
# 或
npm install @jira-bridge/core
```

前置要求：Node.js ≥ 22.0.0。

## 快速使用

### 1. 直连旁路（无需实现 Ports）

```ts
import { createJiraCore } from '@jira-bridge/core';

const core = createJiraCore();
const issue = await core.getIssue('DEMO-1', undefined, {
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
});
```

### 2. 注入宿主 Ports 并导出 17 个工具

```ts
import { createJiraCore } from '@jira-bridge/core';

const core = createJiraCore({
  ports: {
    config: myConfigStore,
    credentials: myCredentialsProvider,
    logger: myLogger,
  },
});

for (const tool of core.tools.list()) {
  // tool.name / tool.description / tool.inputSchema / tool.execute(args, ctx)
}
```

## 随包契约文件

本包发布时附带两份同版本规范文件，可通过包导出路径直接核对：

- `@jira-bridge/core/core-contract.md`：对外契约（DTO、Ports、CoreContext、17 工具 Schema、错误码与上限）
- 0.1.1 新增无状态服务 `listVersions`、`getVersionCounts`、`getActivity`（返回 `Page<ProjectVersion>`、`VersionIssueCounts`、`ActivityPage`），对应工具 `jira_list_versions`、`jira_get_version_counts`、`jira_get_activity`。
- 0.1.2 新增 `mockEnvironmentText`，对 AI 工具出口 `environment` 字段执行结构化 Mock 脱敏并导出。
- `@jira-bridge/core/07-config-and-constraints.md`：跨仓配置归属与 `C-01`~`C-15` 硬约束

## License

[MIT](../../LICENSE)
