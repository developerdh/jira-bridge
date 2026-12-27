# mcp-tool-exposure Specification

## Purpose

Exposes core Jira tools over MCP with strict argument validation, direct query-scope passing, per-request PAT execution context, and a deterministic result serialization rule.

## Requirements

### Requirement: 工具列表与调用映射
系统 SHALL 从 core 工具注册与注册策略派生 `tools/list` 与 `tools/call`，输出 14 个核心定义经 `ToolSelectionPolicy` 过滤后的工具集（默认全量 14 个），`inputSchema` 与 `core-contract.md` 规范 JSON Schema 一致。

#### Scenario: 列出工具
- **WHEN** MCP 客户端请求工具列表且注册策略为默认全量
- **THEN** 返回 14 个工具清单且每项 `inputSchema` 与 `core-contract.md` 一致

#### Scenario: 调用工具
- **WHEN** MCP 客户端调用已列出工具
- **THEN** 请求进入统一执行路径，同时注入 `CoreContext.connectionName = session.connectionName` 与带 `boundBaseUrl = session.baseUrl` 的 `CoreContext.credential`，并按契约序列化结果

### Requirement: 参数校验与 scope 直传
系统 SHALL 使用契约中的规范 JSON Schema 校验工具参数；查询范围由调用方直接传入项目 KEY 或 JQL，MCP 入口 MUST NOT 预置工作区或分组绑定存储。

#### Scenario: 参数类型不合法
- **WHEN** 传入不符合 `inputSchema` 的参数
- **THEN** 返回 `isError: true` 的 text content block（含 `validation`），且不发起 Jira 查询请求

#### Scenario: 传入查询范围
- **WHEN** 调用方在工具参数中提供项目 KEY 或 JQL
- **THEN** 系统按共享查询范围规则执行查询

### Requirement: 查询安全共用与结果序列化
系统 SHALL 与 dsh 壳共用同一查询范围校验与转义规则；MUST NOT 各自拼接 JQL 或放宽字段与结果上限；core `ToolResult` 失败映射为 `isError: true` 的 text content block（含 `code`/`message`/`detail?`），`void` 结果映射为空文本 content block。

#### Scenario: 特殊字符项目 KEY
- **WHEN** MCP 参数中的项目 KEY 包含引号或反斜杠
- **THEN** 系统返回 `validation` 且不发送 Jira 查询请求

#### Scenario: 无返回值工具
- **WHEN** 调用返回 `void` 的流转或指派工具并成功
- **THEN** 返回空文本 content block，不产生 JSON-RPC error

#### Scenario: 绑定地址不一致的会话凭据
- **WHEN** 会话凭据的 `boundBaseUrl` 与工具参数选定连接 `baseUrl` 不同
- **THEN** core 返回 `validation`，MCP 映射为 `isError: true` 且 `code` 为 `validation` 的 text content block
