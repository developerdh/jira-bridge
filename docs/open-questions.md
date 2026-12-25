# 待讨论项（Open Questions）

本文件记录评审中暂缓修改、需要后续专项讨论确认的架构与契约议题。

## OQ-01：`searchIssues` / `getIssue` 中 `fields` 参数与 `Issue` DTO 顶层固定字段的契约关系

- **提出时间**：2026-12-25
- **解决时间**：2026-12-25
- **相关文档**：`docs/core-contract.md`、`openspec/changes/establish-jira-bridge/specs/jira-query/spec.md`、`openspec/changes/establish-jira-bridge/specs/jira-services/spec.md`
- **当前状态**：**已解决（已合入 `core-contract.md` 与两仓 OpenSpec 规格）**
- **最终结论摘要**：
  1. `searchIssues` 与 `getIssue` 统一支持可选 `fields?: string[]` 且采用**并集语义**，底层始终合并基础系统字段，保证顶层 DTO 完整。
  2. 拆分 **列表基础字段（9 项，不拉 `description`/`attachment`）** 与 **详情基础字段（11 项，含 `description`/`attachment`）**，`searchIssues` 默认 `maxResults` 调整为 `30`，`Page<T>` 新增 `hasMore`。
  3. `getIssue` 未传 `fields` 时请求 `*navigable`，剔除 11 项顶层字段、空值及 LexoRank 纯排序码，保留全部非空自定义字段（不设数量硬截断）+ 8 个非空扩展系统字段（`resolution`/`components`/`fixVersions`/`versions`/`duedate`/`environment`/`parent`/`issuelinks`）；显式传 `fields` 时精确返回 `DETAIL_BASE_11 ∪ fields`（空值保留）。
  4. `Issue.fields` 升级为自描述 `Record<string, IssueFieldValue>`（含 `id`/`name`/`custom`/`schemaType?`/`value`），并补充 `resolution`/`version`/`component`/`parent`/`issuelinks` 与 DC Agile `Sprint` 友好归一化。
  5. dsh 面板列表默认每页 30 条并提供用户可调页大小与翻页控制；详情页「扩展与自定义字段」区复用 wiki 白名单渲染器，超长文本默认折叠并提供展开/收起。
