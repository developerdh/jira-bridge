# Spec Delta

## Purpose

Exposes core Jira tools over MCP with strict argument validation and direct query-scope passing, without introducing workspace concepts into the core or MCP server.

## ADDED Requirements

### Requirement: 工具列表与调用映射
系统 SHALL 从 core 工具注册与注册策略派生 `tools/list` 与 `tools/call`，并对齐工具名称、描述与输入结构。

#### Scenario: 列出工具
- **WHEN** MCP 客户端请求工具列表
- **THEN** 返回与当前注册策略一致的可用工具清单

#### Scenario: 调用工具
- **WHEN** MCP 客户端调用已列出工具
- **THEN** 请求进入统一执行路径并返回归一化结果或结构化错误

### Requirement: 参数校验与 scope 直传
系统 SHALL 使用结构化输入约束校验工具参数；查询范围由调用方直接传入项目 KEY 或 JQL，MCP 入口 MUST NOT 预置工作区或分组绑定存储。

#### Scenario: 参数类型不合法
- **WHEN** 传入不符合输入结构的参数
- **THEN** 返回参数校验错误且不发起 Jira 请求

#### Scenario: 传入查询范围
- **WHEN** 调用方在工具参数中提供项目 KEY 或 JQL
- **THEN** 系统按共享查询范围规则执行查询

### Requirement: 查询安全共用
系统 SHALL 与 dsh 壳共用同一查询范围校验与转义规则，MUST NOT 各自拼接 JQL 或放宽字段与结果上限。

#### Scenario: 特殊字符参数
- **WHEN** MCP 参数包含引号、反斜杠或控制字符
- **THEN** 按共享规则拒绝或转义，不产生可改变查询结构的拼接
