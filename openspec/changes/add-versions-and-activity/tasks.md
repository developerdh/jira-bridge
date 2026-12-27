# Tasks

## 1. 契约与 DTO 定义

- [ ] 1.1 在 `packages/core` 类型层定义 `ProjectVersion`、`VersionStatusFilter`、`VersionIssueCounts`、`ActivityEvent`、`ActivityEventType`、`ActivityPage` 与对应选项类型，并通过 `pnpm --filter @jira-bridge/core typecheck` 校验导出类型完整
- [ ] 1.2 更新 `docs/core-contract.md` 至 `0.2.0` 契约，补充 `listVersions`、`getVersionCounts`、`getActivity` 服务签名、DTO 定义、3 个新工具的规范 JSON Schema（含 `additionalProperties: false` 与 `maxIssues` 默认 15/上限 30）与 17 工具全集清单，核对工具名、错误码与上限无歧义

## 2. JiraApiProfile（DC v8.21 REST v2）扩展

- [ ] 2.1 在 `JiraApiProfile` 接口与 `dc-v8.21` 实现中新增项目版本列表（`GET /rest/api/2/project/{projectIdOrKey}/versions`）与版本计数并发聚合（`GET /rest/api/2/version/{id}/relatedIssueCounts` + `GET /rest/api/2/version/{id}/unresolvedIssueCount`），并编写单测验证字段归一化、可选日期缺失处理与 `issuesResolvedCount = max(0, fixed - unresolved)`
- [ ] 2.2 在 `dc-v8.21` 实现中新增带 `expand: ["changelog"]` 的活动批量搜索方法（固定请求最小活动系统字段集合、按 `updated DESC` 排序），并编写单测验证请求载荷、评论与变更历史响应解析及 401/403/404/3xx 错误归一化

## 3. 无状态核心服务层

- [ ] 3.1 实现 `listVersions(projectKey, opts?)` 与 `getVersionCounts(versionId)` 服务，校验 `projectKey` 与非空 `versionId`（非法输入抛出 `validation` 且不发请求），实现 `unreleased`/`released`/`archived`/`all` 过滤，并编写单测验证正常过滤、空白输入拦截与 `not-found` 透传
- [ ] 3.2 实现 `getActivity(scope, opts?)` 服务：校验 `scope` 与分页参数（`startAt >= 0`、`maxIssues` 1~30、`maxEvents`、可选 `types`），剥离用户 JQL 尾部 `ORDER BY` 并统一按 `updated DESC` 拉取，展平创建、关注字段变更历史（同 `historyId` 多字段聚合为单条事件）与评论，生成稳定事件 ID（`created:<key>`、`history:<key>:<historyId>`、`comment:<key>:<commentId>`），去重降序返回 `ActivityPage`（含 `nextStartAt`、`watermark`、`hasMore`），并编写单测覆盖聚合、去重、过滤、截断与越界校验

## 4. ToolRegistry 与 MCP 暴露扩展

- [ ] 4.1 在 `ToolRegistry` 中注册 `jira_list_versions`（`metadata`）、`jira_get_version_counts`（`read`）、`jira_get_activity`（`read`，支持 `startAt`/`maxIssues`/`maxEvents`/`types`），更新工具全集至 17 个，并编写单测验证 17 个工具的 `inputSchema`（`additionalProperties: false` + 可选 `connection`）、`ToolResult` 错误边界与 `capability_unavailable` 降级
- [ ] 4.2 更新 `@jira-bridge/mcp-server` 相关单测与契约断言，验证 `tools/list` 默认全量返回 17 个工具且 `tools/call` 可正常透传调用 3 个新工具并按契约序列化 `ToolResult`

## 5. 发版打包与全量验证

- [ ] 5.1 将 `packages/core/package.json` 版本升级至 `0.2.0` 并更新 `openspec/config.yaml` 中工具全集与版本上下文，运行 `pnpm build && pnpm test && pnpm typecheck` 全量通过
- [ ] 5.2 在 `packages/core` 执行 `pnpm pack` 产出 `0.2.0` 本地 tarball，核查包内已包含最新 `core-contract.md` 与 `07-config-and-constraints.md`（C-15）且无反向壳层依赖（C-01、C-02）

## Workflow follow-up

- 联调通过并发布 `@jira-bridge/core@0.2.0` 后，运行主规格同步并归档 `add-versions-and-activity`。
