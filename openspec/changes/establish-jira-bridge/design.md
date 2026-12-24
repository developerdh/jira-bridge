# Design

## Context

两个独立包（`@jira-bridge/core`、选装 `@jira-bridge/mcp-server`）从零建立。核心约束见 `docs/shared/07-config-and-constraints.md` 与决策台账 `D-01`~`D-24`：core 零 dsh/agent 依赖，单向 `壳 → core`，首期仅实装 Jira DC v8.21.0 / REST v2。

## Goals / Non-Goals

**Goals**
- 一处实现 Jira 能力，dsh 与 MCP 两个入口复用同一套服务与工具定义。
- 版本差异收敛在 profile 边界，新增 Cloud v3 不改动上层。
- 传输与会话一次定到位，后续增加 stdio 或服务器部署不引发架构重构。

**Non-Goals**
- 首期不实装 Cloud v3、创建 Issue、stdio 传输、工作区绑定存储。
- core 不持有任何配置文件，不提供 UI 或宿主适配逻辑。

## Decisions

1. **版本策略：`JiraApiProfile` 接口 + 统一 DTO 归一化（D-02、D-03）**
   - 差异切面固定为认证、搜索/分页、富文本、用户标识、端点路径五项。
   - 备选：在 service 层按版本分支。否决原因会让业务层随版本数线性膨胀，违背「修一次核心」。
2. **可选 port 与能力降级（D-07）**
   - `CredentialsProvider`、`ConfigStore`、`Logger` 全可选；未注入时构造成功，受影响能力不注册或返回 `capability_unavailable`。
   - 备选：强制注入全部依赖。否决原因会使非 dsh 壳被迫实现无关配置系统。
3. **查询范围归一化下沉 core（D-12）**
   - `projectKey` 与 `jql` 互斥、字面量转义、POST body、字段白名单与上限统一在 core 实现，两壳仅传参。
   - 备选：各壳自行拼接 JQL。否决原因会产生两套安全规则并导致注入风险分叉。
4. **工具注册表与策略（D-08）**
   - 工具定义携带分组、所需能力、所需 profile 特性与输入 Schema；策略 `all | allowlist`，首期 `all`。
   - 备选：在壳内硬编码工具列表。否决原因会让未来按工具启停需要改多个入口。
5. **MCP 传输与会话（D-13、D-14）**
   - `TransportAdapter` + `SessionStore` 抽象；首期 Streamable HTTP 实装会话管理、协议版本头、`Origin` 校验、可配 host 与鉴权。
   - 备选：首期 stateless 简化。否决原因会在服务器多客户端场景引发会话模型重构。
6. **包发布附带决策台账（D-24）**
   - core 包 `files` 包含 `docs/shared/02-decisions.md`，下游壳按包版本核对 `D-xx` 锚点；跨仓锚点 CI 校验仅警告不阻断。

## Risks / Trade-offs

- [Cloud v3 未验证] → 仅保留 profile 接口与配置位，选择未实装 profile 时明确报错，不发错误版本请求。
- [DC 与 Cloud 差异集中在搜索与富文本] → 通过五项切面与统一 DTO 限制扩散面，新增 profile 时只改 profile 与归一化。
- [HTTP 暴露面大于 stdio] → 默认绑定回环，非回环强制鉴权与 `Origin` 校验，建议 TLS 反代。
- [会话内存增长] → 会话按客户端隔离并设置过期清理；`SessionStore` 接口预留外部存储实现。
- [跨仓文档漂移] → `D-xx` 稳定锚点 + 版本随包附带 + CI 警告提醒。

## Migration Plan

新建仓库，无既有数据迁移。core 契约稳定后下游壳按包版本接入；新增 profile 或传输以追加实现为主，不改动既有对外契约。

## Open Questions

- `SessionStore` 的过期时长与并发上限待压测后确定，不影响当前契约。
