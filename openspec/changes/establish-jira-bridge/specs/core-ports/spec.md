# Spec Delta

## Purpose

Defines optional host capability boundaries so the core remains independent of any agent runtime and degrades gracefully when a host does not supply a capability.

## ADDED Requirements

### Requirement: 宿主能力可选注入
系统 SHALL 允许凭据、配置、日志三项宿主能力以任意子集注入；全部未注入时初始化 MUST NOT 抛错。

#### Scenario: 无宿主能力构造
- **WHEN** 以空能力集合初始化 core
- **THEN** 初始化成功，不产生未捕获异常

#### Scenario: 部分能力注入
- **WHEN** 仅注入凭据能力
- **THEN** 依赖凭据的能力可用，依赖配置与日志的能力按降级规则处理

### Requirement: 凭据缺失降级
系统 SHALL 在凭据不可用时，不注册受影响的 Jira 能力或返回明确的 `capability_unavailable` 结构化错误，其余能力 MUST 照常可用。

#### Scenario: 无凭据执行 Jira 调用
- **WHEN** 未注入凭据能力且调用需要认证的 Jira 能力
- **THEN** 返回结构化不可用错误，系统不崩溃

#### Scenario: 无凭据但直接提供连接信息
- **WHEN** 未注入凭据能力且调用方直接提供完整连接与认证信息
- **THEN** Jira 能力照常执行

### Requirement: 日志缺失降级
系统 SHALL 在日志能力未注入时静默跳过日志输出，不影响业务结果。

#### Scenario: 无日志执行查询
- **WHEN** 未注入日志能力并执行一次查询
- **THEN** 查询正常返回结果，不输出日志且无异常
