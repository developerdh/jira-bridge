# jira-bridge 项目规则

## 项目边界

- 本仓含两个独立包：`@jira-bridge/core` 与选装 `@jira-bridge/mcp-server`；核心层零 dsh/agent 依赖（C-01）。
- 依赖方向严格 `壳 → core`，CI 依赖方向硬检查（C-01）；core 不出现工作区/分组/会话等壳概念，`requestScope` 为不透明值（C-02）。
- 文档分层：`docs/shared/` 为跨仓权威基线（定位、总体架构、配置归属与硬约束），`docs/core-contract.md` 为随包发布的对外契约，`openspec/` 为能力规格唯一事实源，`docs/` 直属文件为本仓实现设计、环境前置与联调、API 事实；过程性讨论与决策演进记录不入库、不随包发布。

## 规格与文档规则

- 权威事实源以最终确定的规格与契约为准，冲突按 `docs/shared/README.md` 规定的优先级裁决：`core-contract.md` > `07-config-and-constraints.md`（`C-xx`）> `openspec/` 能力规格 > 各仓 `docs/` 实现设计与 `tasks.md`。
- `C-xx` 硬约束编号保持稳定；不再维护决策台账或 `D-xx` 跨仓锚点。
- 已随版本发布的文档路径不做静默重命名或移动；prepack 将 `docs/core-contract.md` 与 `docs/shared/07-config-and-constraints.md` 两份现行规范文件复制到 `packages/core` 包根目录，随 `@jira-bridge/core` 同版本发布（C-15）。
- 不记录讨论过程、返工记录、临时方案或未采纳候选；使用相对路径与项目/仓库名，不出现本机绝对路径；跨仓版本以壳 `package.json` 精确依赖的 `@jira-bridge/core` 版本为准，不硬编码其它仓文档路径。
- 规格变更时同步更新受影响的 `openspec/` 规格、`docs/core-contract.md`、`docs/shared/07-config-and-constraints.md`、实现设计文档与 `architecture.html`。

## CI 校验语义

- 下游壳对 `@jira-bridge/core` 依赖版本与随包两份规范文件（`core-contract.md`、`07-config-and-constraints.md`）的 CI 校验**只输出警告提醒，不使构建失败**（exit 0，C-15）。
- 依赖方向检查按 C-01 独立执行，为硬约束。
