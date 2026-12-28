# Spec Delta

## MODIFIED Requirements

### Requirement: 工具列表与调用映射
系统 SHALL 从 core 工具注册与注册策略派生 `tools/list` 与 `tools/call`，输出 17 个核心定义经 `ToolSelectionPolicy` 过滤后的工具集（默认全量 17 个），`inputSchema` 与 `core-contract.md` 规范 JSON Schema 一致。

#### Scenario: 列出工具
- **WHEN** MCP 客户端请求工具列表且注册策略为默认全量
- **THEN** 返回 17 个工具清单且每项 `inputSchema` 与 `core-contract.md` 一致

#### Scenario: 调用工具
- **WHEN** MCP 客户端调用已列出工具
- **THEN** 请求进入统一执行路径，同时注入 `CoreContext.connectionName = session.connectionName` 与带 `boundBaseUrl = session.baseUrl` 的 `CoreContext.credential`，并按契约序列化结果
