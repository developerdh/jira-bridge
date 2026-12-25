# 更新日志

本文件记录本项目的所有重要变更，格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

## [0.1.0] - 2026-12-25

### 新增

- `@jira-bridge/core` 首个公开版本：
  - 支持 Jira Data Center v8.21 REST API v2（PAT Bearer 认证、多连接、`boundBaseUrl` 跨实例凭据隔离、敏感信息脱敏）。
  - 提供 14 个带规范 JSON Schema 的工具（搜索、详情、评论、状态流转、指派及用户/项目/状态/字段/问题类型/创建元数据查询），支持 `all` 与 `allowlist` 策略。
  - 状态流转内置必填字段本地校验与 `hasDefaultValue` 豁免；查询支持列表 9 项轻量字段、详情 11 项基础字段及非空扩展/自定义字段自描述归一化。
  - 三个可选 Port（`CredentialsProvider` / `ConfigStore` / `Logger`）支持任意子集注入与结构化降级，并支持直连旁路。
  - 随包同步发布同版本 `core-contract.md` 与 `07-config-and-constraints.md`。
- `@jira-bridge/mcp-server` 首个公开版本：
  - 实现 Streamable HTTP MCP 端点（支持 MCP 2025-06-18），强制 `Mcp-Session-Id` 会话管理，支持 `session.ttlMs` 与 `session.maxSessions` 配置。
  - 实现两层鉴权（传输层 `Authorization: Bearer` 常量时间比对 + 业务层非回环每请求 `X-Jira-PAT`），支持非回环 `Origin` 白名单与 CORS 预检。
