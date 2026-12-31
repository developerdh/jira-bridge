# Tasks

## 1. 附件校验纯函数、HTTP Multipart 与 Profile 适配

- [x] 1.1 在 `packages/core/src/dto/types.ts` 新增 `AttachmentInput`、`PreparedAttachment`、`AttachmentSecurityOptions`、`AddCommentOptions`、`CommentWithAttachments`、`TransitionIssueOptions`、`TransitionIssueResult` 并扩展 `CoreOptions`、`JiraApiProfile` 与 `JiraCore`；确认 `pnpm --filter @jira-bridge/core typecheck` 通过。
- [x] 1.2 新建 `packages/core/src/services/attachments.ts`，实现 `sanitizeAttachmentFilename`、`inferAttachmentMimeType`、`validateMimeType`、`decodeAttachmentBase64`、`appendAttachmentReferences` 与 `prepareAttachments`（含常规文件、大小上限、可选 `allowedFileRoots` realpath 边界及 `disallowLocalFilePaths` 校验），并在 `packages/core/test/attachments.test.ts` 验证全部边界用例通过。
- [x] 1.3 扩展 `packages/core/src/profile/httpClient.ts` 支持 `rawBody`（`FormData`）与 HTTP `413 -> validation` 映射，并在 `packages/core/src/profile/dcV821Profile.ts` 实现 `addAttachments`（`POST /issue/{key}/attachments` + `X-Atlassian-Token: no-check`）；在 `packages/core/test/attachments.test.ts` 用假 `fetch` 验证请求头、FormData 与 413 错误码。

## 2. 服务编排、20 工具注册表与 MCP 非回环防护

- [x] 2.1 在 `packages/core/src/services/jiraServices.ts` 实现 `addAttachments` 并扩展 `addComment` / `transitionIssue` 支持可选 `attachments` 与 `appendAttachmentRefs`（先预校验/流转校验、再上传、失败带 `partialSuccess` + `uploadedAttachments`）；在 `packages/core/test/attachments.test.ts` 验证单次调用、校验拦截零上传与部分成功明细。
- [x] 2.2 更新 `packages/core/src/tools/schemaValidator.ts`（支持 `minItems`/`maxItems`）、`schemas.ts`、`registry.ts` 与 `index.ts`，注册第 20 个工具 `jira_issue_attachment`（支持 `action: 'add' | 'list' | 'delete'`，默认 `'add'`）并同步导出；更新 `packages/core/test/tools-registry.test.ts`、`versions-and-activity.test.ts` 与 `ports-and-context.test.ts` 的 20 工具断言。
- [x] 2.3 在 `packages/mcp-server/src/streamableHttpTransport.ts` 为非回环模式注入 `attachments: { disallowLocalFilePaths: !config.isLoopback }`，并在 `packages/mcp-server/test/tool-exposure.test.ts` 同步 20 工具断言及验证非回环模式拒绝 `filePath`、放行 `contentBase64`。

## 3. 契约文档同步与全仓校验

- [x] 3.1 同步更新 `docs/core-contract.md`、`AGENTS.md` 与 `README.md` 的 20 工具契约与附件上传说明，执行 `pnpm verify:all` 确认 `build`（含 `prepack-core.mjs`）、`typecheck`、`check:boundary` 与全部单测全绿通过。
