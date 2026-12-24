# Spec Delta

## Purpose

Defines optional host capability boundaries, connection context, and credential address binding so the core remains independent of any agent runtime and degrades with a single deterministic behavior.

## ADDED Requirements

### Requirement: 宿主能力可选注入
系统 SHALL 允许凭据、配置、日志三项宿主能力以任意子集注入；全部未注入时初始化 MUST NOT 抛错（D-07、D-29、D-51）。

#### Scenario: 无宿主能力构造
- **WHEN** 以空能力集合初始化 core
- **THEN** 初始化成功，不产生未捕获异常且 `ToolRegistry` 返回全部 14 个工具

#### Scenario: 部分能力注入
- **WHEN** 仅注入凭据能力
- **THEN** `CredentialsProvider.resolve(connectionName?, requestScope?)` 可被异步调用，配置与日志按降级规则处理

### Requirement: 凭据缺失唯一降级行为
系统 SHALL 在 port 或凭据缺失时仍注册全部工具，并在调用受影响工具时返回 `ok: false` 且 `error.code` 为 `capability_unavailable` 的 `ToolResult`；其余能力 MUST 照常可用（D-32、D-51）。

#### Scenario: 无凭据调用 Jira 工具
- **WHEN** 未注入凭据能力且调用需要认证的 Jira 工具
- **THEN** 工具仍在 `tools/list` 中可见，调用返回 `capability_unavailable`，系统不崩溃

#### Scenario: 部分能力可用
- **WHEN** 日志能力未注入且凭据可用
- **THEN** Jira 查询正常返回且静默跳过日志输出

### Requirement: 直连认证旁路
系统 SHALL 允许调用方经 `CoreContext.connection` 与 `CoreContext.credential` 直接提供连接与认证信息，其优先级高于 `CredentialsProvider`，且不依赖凭据 port（D-33）。

#### Scenario: 无凭据 port 直连
- **WHEN** 未注入凭据能力但 `CoreContext` 提供完整连接与 `JiraCredential`
- **THEN** core 使用该凭据执行 Jira 能力并返回结果

#### Scenario: 凭据优先级
- **WHEN** `CoreContext.credential` 与 `CredentialsProvider` 同时存在
- **THEN** core 使用 `CoreContext.credential`

### Requirement: 凭据地址绑定校验
系统 SHALL 在 `JiraCredential.boundBaseUrl` 存在时校验其与选定连接 `baseUrl`（去尾斜杠）精确相等；不一致时 MUST 返回 `validation` 且不发送任何 Jira HTTP 请求（D-52）。

#### Scenario: 绑定地址一致
- **WHEN** `JiraCredential.boundBaseUrl` 与选定连接 `baseUrl` 相同
- **THEN** core 使用该凭据发起 Jira 请求

#### Scenario: 绑定地址不一致
- **WHEN** `JiraCredential.boundBaseUrl` 与选定连接 `baseUrl` 不同
- **THEN** core 返回 `validation` 错误且不发送 Jira 请求

### Requirement: 连接上下文与不透明作用域
core SHALL 通过 `CoreContext` 传递连接与不透明 `requestScope`，core 不解释 `requestScope` 语义，且源码与 DTO 中不出现 `workspaceId` 或 `sessionId`（D-29、C-02）。

#### Scenario: 按作用域隔离凭据
- **WHEN** 壳在 `requestScope` 中传入其私有作用域值
- **THEN** core 将该值原样传给 `CredentialsProvider.resolve`，不在 DTO 或日志中输出
