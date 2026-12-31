# Design

## Context

参见 `proposal.md`。本变更保持 `@jira-bridge/core` 零运行期外部依赖与壳隔离约束（C-01、C-02、C-15），仅使用 Node 22 内置模块（`node:fs/promises`、`node:path`）与 Web 标准 `FormData` / `Blob`。

## Goals / Non-Goals

**Goals:**
- 在 `dc-v8.21` profile 与 `httpClient` 中原生支持 `multipart/form-data` 上传与 `X-Atlassian-Token: no-check`。
- 在 `services/attachments.ts` 集中实现纯函数校验（文件名、MIME、Base64、附件 ID、Wiki 引用追加）与本地文件预读校验，供 `jira_issue_attachment`（`add` / `list` / `delete`，默认 `add`）、`jira_add_comment`、`jira_transition_issue` 共用。
- 在组合写操作中坚持「先全量本地/元数据校验 → 再上传附件 → 最后写评论/流转」顺序，并在后置步骤失败时通过 `detail.partialSuccess` + `detail.uploadedAttachments` 防止重复上传。
- 在 `@jira-bridge/mcp-server` 非回环模式强制关闭 `filePath` 本地读取。

**Non-Goals:**
- 不在面板 UI 引入写操作入口（面板侧继续严格只读，C-14）。
- 不对二进制附件内容做敏感信息扫描（契约明确说明脱敏仅覆盖文本输出）。

## Decisions

1. **双模式入参（`filePath` 与 `contentBase64` 互斥）**：
   - 本地 dsh 与回环 MCP 使用 `filePath` 直接读盘上传，避免大文件 Base64 塞爆模型上下文。
   - 非回环远程 MCP 自动设置 `disallowLocalFilePaths: true`，远程客户端使用 `contentBase64` + `filename` 上传，彻底消除任意文件读取（LFI）风险。
2. **流转先校验后上传**：
   - `transitionIssue` 先调用 `getTransitions` 并执行 `validateTransitionLocally`，通过后再调用 `profile.addAttachments`，避免 `transitionId` 错误或必填字段缺失时向 Jira 留下孤儿附件。
3. **向后兼容返回值**：
   - `addComment` 未传 `attachments` 时维持原 `Comment` 结构；传入 `attachments` 时返回 `{ ...comment, uploadedAttachments }`。
   - `transitionIssue` 未传 `attachments` 时维持 `void`；传入 `attachments` 时返回 `{ uploadedAttachments }`。
4. **Wiki 引用自动追加**：
   - 图片 MIME（`image/png`、`image/jpeg`、`image/gif`、`image/webp`）追加 `!filename!`，其余文件追加 `[^filename]`；正文已存在对应引用时不重复追加，并支持 `appendAttachmentRefs: false` 关闭。

## Risks / Trade-offs

- [Jira 服务端附件大小上限低于 20 MiB] → HTTP 客户端将 413 显式映射为 `validation`，调用方可清晰获知超限原因。
- [附件上传成功但后续评论/流转因瞬时网络失败] → 错误 `detail` 返回 `partialSuccess: true` 与 `uploadedAttachments`，调用方可仅重试评论/流转而不重复上传附件。
