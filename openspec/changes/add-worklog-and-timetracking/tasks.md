## 1. DTO 与归一化层

- [x] 1.1 在 `packages/core/src/dto/types.ts` 新增 `TimeTracking`、`WorklogVisibility`、`Worklog`、`AddWorklogInput`，在 `Issue` 上增加可选 `timeTracking?: TimeTracking`，并在 `JiraApiProfile` 与 `JiraServiceLayer` 接口中声明 `getWorklogs` / `addWorklog`
- [x] 1.2 在 `packages/core/src/profile/normalizers.ts` 实现 `normalizeTimeTracking`、`normalizeWorklog`、`formatJiraStartedTimestamp`，并在 `normalizeIssue` 详情模式下填充 `issue.timeTracking`

## 2. Profile 与 Service 层

- [x] 2.1 在 `packages/core/src/profile/dcV821Profile.ts` 注册 `worklog.read` / `worklog.write` features，实现 `getWorklogs`（分页上限 200 条）与 `addWorklog`（单次直写 `POST`，组装 `adjustEstimate` / `newEstimate` / `reduceBy` query 与 body）
- [x] 2.2 在 `packages/core/src/services/jiraServices.ts` 与 `packages/core/src/index.ts` 接入 `getWorklogs` / `addWorklog`（含入参校验：`timeSpent`/`timeSpentSeconds` 二选一、`adjustEstimate` 条件必填校验）

## 3. AI 工具注册与 Schema

- [x] 3.1 在 `packages/core/src/tools/schemas.ts` 新增 `jira_get_worklogs` 与 `jira_add_worklog` 的 JSON Schema
- [x] 3.2 在 `packages/core/src/tools/registry.ts` 注册 `jira_get_worklogs`（`read`）与 `jira_add_worklog`（`write`），在描述中明确可直写无需前置查询，且工作说明不会成为 Issue 评论

## 4. 单元测试、契约文档与构建验证

- [x] 4.1 补充单元测试覆盖：`normalizeTimeTracking` / `normalizeWorklog`、`formatJiraStartedTimestamp`（`+08:00` / `Z` / `.000+0800` / 非法时间）、`addWorklog` 单次直写与条件参数校验、`jira_get_worklogs` / `jira_add_worklog` 工具脱敏
- [ ] 4.2 更新 `docs/core-contract.md`、`README.md`、`CHANGELOG.md`（同步工具清单与版本），运行 `pnpm test && pnpm build` 验证通过（构建已通过；本地待运行 `pnpm test`）
