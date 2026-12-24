# Spec Delta

## Purpose

Defines a shared tool contract and registration policy so dsh and MCP shells expose identical Jira behavior while allowing future selective tool enablement without changing core.

## ADDED Requirements

### Requirement: 工具定义契约
系统 SHALL 以统一契约描述每个工具的名称、分组、描述、所需宿主能力、所需 profile 特性与输入结构。

#### Scenario: 读取工具定义
- **WHEN** 外壳查询可用工具定义
- **THEN** 返回包含上述元数据的完整工具清单

### Requirement: 默认全量注册
系统 SHALL 默认注册全部可用工具，不得设置写工具默认关闭开关；首期写工具仅限添加评论、状态流转与指派。

#### Scenario: 默认注册
- **WHEN** 宿主未指定注册策略
- **THEN** 所有满足能力约束的工具（含三项写工具）均被注册

#### Scenario: 创建 Issue 工具
- **WHEN** 枚举注册工具
- **THEN** 不包含创建 Issue 工具

### Requirement: 注册策略扩展
系统 SHALL 支持全量与白名单两种注册模式，切换模式时工具定义与执行行为 MUST 保持一致。

#### Scenario: 切换白名单模式
- **WHEN** 注册策略从全量切换为白名单并列出指定工具
- **THEN** 仅列出的工具对外可见，未列出的工具不注册

### Requirement: 能力约束生效
系统 SHALL 在宿主能力缺失时不注册依赖该能力的工具，或使其调用返回结构化不可用错误。

#### Scenario: 无凭据能力的工具集
- **WHEN** 宿主未注入凭据能力
- **THEN** 依赖 Jira 认证的工具不注册或返回不可用错误，其余工具不受影响
