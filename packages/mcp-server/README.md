# @jira-bridge/mcp-server

[![license](https://img.shields.io/badge/license-MIT-blue.svg)](../../LICENSE)

基于 [`@jira-bridge/core`](../core/README.md) 的选装 Streamable HTTP MCP 服务端（支持 MCP 2025-06-18），暴露 17 个 Jira Data Center 工具，支持 `all` / `allowlist` 工具策略、强制 `Mcp-Session-Id` 会话管理与两层鉴权。

## 安装

```sh
pnpm add @jira-bridge/mcp-server
# 或
npm install @jira-bridge/mcp-server
```

前置要求：Node.js ≥ 22.0.0。

## 快速启动

### 本地回环模式（`127.0.0.1`）

回环模式下可使用服务端配置中的连接 PAT，传输层 `Authorization` 可选（若配置了 `auth.tokens` 且客户端携带，则必须命中）：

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

### 非回环服务器模式（`0.0.0.0`）

请部署在 TLS 反向代理之后。服务器模式强制开启两层鉴权，禁用共享连接 PAT：

1. **传输层**：每个请求必须携带 `Authorization: Bearer <MCP-TOKEN>`，命中 `auth.tokens`。
2. **业务层**：`initialize` 与 `tools/call` 必须携带 `X-Jira-PAT`（仅本次请求在内存中使用，不存入会话、不落盘）；服务端 `connections` 仅作命名连接地址白名单。

```ts
const server = createStreamableHttpServer({
  host: '0.0.0.0',
  port: 3000,
  auth: {
    type: 'bearer',
    tokens: [{ token: process.env.MCP_BEARER_TOKEN!, label: 'client-a' }],
    allowedOrigins: ['https://app.example.com'],
  },
  connections: [
    { name: 'default', baseUrl: 'https://jira.example.com' },
  ],
  session: {
    ttlMs: 1800000,
    maxSessions: 100,
  },
});

await server.start();
```

完整协议头、CORS、会话限制与错误码定义见仓库根目录 [docs/mcp-design.md](../../docs/mcp-design.md)。

## License

[MIT](../../LICENSE)
