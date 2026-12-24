# Spec Delta

## Purpose

Defines safe query scope handling and issue search behavior shared by all shells, preventing malformed JQL, URL injection, and unbounded requests.

## ADDED Requirements

### Requirement: 查询范围互斥
系统 SHALL 要求项目 KEY 与 JQL 二选一；二者同时提供或均缺失时 MUST 拒绝请求并返回校验错误。

#### Scenario: 同时提供两种范围
- **WHEN** 传入项目 KEY 与 JQL
- **THEN** 系统拒绝请求并返回互斥校验错误

#### Scenario: 两者均缺失
- **WHEN** 查询范围为空
- **THEN** 系统拒绝请求且不发送任何 Jira 调用

### Requirement: 项目 KEY 校验与字面量转义
系统 SHALL 仅接受符合 Jira 项目 KEY 格式的标识，并在构造查询时按字面量转义特殊字符。

#### Scenario: 合法项目 KEY
- **WHEN** 传入形如 `PROJ` 的项目 KEY
- **THEN** 系统构造等价的项目范围查询

#### Scenario: 含特殊字符的 KEY
- **WHEN** 传入包含引号、反斜杠或空格的 KEY
- **THEN** 系统拒绝或按字面量转义，不产生可改变查询结构的拼接

### Requirement: JQL 传输与请求边界
系统 SHALL 通过 POST 请求体传递 JQL，不得拼接到 URL；SHALL 限制长度、禁止控制字符、显式指定字段白名单与结果数和超时上限。

#### Scenario: 含特殊字符的 JQL
- **WHEN** 传入含引号、括号或逻辑关键字的 JQL
- **THEN** 请求体原样承载该 JQL，URL 中不含 JQL 内容，长度与字段上限生效

#### Scenario: 超出上限的请求
- **WHEN** JQL 超过长度上限或含控制字符
- **THEN** 系统拒绝请求并返回校验错误

### Requirement: Issue 搜索归一化
系统 SHALL 按查询范围返回与版本无关的 Issue 分页结果，结果始终受 Jira 自身权限约束。

#### Scenario: 正常搜索
- **WHEN** 以有效范围执行搜索
- **THEN** 返回归一化 Issue 列表与分页信息

#### Scenario: 无权限项目
- **WHEN** 范围指向调用者无浏览权限的项目
- **THEN** 返回 Jira 权限错误对应的归一化错误，不泄露其它项目数据
