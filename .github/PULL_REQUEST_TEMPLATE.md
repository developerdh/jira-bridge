## 改动内容

<!-- 一句话说明这个 PR 做了什么 -->

## 动机

<!-- 解决什么问题；关联 Issue 请写 Closes #123 -->

## 影响面

- [ ] `@jira-bridge/core`（REST 客户端 / DTO / 17 工具 / Ports）
- [ ] `@jira-bridge/mcp-server`（Streamable HTTP / 会话 / 鉴权 / CORS）
- [ ] 对外契约（`docs/core-contract.md` / `docs/shared/07-config-and-constraints.md`）
- [ ] 文档（`docs/*`、README、CHANGELOG）
- [ ] 纯重构 / 注释（无行为变化）

## 验证方式

```sh
pnpm verify:all
```

## 契约与兼容性

<!-- 是否涉及对外 DTO / Schema / 错误码变更；是否需要同步升级下游 dsh-jira-panel -->

无 / 说明：
