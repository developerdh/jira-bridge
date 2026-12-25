# 权威设计基线

本目录是跨仓**权威规划基线**：定位、总体架构、配置归属与不可违背约束。除非规划本身变更，否则不修改；实现设计、环境前置、联调方式归各仓自管，开发期讨论与决策演进记录不入库。

跨仓版本以壳 `package.json` 精确依赖的 `@jira-bridge/core` 版本为唯一锚点；随 `@jira-bridge/core` 同版本发布 `core-contract.md` 与 `07-config-and-constraints.md` 两份现行规范文件，各壳仓不复制正文（C-15）。

## 冲突裁决优先级

文档冲突时按以下顺序裁决，高优先级覆盖低优先级：

1. 随 `@jira-bridge/core` 同版本发布的对外契约 `core-contract.md`（DTO、工具 Schema、Ports、错误码、数值上限）
2. `shared/07-config-and-constraints.md` 的 `C-01`~`C-15` 硬约束与配置归属
3. 各仓 `openspec/` 能力规格（`openspec/specs/` 与未归档 `openspec/changes/`）
4. 各仓 `docs/` 实现设计与 `tasks.md`

## 目录结构

```
jira-bridge/                             ← 独立 git
├─ README.md、AGENTS.md
├─ docs/
│  ├─ shared/                            权威基线（本目录）
│  │  ├─ README.md                       本文件：落档规划、冲突优先级与阅读入口
│  │  ├─ 01-charter.md                   项目定位、仓库与包边界、范围与非目标
│  │  ├─ 03-architecture.md              总体架构、依赖方向与核心链路
│  │  ├─ 07-config-and-constraints.md    配置字段归属、不可违背约束（C-01~C-15）
│  │  └─ architecture.html               HTML 架构图
│  ├─ core-contract.md                   随 core 包发布的对外契约文件
│  ├─ core-design.md                     core 实现设计
│  ├─ mcp-design.md                      MCP 实现设计
│  ├─ environment.md                     环境前置、验证入口、跨仓依赖与联调
│  └─ reference-facts.md                 Jira API / MCP 规范事实
└─ openspec/                             能力规格与变更工作区

dsh-jira-panel/                          ← 独立 git
├─ README.md、AGENTS.md
├─ docs/{design.md, environment.md}
└─ openspec/                             能力规格与变更工作区
```

## 阅读顺序

1. `01-charter.md` → 两项目边界、仓库与包边界
2. `architecture.html` + `03-architecture.md` → 整体心智模型
3. `07-config-and-constraints.md` → 配置归属与 `C-01`~`C-15` 硬约束
4. `../core-contract.md` → `@jira-bridge/core` 对外契约（DTO、Ports、14 工具 Schema、错误码、数值上限）
5. 按职责阅读各仓 `openspec/` 能力规格与 `docs/` 实现设计；外部协议与 API 事实查 `../reference-facts.md`

## 编写约定

- 权威事实源为现行规格与契约，不维护开发期决策演进台账。
- 已随版本发布的文档路径不做静默重命名或移动；`core-contract.md` 与 `07-config-and-constraints.md` 两份规范文件经 prepack 随 `@jira-bridge/core` 同版本发布（C-15）。
- 壳对依赖版本与随包两份规范文件的 CI 校验只输出警告（exit 0），不使构建失败；依赖方向检查为硬约束（C-01）。
- 事实与规格分离，不记录讨论过程、返工记录、临时方案或未采纳候选。
- 配置字段必须标注所属项目；core 不持有任何配置文件或配置项。
- 使用相对路径与项目/仓库名，不出现本机绝对路径；跨仓版本以壳 `package.json` 精确依赖的 `@jira-bridge/core` 版本为准，不硬编码其它仓文档路径；正常文档不含其它项目的说明。
