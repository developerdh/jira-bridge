# 更新日志

本文件记录本项目的所有重要变更，格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

### 新增

- `@jira-bridge/mcp-server` 接入附件能力：非回环监听时拒绝本地 `filePath`、仅接受 `contentBase64` 内容；回环监听不受影响。

## [0.1.3] - 2027-01-02

### 新增

- `@jira-bridge/core` 升级至 `0.1.3`；`@jira-bridge/mcp-server` 本版本未发布，npm 上保持 `0.1.2`。
- 新增 Issue 附件工具 `jira_issue_attachment`（`write`），按 `action` 区分 `add`（默认）/ `list` / `delete`：上传与列表返回 `Attachment[]`，删除按 `attachmentId` 执行并返回 `{ deleted: true, attachmentId }`。
- `jira_add_comment` 与 `jira_transition_issue` 新增可选 `attachments` 与 `appendAttachmentRefs`（默认 `true`）：评论或流转时一并上传附件并自动补齐缺失的附件引用；附件已上传但后续写入失败时，错误 `detail` 携带 `partialSuccess: true` 与 `uploadedAttachments`，避免重复上传。
- 附件上传统一限制：单次 1~10 个文件、单文件 ≤ 20 MiB，每项互斥传入 `filePath` 或 `contentBase64` + `filename`；`CoreOptions.attachments` 支持 `maxFileBytes` / `maxFilesPerCall` / `allowedFileRoots`（`realpath` 边界校验）与 `disallowLocalFilePaths` 策略配置。
- `ToolRegistry` 工具全集由 19 个扩展至 20 个；随包发布同版本 `core-contract.md` 与 `07-config-and-constraints.md`。

## [0.1.2] - 2026-12-30

### 新增

- `@jira-bridge/core` 与 `@jira-bridge/mcp-server` 同步升级至 `0.1.2`。
- 新增导出 `mockEnvironmentText`，并在 `redactToolValue` 中对 `environment` 字段（含顶层与自描述 `fields.environment`）应用结构化 Mock 脱敏：高置信度密钥全屏蔽为 `[REDACTED:...]`，地址、账密、版本号等按白名单与长度规则打码为固定 `***` 或 `首***尾`，正则线性无回溯；同步更新 `core-contract.md` 与 3 类已知固有边界。
- 新增时间跟踪与工作日志能力：
  - `Issue` 详情归一化新增可选 `timeTracking` 字段（`originalEstimate`、`remainingEstimate`、`timeSpent` 及对应秒数）。
  - 新增 `getWorklogs(issueKey, ctx?)`（分页上限 200 条）与 `addWorklog(issueKey, input, ctx?)`（单次直写 `POST /issue/{key}/worklog`，支持 `timeSpent`/`timeSpentSeconds` 二选一、`started` ISO-8601 自动转为 Jira DC v2 格式、`adjustEstimate` 策略与 `visibility`）。
  - `ToolRegistry` 工具全集由 17 个扩展至 19 个，新增 `jira_get_worklogs`（`read`）与 `jira_add_worklog`（`write`，描述明确无需前置查询且工作说明不会成为评论）。

## [0.1.1] - 2026-12-27

### 新增

- `@jira-bridge/core` 与 `@jira-bridge/mcp-server` 同步升级至 `0.1.1`：
  - 新增项目发布版本分页查询 `listVersions(projectKey, opts?, ctx?)`（基于 `/rest/api/2/project/{key}/version` 分页端点，支持 `status` / `startAt` / `maxResults`、稳定排序并返回 `Page<ProjectVersion>`，`JiraApiProfile.listVersions` 统一采用分页契约以便扩展新版本 profile）与版本 Issue 计数聚合 `getVersionCounts(versionId, ctx?)`（并发聚合 `relatedIssueCounts` 与 `unresolvedIssueCount`，`issuesResolvedCount = max(0, fixed - unresolved)`）。
  - 新增无状态活动流查询 `getActivity(scope, opts?, ctx?)`：基于 REST v2 `POST /search`（`expand: ["changelog"]`、`ORDER BY updated DESC`、最小系统字段集）展平创建、关注字段变更历史（同 `historyId` 聚合）与评论，产出带稳定事件 ID、`nextStartAt`、`watermark`、`hasMore` 的 `ActivityPage`。
  - `ToolRegistry` 工具全集由 14 个扩展至 17 个，新增 `jira_list_versions`（metadata）、`jira_get_version_counts`（read）、`jira_get_activity`（read，`maxIssues` 默认 15 / 上限 30）；MCP `tools/list` 默认全量同步暴露 17 个工具。
  - 随包发布同版本 `core-contract.md` 与 `07-config-and-constraints.md`，补充新增 DTO、服务签名、规范 JSON Schema 与数值上限（C-15）。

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
