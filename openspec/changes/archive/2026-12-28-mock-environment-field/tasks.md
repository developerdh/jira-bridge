# Tasks

## 1. 核心 Mock 脱敏实现与导出

- [x] 1.1 在 `packages/core/src/security/redactor.ts` 中新增 `mockEnvironmentText(input, opts?)`（按设计实现全角归一化、高置信度密钥全屏蔽、URL `lastIndexOf('@')` 与 CJK/逗号边界、IPv4/IPv6 与空格拆分、无回溯域名正则、标签/斜杠对及安全白名单兜底、`maskKeepEnds` 固定 `***` 与 `< 5` 全屏蔽、占位符防二次打码）。
- [x] 1.2 在 `redactToolValue` 中增加 `environment` 字段识别（覆盖顶层 `Issue.environment` 与自描述 `Issue.fields.environment` 对象 `{ id: 'environment', value }`），并在 `packages/core/src/index.ts` 导出 `mockEnvironmentText`；确保 `pnpm check:boundary` 通过（零外部运行期依赖）。

## 2. 破坏性单测与性能压测

- [x] 2.1 在 `packages/core/test/` 新增单元测试，完整覆盖 20 组破坏性/边界用例（混合预发环境、Jira wiki 链接、安全斜杠词保留、中文括号紧贴、密码伪装白名单前缀、带关键词白名单密码、全角绕过、空格拆分 IP 与端口、`>= 6` 位纯数字、JDBC 与含 `@` 密码、IPv6、无协议域名/邮箱、JWT/云密钥、短串 `< 5` 全屏蔽、URL 编码密码、环境变量连接串）以及 ReDoS 压测（超长输入耗时 `< 50ms`）。

## 3. 契约文档与校验收口

- [x] 3.1 更新 `docs/core-contract.md` 中敏感信息脱敏章节，记录 `environment` 字段 Mock 规则与 3 类已知固有边界；运行 `pnpm verify:all` 全量通过（含 `prepack-core.mjs` 契约同步）。
