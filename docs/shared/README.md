# 权威设计基线

本目录是跨仓**权威规划基线**：定位、决策、总体架构、配置归属与不可违背约束。除非规划本身变更，否则不修改；实现设计、环境前置、联调方式归各仓自管，过程性文档不入库。

跨仓引用以 `D-xx` 为唯一稳定锚点，随 `@jira-bridge/core` 包版本对齐；各壳仓不复制正文。

## 目录结构

```
jira-bridge/                             ← 独立 git
├─ README.md、AGENTS.md
├─ docs/
│  ├─ shared/                            权威基线（本目录）
│  │  ├─ README.md                       本文件：落档规划与阅读入口
│  │  ├─ 01-charter.md                   项目定位、两项目划分、范围与非目标
│  │  ├─ 02-decisions.md                 决策台账（D-01~D-25）
│  │  ├─ 03-architecture.md              总体架构、依赖方向与核心链路
│  │  ├─ 07-config-and-constraints.md    配置字段归属、不可违背约束
│  │  └─ architecture.html               HTML 架构图
│  ├─ core-design.md                     core 实现设计与接口契约
│  ├─ mcp-design.md                      MCP 实现设计与接口契约
│  ├─ environment.md                     环境前置、验证入口、跨仓依赖与联调
│  └─ reference-facts.md                 Jira API / MCP 规范事实
└─ openspec/                             能力契约与变更工作区

dsh-jira-panel/                          ← 独立 git
├─ README.md、AGENTS.md
├─ docs/{design.md, environment.md}
└─ openspec/                             能力契约与变更工作区
```

## 阅读顺序

1. `01-charter.md` → 两项目边界与约定
2. `02-decisions.md` → 全部已定决策，避免重开已关闭议题
3. `architecture.html` + `03-architecture.md` → 整体心智模型
4. `07-config-and-constraints.md` → 硬约束与配置归属
5. 按职责阅读各仓 `docs/` 实现设计；能力契约见各仓 `openspec/`：未归档变更在 `openspec/changes/`，已归档能力在 `openspec/specs/`，具体清单由 OpenSpec CLI 查询；事实依据查 `jira-bridge/docs/reference-facts.md`

## 编写约定

- 决策以 `shared/02-decisions.md` 为唯一裁决来源；其它文档只引用 `D-xx`，不另立结论。
- `D-xx` 为跨仓唯一稳定锚点，编号永不复用、结论不改写；变更只追加新编号。
- 已随版本发布的文档路径不做静默重命名或移动；core 包发布时附带 `docs/shared/02-decisions.md`。
- 事实与决策分离，不记录讨论过程、返工记录、临时方案或未采纳候选。
- 配置字段必须标注所属项目；core 不持有任何配置文件或配置项。
- 使用相对路径与项目/仓库名，不出现本机绝对路径；正常文档不含其它项目的说明。
- 跨仓锚点校验在 CI 中只输出警告、不使构建失败（见两仓 `AGENTS.md`）。
