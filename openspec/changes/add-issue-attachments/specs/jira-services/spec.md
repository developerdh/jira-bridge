## ADDED Requirements

### Requirement: 上传 Issue 附件
系统 SHALL 提供 `addAttachments` 服务，支持单次上传 1~10 个附件（单文件上限 20 MiB）；每项 MUST 互斥提供 `filePath` 或 `contentBase64`（使用 `contentBase64` 时 `filename` 必填），并在发送任何 Jira HTTP 请求前完成全部文件的存在性、常规文件类型、大小上限、文件名清洗、MIME 合法性与可选根目录越界校验。

#### Scenario: 通过本地路径或 Base64 上传附件
- **WHEN** 调用 `addAttachments` 传入合法 `filePath` 或合法 `contentBase64` + `filename`
- **THEN** 系统完成本地校验后上传至 Jira 并返回归一化后的 `Attachment[]`

#### Scenario: 文件缺失、为目录、超限或文件名含路径穿越
- **WHEN** 传入不存在的文件、目录路径、超过 20 MiB 的内容、非法 Base64 或包含 `/` / `\` / `..` 的 `filename`
- **THEN** 系统返回 `validation` 错误且不向 Jira 发送任何 HTTP 请求

#### Scenario: 启用根目录白名单时拒绝越界路径
- **WHEN** 构造 core 时配置了 `attachments.allowedFileRoots` 且传入的 `filePath`（经 `realpath` 解析后）位于白名单目录之外
- **THEN** 系统返回 `validation` 错误且不读取文件、不向 Jira 发送请求

#### Scenario: 查询与删除 Issue 附件
- **WHEN** 调用 `listAttachments(key)` 或 `deleteAttachment(attachmentId)`
- **THEN** `listAttachments` 返回该 Issue 归一化后的 `Attachment[]`；`deleteAttachment` 校验 `attachmentId` 格式后删除附件并返回 `{ deleted: true, attachmentId }`，非法 ID 在发请求前返回 `validation`

### Requirement: 评论与流转组合附件上传
`addComment` 与 `transitionIssue` SHALL 支持可选 `attachments` 与 `appendAttachmentRefs`（默认 `true`）；传入 `attachments` 时 MUST 先完成本地全量预校验（`transitionIssue` 还 MUST 先完成本地流转元数据与字段校验），再上传附件并在评论正文尚未包含对应引用时自动追加 Jira Wiki 附件引用（图片为 `!filename!`，非图片为 `[^filename]`）；若附件已上传但后续写评论或流转失败，抛出错误的 `detail` MUST 包含 `partialSuccess: true` 与 `uploadedAttachments`。

#### Scenario: 评论单次调用上传附件并自动追加 Wiki 引用
- **WHEN** 调用 `addComment` 同时传入 `body` 与 `attachments`（未显式关闭 `appendAttachmentRefs`）
- **THEN** 系统先上传附件、将缺失的 `!filename!` / `[^filename]` 追加至评论正文并提交评论，返回含 `uploadedAttachments` 的结果

#### Scenario: 评论带附件时后续写评论失败返回部分成功明细
- **WHEN** `addComment` 的附件上传成功但随后 `POST /comment` 返回错误
- **THEN** 系统抛出保留原错误码的 `JiraBridgeError`，且 `detail` 包含 `partialSuccess: true` 与 `uploadedAttachments` 清单

#### Scenario: 流转本地校验失败时不上传附件
- **WHEN** 调用 `transitionIssue` 传入无效 `transitionId` 或缺失必填字段同时附带 `attachments`
- **THEN** 系统在本地流转校验阶段直接返回 `validation`，不向 Jira 发起任何附件上传请求

#### Scenario: 合法流转单次调用上传附件并写入流转评论
- **WHEN** 调用 `transitionIssue` 传入合法 `transitionId`、`comment` 与 `attachments`
- **THEN** 系统通过本地流转校验后上传附件、向 `comment` 自动补齐附件引用并执行流转（含无弹窗流转自动补写评论），返回 `{ uploadedAttachments }`
