# Spec Delta

## Purpose

Defines the MCP server transport, session, and deployment security contract, enabling one server process to serve multiple clients locally or on a remote host.

## ADDED Requirements

### Requirement: 传输与会话抽象边界
系统 SHALL 将传输实现与会话管理置于可替换边界之后，使后续增加 stdio 传输时不改变工具定义与核心行为。

#### Scenario: 增加 stdio 传输
- **WHEN** 后续引入 stdio transport
- **THEN** 工具定义与核心查询服务保持不变

### Requirement: Streamable HTTP 端点
系统 SHALL 提供同时支持 POST 与 GET 的单端点；POST 每条 JSON-RPC 消息独立请求并接受 JSON 与 SSE 两种响应类型，通知与响应返回 202；GET 返回 SSE 流或 405。

#### Scenario: 客户端发送初始化请求
- **WHEN** 客户端 POST 初始化请求并声明接受 JSON 与 SSE
- **THEN** 端点返回合法初始化响应及协商的协议版本

#### Scenario: 端点不支持服务端推送
- **WHEN** 客户端发起 GET 监听
- **THEN** 端点返回 405 Method Not Allowed

### Requirement: 会话与协议版本
系统 SHALL 支持 `Mcp-Session-Id` 的下发、校验、失效重初始化与 DELETE 终止，校验 `MCP-Protocol-Version` 并按会话隔离连接与凭据。

#### Scenario: 会话失效
- **WHEN** 客户端携带已失效的会话标识请求
- **THEN** 返回 404，客户端重新初始化后恢复

#### Scenario: 缺失协议版本头
- **WHEN** 后续请求未携带协议版本头
- **THEN** 系统按默认版本处理

### Requirement: 部署与鉴权
系统 SHALL 提供可配置的监听地址，默认为本机回环；非回环监听 MUST 强制鉴权并校验 `Origin`，服务端部署应置于 TLS 反向代理之后。

#### Scenario: 默认本机启动
- **WHEN** 未指定监听地址
- **THEN** 仅绑定 `127.0.0.1`

#### Scenario: 服务器模式
- **WHEN** 配置为非回环监听
- **THEN** 未通过鉴权或 `Origin` 校验的请求被拒绝
