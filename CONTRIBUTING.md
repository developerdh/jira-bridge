# 贡献指南

本仓库是面向 Jira Data Center（REST API v2）的 Agent 无关能力层，包含 `@jira-bridge/core` 与 `@jira-bridge/mcp-server` 两个独立包。欢迎提交 Issue 与 PR。

## 环境

- Node.js ≥ 22.0.0
- pnpm ≥ 10（建议开启 `corepack enable`，版本以 `package.json` 的 `packageManager` 为准）

```sh
pnpm install
```

## 常用命令

| 命令 | 作用 |
|---|---|
| `pnpm verify:all` | 全仓校验（`typecheck` + `build` + `check:boundary` + `test`） |
| `pnpm verify:core` | 仅校验 `@jira-bridge/core`（含边界检查与单测） |
| `pnpm build` | 构建所有子包（`core` 构建时会同步复制随包契约文件） |
| `pnpm typecheck` | 全仓 TypeScript 类型检查 |
| `pnpm check:boundary` | 依赖方向与边界约束检查（确保 core 不引入任何壳概念或壳依赖） |
| `pnpm test` | vitest 全量单测 |

提交 PR 前请确保本地跑通 `pnpm verify:all`。

## 工程结构

```
packages/
├─ core/             # @jira-bridge/core：Jira REST 客户端、DTO 归一化、17 工具、Ports 与安全脱敏
└─ mcp-server/       # @jira-bridge/mcp-server：Streamable HTTP MCP 服务端、会话与两层鉴权
scripts/             # 依赖边界检查（check-boundary.mjs）与 prepack 契约同步脚本
docs/
├─ shared/           # 跨仓权威设计基线与 C-01~C-15 硬约束
├─ core-contract.md  # @jira-bridge/core 对外契约（随包发布）
├─ core-design.md    # core 内部实现设计
└─ mcp-design.md     # mcp-server 传输层与鉴权设计
openspec/            # 能力规格与变更清单
```

## 硬约束提醒

- `@jira-bridge/core` 必须保持 Agent 无关、零运行期外部依赖，不得出现 dsh、工作区绑定或特定壳的概念（`pnpm check:boundary` 强制校验）。
- 修改对外 DTO、工具 Schema、错误码或数值上限时，必须同步更新 `docs/core-contract.md`；`prepack-core.mjs` 会在打包时将其与 `docs/shared/07-config-and-constraints.md` 复制到 `packages/core` 根目录随包发布。

## 提交信息

采用 Conventional Commits，标题建议使用中文描述：

```
feat(core): 支持 Sprint 自定义字段友好归一化
fix(mcp): 活动会话满员时返回 HTTP 503 与 JSON-RPC -32000
docs: 补充 mcp-server 非回环模式鉴权示例
```

- 一个提交只做一件事；重构与行为变更分开；
- 不要提交构建产物（`dist/`、`*.tgz`）与真实 PAT / 内网 Jira 地址。

## PR 流程

1. 从 `main` 切分支（`feat/xxx`、`fix/xxx`、`docs/xxx`）；
2. 保证 `pnpm verify:all` 全部通过；
3. 按 PR 模板写清改动内容、动机、影响面与是否影响对外契约；
4. 若改动对外契约，同步更新 `docs/core-contract.md` 与 `CHANGELOG.md`。

## 版本与发布（维护者）

发布遵循**先 core、后 mcp-server、再通知下游壳**的顺序：

1. 更新 `CHANGELOG.md`（将 `[Unreleased]` 归档为 `## [x.y.z] - YYYY-MM-DD`）；
2. 同步更新 `packages/core/package.json`（及需要同步发版的 `packages/mcp-server/package.json`）的版本号；
3. 运行 `pnpm verify:all`，确认 `packages/core` 根目录的 `core-contract.md` 与 `07-config-and-constraints.md` 已由 `prepack-core.mjs` 更新，两个子包均含 `LICENSE`、`README.md` 且 `publishConfig.access` 为 `public`；
4. 提交发布变更、打 tag 并推送；确认发布账号具备 `@jira-bridge` scope 权限后，在 `packages/core` 执行 `pnpm publish --access public`，再在 `packages/mcp-server` 执行 `pnpm publish --access public`（`pnpm publish` 会将 `workspace:0.1.1` 重写为精确版本 `0.1.1`）；
5. 最后在下游 `dsh-jira-panel` 执行 `pnpm install --lockfile-only` 刷新锁文件、运行 `pnpm verify` 并发布插件。
