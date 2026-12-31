# Proposal

## Why

当前 `@jira-bridge/core` 仅支持在 `jira_get_issue` 中只读返回附件元数据，AI 无法为 Issue 上传日志文件、截图或验证报告；同时在评论或流转状态时附带附件若只能分多次调用工具，会增加额外推理轮次并容易在半成功场景下产生重复上传。

## What Changes

- `@jira-bridge/core` SHALL 新增统一附件管理工具 `jira_issue_attachment`，通过 `action: 'add' | 'list' | 'delete'`（默认 `'add'`）提供上传（`POST /rest/api/2/issue/{key}/attachments`，`multipart/form-data` + `X-Atlassian-Token: no-check`，单次 1~10 个文件、单文件 ≤ 20 MiB，互斥 `filePath` 或 `contentBase64` + `filename`）、查询（`GET /rest/api/2/issue/{key}?fields=attachment`）与删除（`DELETE /rest/api/2/attachment/{id}`）能力。
- `jira_add_comment` 与 `jira_transition_issue` SHALL 支持可选 `attachments` 与 `appendAttachmentRefs`（默认 `true`）参数，允许 AI 在单次工具调用内完成附件上传与评论/流转写入；上传前 MUST 完成本地文件全量预校验（流转还 MUST 先完成本地流转字段校验），若附件已上传但后续写评论/流转失败，错误 `detail` MUST 返回 `partialSuccess: true` 与 `uploadedAttachments` 清单。
- `@jira-bridge/mcp-server` 在非回环服务器模式下 MUST 自动禁用 `filePath` 本地磁盘读取（返回 `validation`），仅允许 `contentBase64` + `filename`，防止远程调用方越权读取服务端文件。
- 保持零外部运行期依赖与单向边界（C-01、C-02、C-15），核心工具全集由 19 个扩展至 20 个并同步更新 `docs/core-contract.md`。

## Capabilities

### New Capabilities

### Modified Capabilities
- `jira-api-profile`: 为 `dc-v8.21` profile 与 HTTP 客户端新增 `multipart/form-data` 附件上传与 HTTP 413 校验错误归一化。
- `jira-services`: 新增 `addAttachments` 服务，并扩展 `addComment` 与 `transitionIssue` 支持组合附件上传、自动追加 Wiki 附件引用及部分成功错误明细。
- `core-tool-registry`: 扩展核心工具注册表新增 `jira_add_attachment` 并为 `jira_add_comment` / `jira_transition_issue` 补充 `attachments` 规范 JSON Schema（含数组 `minItems`/`maxItems` 校验）。
- `mcp-tool-exposure`: 非回环 MCP 服务器模式强制禁用本地 `filePath` 附件读取，确保远程调用安全。

## Impact

- `packages/core`: `dto/types.ts`、`services/attachments.ts`、`profile/httpClient.ts`、`profile/dcV821Profile.ts`、`services/jiraServices.ts`、`tools/schemaValidator.ts`、`tools/schemas.ts`、`tools/registry.ts`、`index.ts`。
- `packages/mcp-server`: `streamableHttpTransport.ts`。
- 契约文档与单测：`docs/core-contract.md`、`AGENTS.md`、`README.md` 及 `packages/{core,mcp-server}/test/*.test.ts`。
