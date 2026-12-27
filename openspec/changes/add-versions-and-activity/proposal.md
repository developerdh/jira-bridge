# Proposal

## Why

当前 `@jira-bridge/core`（0.1.0）仅覆盖 Issue 检索、详情、评论、状态流转与指派，缺少项目发布版本（Releases/Versions）查询、版本 Issue 统计聚合以及基于标准 REST API 的近期活动流（Activity）聚合能力。下游 `dsh-jira-panel` 与 MCP 客户端需要通过统一、无状态的核心服务与工具契约获取发布版本与活动日志，而无需在各壳层重复解析 Jira REST 字段或 changelog 结构。

## What Changes

- 扩展 `JiraApiProfile`（首期 `dc-v8.21` / REST v2）：新增项目版本列表、版本关联 Issue 计数与未解决 Issue 计数端点调用，以及支持 `expand: ["changelog"]` 与时间倒序的活动批量查询能力。
- 扩展无状态核心服务层（`jira-services`）：
  - 新增 `listVersions(projectKey, opts?)`，返回归一化的 `ProjectVersion[]`，支持按版本状态（`unreleased`、`released`、`archived`、`all`）过滤。
  - 新增 `getVersionCounts(versionId)`，并发聚合 `relatedIssueCounts` 与 `unresolvedIssueCount`，返回统一 `VersionIssueCounts`（含 `issuesFixedCount`、`issuesUnresolvedCount`、`issuesResolvedCount` 与 `issuesAffectedCount`）。
  - 新增 `getActivity(scope, opts?)`，基于 `POST /rest/api/2/search`（`ORDER BY updated DESC`、`expand: ["changelog"]`）无状态单批拉取并展平 Issue 创建、变更历史（同条历史多字段改动聚合为单条事件）与评论，返回按时间倒序、带稳定事件 ID 与游标水位（`nextStartAt`、`watermark`、`hasMore`）的 `ActivityPage`。
- 扩展 `ToolRegistry` 工具全集：由 14 个扩展为 17 个，新增 3 个只读/元数据 AI 工具（全部遵循可选 `connection?`、`additionalProperties: false` 规范 JSON Schema 与 `ToolResult` 错误边界）：
  - `jira_list_versions`（`metadata`）
  - `jira_get_version_counts`（`read`）
  - `jira_get_activity`（`read`，支持 `startAt`、`maxIssues`、`maxEvents`、`types` 分页与过滤）
- 同步 `mcp-tool-exposure` 契约：MCP `tools/list` 与 `tools/call` 默认全量暴露 17 个核心工具。
- 随包对外契约 `docs/core-contract.md` 升级至 `0.2.0`（C-15），补充新增服务签名、DTO、工具 Schema 与数值上限；不引入任何工作区/会话壳概念（C-01、C-02）。

## Capabilities

### New Capabilities

### Modified Capabilities
- `jira-api-profile`: 新增 DC v8.21 REST v2 项目版本列表、版本 Issue 统计端点及带 `changelog` 展开的活动批量检索能力与 DTO 归一化。
- `jira-services`: 新增 `listVersions`、`getVersionCounts`、`getActivity` 无状态只读服务及其校验、聚合与分页水位语义。
- `core-tool-registry`: 核心工具全集从 14 个扩展至 17 个，新增 `jira_list_versions`、`jira_get_version_counts`、`jira_get_activity`。
- `mcp-tool-exposure`: MCP 默认全量暴露工具集同步扩展至 17 个，遵循既有 `inputSchema` 校验与直传 `scope` 规则。

## Impact

- 受影响包：`@jira-bridge/core`（目标版本 `0.2.0`）、`@jira-bridge/mcp-server`（自动透传 17 个核心工具）。
- 受影响契约与文档：`docs/core-contract.md`（经 `prepack` 随包发布，C-15）、`openspec/config.yaml` 中工具全集与版本上下文说明。
- 无破坏性变更（非 BREAKING）：既有 14 个工具与服务签名保持完全向后兼容；不新增 `jira_list_version_issues` 工具（AI 复用既有 `jira_search_issues` 传 `fixVersion` JQL 查询版本下 Issue）。
