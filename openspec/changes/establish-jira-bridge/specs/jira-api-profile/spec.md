# Spec Delta

## Purpose

Provides a version-independent boundary for Jira REST API access, so capabilities and downstream shells can operate without knowing deployment-specific endpoint, authentication, or payload differences.

## ADDED Requirements

### Requirement: 版本差异边界
系统 SHALL 将所有 Jira 版本与部署形态差异收敛在可替换的 API profile 边界之后，使上层查询与工具能力不感知具体版本。

#### Scenario: 切换版本 profile
- **WHEN** 连接配置指定某个已实装的 API profile
- **THEN** 上层查询返回统一的数据结构，调用方无需更改任何代码

### Requirement: 首期 DC v8.21 契约
系统 SHALL 对 Jira Data Center v8.21.0 使用 REST v2 与 Bearer PAT 认证，搜索采用 offset 分页并返回精确总数。

#### Scenario: DC 搜索
- **WHEN** 对 DC v8.21 连接执行搜索
- **THEN** 请求使用 REST v2 搜索端点与 Bearer 认证，响应包含精确总数与当前分页信息

### Requirement: Cloud v3 扩展位
系统 SHALL 允许新增 Cloud v3 profile 而不改动上层能力；首期 MUST NOT 实装未经环境验证的 Cloud v3 请求逻辑。

#### Scenario: 配置版本字段
- **WHEN** 连接配置中预留版本或部署形态字段
- **THEN** 系统接受并保存该字段，首期界面不暴露版本选择

#### Scenario: 选择未实装 profile
- **WHEN** 连接指定未实装的 profile
- **THEN** 系统返回明确的不可用错误，不向 Jira 发送错误版本的请求

### Requirement: 错误归一化
系统 SHALL 将各版本的 HTTP 与网络错误归一化为统一错误类别，并分离用户可读文案与诊断细节。

#### Scenario: 认证失败
- **WHEN** Jira 返回 401 或 403
- **THEN** 系统返回对应的归一化未授权/禁止类别，用户文案不含凭据内容

#### Scenario: 网络异常
- **WHEN** 目标不可达或请求超时
- **THEN** 系统返回网络错误类别并附带可诊断细节
