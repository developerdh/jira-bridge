# jira-bridge 项目规则

## 项目边界

- 本仓含两个独立包：`@jira-bridge/core` 与选装 `@jira-bridge/mcp-server`；核心层零 dsh/agent 依赖（D-05、D-06）。
- 依赖方向严格 `壳 → core`，CI 依赖方向硬检查（C-01）；core 不出现工作区/分组/会话等壳概念，`requestScope` 为不透明值（C-02、D-29）。
- 文档分层：`docs/shared/` 为跨仓权威基线（非规划变更不改），`docs/core-contract.md` 为随包发布的对外契约，`docs/` 直属文件为本仓实现设计、环境前置与联调、API 事实；过程性文档不入库（D-25、D-27）。

## 决策与文档规则

- `docs/shared/02-decisions.md` 是全部已定决策的唯一裁决来源；其它文档只引用 `D-xx`，不另立结论。
- `D-xx` 为跨仓唯一稳定锚点：编号永不复用、原结论文字不改写；新增决策只追加新编号，并在「状态/替代说明」列标注被替代子句（D-26）。
- 文档冲突按 `docs/shared/README.md` 规定的优先级裁决。
- 已随版本发布的文档路径不做静默重命名或移动；prepack 将 `docs/core-contract.md`、`docs/shared/02-decisions.md`、`docs/shared/07-config-and-constraints.md` 复制到 `packages/core` 包根目录，随 `@jira-bridge/core` 同版本发布（D-27、D-60）。
- 不记录讨论过程、返工记录、临时方案或未采纳候选；使用相对路径与项目/仓库名，不出现本机绝对路径；跨仓引用以 `D-xx` 为锚点，版本以壳 `package.json` 精确依赖的 `@jira-bridge/core` 版本为准（D-60），不硬编码其它仓文档路径。
- 新增决策时追加台账编号，并同步更新受影响的设计文档、契约文件与 `architecture.html`。

## CI 校验语义

- 下游壳对契约版本与 `D-xx` 锚点的 CI 校验**只输出警告提醒，不使构建失败**（exit 0，D-27、C-15）。
- 依赖方向检查按 C-01 独立执行，为硬约束。
