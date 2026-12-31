## ADDED Requirements

### Requirement: 非回环服务器模式禁止本地文件路径上传
`@jira-bridge/mcp-server` 在非回环监听模式（`!config.isLoopback`）构造 `createJiraCore` 时 MUST 启用 `attachments.disallowLocalFilePaths: true`，拒绝任何携带 `filePath` 的附件上传请求并返回 `validation`，同时继续允许 `contentBase64` + `filename` 上传。

#### Scenario: 非回环服务器模式拒绝 filePath 附件上传
- **WHEN** 远程客户端向非回环 MCP 服务调用 `jira_issue_attachment`（`action: 'add'` 或省略）并传入 `filePath`
- **THEN** 服务端返回 `isError: true` 且错误码为 `validation`，不读取服务器本地磁盘且不向 Jira 发请求

#### Scenario: 非回环服务器模式允许 Base64 附件上传
- **WHEN** 远程客户端向非回环 MCP 服务调用 `jira_issue_attachment`（`action: 'add'` 或省略）并传入合法 `contentBase64` 与 `filename`
- **THEN** 服务端通过校验并完成附件上传，返回归一化 `Attachment[]`
