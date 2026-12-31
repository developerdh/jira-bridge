## ADDED Requirements

### Requirement: 附件上传端点（multipart/form-data）
`dc-v8.21` API profile SHALL 提供 `addAttachments` 方法，使用 `multipart/form-data`（`file` 字段）与请求头 `X-Atlassian-Token: no-check` 调用 `POST /rest/api/2/issue/{key}/attachments`，将响应数组按 `normalizeAttachment`（含 `content` 绝对化）归一化为 `Attachment[]`；HTTP 客户端 MUST 支持原始 `FormData` 请求体而不覆写 `Content-Type`，并将 HTTP `413` 映射为 `validation` 错误。

#### Scenario: 成功上传单个或多个附件
- **WHEN** profile 调用 `addAttachments` 传入一个或多个已准备的附件字节流
- **THEN** 请求使用 `POST /rest/api/2/issue/{key}/attachments`、携带 `Authorization: Bearer <token>` 与 `X-Atlassian-Token: no-check`，`body` 为 `FormData`，响应归一化为含完整绝对 `content` URL 的 `Attachment[]`

#### Scenario: Jira 返回 413 附件过大
- **WHEN** Jira 服务器因单文件超过服务端限制返回 HTTP `413`
- **THEN** HTTP 客户端将其归一化为 `code: 'validation'` 且 `detail.status === 413` 的 `JiraBridgeError`

#### Scenario: 查询与删除附件端点
- **WHEN** profile 调用 `listAttachments(key)` 或 `deleteAttachment(attachmentId)`
- **THEN** 分别调用 `GET /rest/api/2/issue/{key}?fields=attachment` 返回归一化 `Attachment[]`，以及 `DELETE /rest/api/2/attachment/{id}`（期望 `204 No Content`）
