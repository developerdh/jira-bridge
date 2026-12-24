# Spec Delta

## Purpose

Exposes the Jira operations and their required read dependencies as version-independent services, covering issue inspection, comments, transitions, assignment, and create metadata.

## ADDED Requirements

### Requirement: 只读查询闭环
系统 SHALL 提供 Issue 详情、评论读取、可用流转、用户搜索、当前用户、项目、状态、字段、问题类型与创建元数据查询，覆盖面板与写操作的全部依赖。

#### Scenario: 查询可用流转
- **WHEN** 请求某 Issue 的流转选项
- **THEN** 返回该 Issue 当前状态下可执行的流转列表，含流转标识与名称

#### Scenario: 查询字段字典
- **WHEN** 请求字段字典
- **THEN** 返回系统字段与自定义字段的标识及可读名称，供展示映射使用

### Requirement: 添加评论
系统 SHALL 在确认 Issue 可访问后添加评论，并返回新建评论的归一化结果。

#### Scenario: 成功添加评论
- **WHEN** 对可访问 Issue 提交评论内容
- **THEN** 评论创建成功并返回新评论

#### Scenario: Issue 不存在或无权访问
- **WHEN** 对不存在或无权限 Issue 提交评论
- **THEN** 返回归一化错误，不产生写操作

### Requirement: 状态流转
系统 SHALL 仅接受来自可用流转列表的流转标识完成状态变更，MUST NOT 硬编码工作流状态名。

#### Scenario: 有效流转
- **WHEN** 提交当前 Issue 可用的流转标识
- **THEN** 状态流转成功

#### Scenario: 无效流转
- **WHEN** 提交不在可用列表中的流转标识
- **THEN** 系统拒绝执行并返回校验错误

### Requirement: 指派
系统 SHALL 使用目标版本的用户标识字段完成指派；指派给当前用户时 SHALL 先解析当前用户标识。

#### Scenario: 指派给指定用户
- **WHEN** 通过用户搜索取得目标用户标识并提交指派
- **THEN** 指派成功

#### Scenario: 指派给我
- **WHEN** 请求指派给当前用户
- **THEN** 系统先解析当前用户标识再执行指派

### Requirement: 创建 Issue 接口预留
系统 SHALL 提供创建元数据查询以暴露必填字段与类型信息；首期 MUST NOT 提供创建 Issue 的执行能力。

#### Scenario: 查询创建元数据
- **WHEN** 指定项目 KEY 与问题类型查询创建元数据
- **THEN** 返回字段清单与必填标记，包含自定义字段标识与类型

#### Scenario: 尝试创建 Issue
- **WHEN** 请求执行创建 Issue
- **THEN** 系统不提供该执行入口
