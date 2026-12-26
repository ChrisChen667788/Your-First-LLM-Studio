# Competitive Review / 竞品复查

Review date / 复查日期: **2026-10-26**, Asia/Shanghai. Baseline / 基线: [October 12 review](./competitive-review-2026-10-12.md). Scope / 范围: 10 products and 8 model/Agent providers, first-party sources only / 10 个产品、8 个模型/Agent 供应商，仅第一方来源。

Repository / 仓库: local `main`, HEAD `3907d7b`, inherited uncommitted source through `v6.6.4` preserved; public version `1.5.1`, 405 typed milestones. This is local research and acceptance planning, not implementation of the vendor features, a release, or vendor-account acceptance. / 保留既有未提交源码至 v6.6.4；公开版本 1.5.1，类型化列车 405 项。本轮仅本地研究及验收规划，不冒充厂商能力接入、发布或账号验收。

## Official Delta / 官方变化

Dates are vendor release-note dates, not Studio implementation dates. Undated catalog observations do not establish launch dates. Stable releases can contain explicitly beta/preview features. "Unchanged" is bounded to the cited material, not every vendor channel. / 日期为厂商发布记录日期，不是本项目实现日期；目录观察不证明发布日期，稳定版本内仍可能含 beta/preview 能力。“无变化”仅限引用材料，非全渠道穷尽结论。

| Source / 来源 | Verified observation / 核实观察 | State and Studio impact / 状态及本项目影响 |
| --- | --- | --- |
| LM Studio | [Bionic 1.1.9](https://lmstudio.ai/changelog/bionic-v1.1.9), Oct 21: on-demand MCP discovery, skill context across retries/forks, runtime compatibility and transfer recovery. / 10 月 21 日：按需发现工具、重试/分支 Skill 上下文、运行时兼容及传输恢复。 | Released app features; [Splash](https://lmstudio.ai/blog/splash-engine) remains experimental. Adopt discovery/provenance criteria, not an engine performance claim. / 应用能力已发布，Splash 仍实验性；借鉴发现/来源验收，不宣称引擎性能。 |
| Ollama | [0.40.11](https://github.com/ollama/ollama/releases/tag/v0.40.11), Oct 24: macOS speech generation and decision models. / 10 月 24 日：macOS 语音生成及决策模型。 | Stable release; distinct workloads, not chat parity. Keep earlier engine/migration acceptance, defer voice/decision expansion. / 稳定版；不同于聊天，保留引擎/迁移验收，暂不扩展语音或决策产品面。 |
| Open WebUI | [0.12.4](https://github.com/open-webui/open-webui/releases/tag/v0.12.4), Oct 25: opt-in lazy skills, visible compaction progress/errors; UI visibility does not disable capabilities. / 10 月 25 日：按需 Skill 默认关闭，压缩进度/错误可见；隐藏 UI 不禁用能力。 | Stable release. Require explicit discovery and data-layer authorization; do not copy visibility switches as security. / 稳定版；要求显式发现与数据层授权，不把可见性开关当权限。 |
| Jan | [0.8.7](https://github.com/janhq/jan/releases/tag/v0.8.7), Oct 20: Stop covers running tools/approval waits; shell-off removes exposure; bounded fetch/image policies. / 10 月 20 日：停止覆盖运行工具/待审批，关闭 shell 即不暴露工具，并限制抓取与图像。 | Released controls, not Studio process-termination proof. Prioritize whole-turn cancellation over additional subagent breadth. / 已发布控制不证明本项目能终止子进程；优先完整取消。 |
| AnythingLLM | [1.18.0](https://github.com/Mintplex-Labs/anything-llm/releases/tag/v1.18.0), Oct 13: required tool parameters, configured retries, no attachment-history re-expansion for raw prompts, browser-origin allowlists. / 10 月 13 日：必填工具参数、配置重试、避免重复展开附件、浏览器源白名单。 | Stable. Extend admission/replay tests without retrying committed tools or treating an origin allowlist as URL/DNS protection. / 稳定版；补准入/回放验收，不重试已提交工具，不混淆 origin 与 URL/DNS 策略。 |
| Dify | [1.18.0](https://github.com/langgenius/dify/releases/tag/1.18.0), Oct 23: `.ifpkg` resource remapping and nested-workflow pause/resume/stop. / 10 月 23 日：资源包引用重映射及子工作流暂停/恢复/停止。 | Agent Knowledge Base is opt-in beta with separate services; cloud availability is forthcoming. Nested usage can be approximate. Coupled runtime upgrades are not drop-in Studio changes. / 知识库为独立服务的可选 beta，云端仍待上线；嵌套用量可能近似，不能直接套用升级。 |
| Cherry Studio | [2.1.7](https://github.com/CherryHQ/cherry-studio/releases/tag/v2.1.7), Oct 19: Gemini 4 Argon thinking/continuation, local speech and persistent browser tooling. / 10 月 19 日：Argon 思考/续写、本地语音及持久浏览器工具。 | Stable client integration does not establish our native transport, account access or browser isolation. / 客户端稳定接入不代表本项目原生传输、账号或浏览器隔离已验收。 |
| LLaMA-Factory | [0.9.5](https://github.com/hiyouga/LlamaFactory/releases/tag/v0.9.5) remains the selected stable reference. / 所选稳定引用仍为 0.9.5。 | No newly verified Studio worker or reason to promote federation. / 没有新 worker 验收，不提升联合执行状态。 |
| ModelScope SWIFT | [4.6.0](https://github.com/modelscope/ms-swift/releases/tag/v4.6.0), Oct 13: JEV decision-task recipes/conversion, DeepSeek V4.1 Flash and GLM-5.3-Flash weight support. / 10 月 13 日：决策任务训练/转换及新权重适配。 | Stable backend release; task type/dependency pins need independent worker receipts. Weight support is not a hosted GLM API vision claim. / 后端稳定发布；须独立 worker 与任务/依赖固定，不把权重支持当 API 视觉权益。 |
| LocalAI | [4.12.1](https://github.com/mudler/LocalAI/releases/tag/v4.12.1), Oct 23, security-only: validate URL redirects, reject CGNAT/zero ranges, connect to the validated address. / 10 月 23 日安全修复：逐跳校验、拒绝 CGNAT/零地址段、连接绑定已校验地址。 | Stable security patch. Add a separate URL-ingestion audit; our inference redirect refusal is narrower. No exploit or remediation claimed here. / 稳定安全补丁；补独立 URL 摄取审计，本项目推理重定向拒绝范围更窄，本轮未复现利用或修复。 |
| OpenAI | [Changelog](https://developers.openai.com/api/docs/changelog): Oct 22 Decisions GA for Luna; Oct 20 Responses 12-hour cache with higher write price. / 10 月 22 日决策接口 GA，20 日新增 12 小时缓存及不同写入价格。 | Separate APIs and billing semantics, not ordinary chat or realized savings. [Catalog](https://developers.openai.com/api/docs/models) defaults remain untouched. / 接口/计费独立，不等于聊天或实际节省，不修改默认型号。 |
| Anthropic | [API migration](https://platform.claude.com/docs/en/api/migration-2026-10-21): new version rejects sampling fields; older version remains available. / 新 API 版本拒绝采样字段，旧版本仍可用。 | SDK major, header, request and replay must migrate together. Studio pins `2023-06-01`, so no forced upgrade/retirement inferred. [Managed features](https://platform.claude.com/docs/en/release-notes/overview) retain per-feature GA/beta labels. / SDK/header/请求/回放需联合验收，保留现有固定版本，托管功能逐项区分 GA/beta。 |
| Google | [Gemini 4 Argon](https://ai.google.dev/gemini-api/docs/models/gemini-4-argon), page updated Oct 14: stable, unified budget, opt-in long decode, implicit-only cache, no Live API. / 10 月 14 日页面：稳定版、统一预算、可选长输出、仅隐式缓存、无 Live。 | Default synchronous output is not 1M; computer use is preview. Other model transport/access states do not transfer to Argon. / 默认同步输出不是百万 token；电脑操作仍预览，其他型号能力不能迁移套用。 |
| Qwen | [Qwen Code 0.26.1](https://github.com/QwenLM/qwen-code/releases/tag/v0.26.1), Oct 24: idle-only compaction, durable recovery, opt-in owner-only daemon token persistence. / 10 月 24 日：空闲压缩、持久恢复及显式开启的私有令牌持久化。 | Stable CLI, not uniform stability for SDK/desktop/nightly or earlier experimental hosted execution. / CLI 稳定不等于其他分发面或实验性托管能力稳定。 |
| DeepSeek | [Updates](https://api-docs.deepseek.com/updates/?release=deepseek-coder), Oct 17: authenticated [search/fetch API](https://api-docs.deepseek.com/guides/search/). / 10 月 17 日新增鉴权搜索/抓取接口。 | Not model function declarations or local corpus retrieval; require cost/data/citation policy. Model lifecycle observations unchanged. / 非模型函数声明或本地检索，需费用、数据及引用策略；型号生命周期观察不变。 |
| MiniMax | [Oct 19 release](https://platform.minimax.io/docs/release-notes/models) introduces M3.1 Flash without the Preview suffix; the watchlist now uses that ID. [Native reference](https://platform.minimax.io/docs/api-reference/text-anthropic-api) requires thinking, ignores sampling and excludes `service_tier` for it. / 10 月 19 日发布正式型号，观察名单改用正式 ID，不推断预览已退役；强制思考、忽略采样、不支持服务档字段。 | The current protocol list names M3.1/M3; M2.x rows elsewhere are inconsistent. Do not infer global retirement, retain old Preview plan limits for the stable ID, or silently migrate existing contracts. / 当前协议列表与旧参数行不一致；不推断全面退役、不套用预览套餐限制、不静默迁移。 |
| Kimi | [Catalog](https://platform.kimi.com/docs/models) adds K3.1 Pro/highspeed. K2 closes to new registrations Oct 31, existing users unaffected; end-December retirement is planned. / 新增 K3.1；K2 将限新用户，已有用户不受影响，计划年底下线。 | Not effective retirement on Oct 26. [Weight availability by Nov 4](https://platform.kimi.com/docs/guide/kimi-k3-1-pro-quickstart) is a plan, not proof of current download. No automatic paid/default migration. / 今日非已退役，11 月 4 日前开放权重属计划，不是已可下载证明，不自动迁移。 |
| Zhipu GLM | [GLM-5.3](https://docs.bigmodel.cn/cn/guide/models/text/glm-5.3) remains text-only with required thinking and account-dependent protocol access. / 文本模态、强制思考及账号相关协议限制不变。 | No new hosted vision entitlement established by SWIFT's Flash weight support. / SWIFT Flash 权重适配不证明托管 API 视觉权益。 |

Intermediate releases also matter / 中间版本补查：

- Ollama [0.40.7](https://github.com/ollama/ollama/releases/tag/v0.40.7) repairs reasoning/tool event ordering and propagates client disconnect to remote execution; [0.40.9](https://github.com/ollama/ollama/releases/tag/v0.40.9) exposes generation errors after partial streams. These reinforce existing cancellation/SSE acceptance, not proof of Studio runtime parity. / 修复事件顺序、远端断连取消及部分输出后的错误传播；加强既有验收，不构成本项目运行时对齐证明。
- Open WebUI [0.12.1](https://github.com/open-webui/open-webui/releases/tag/v0.12.1) adds permission-reviewed external channel apps and portable `.skill` archives. Resource remapping and actor permissions fit existing v3.9.3 ownership; a new channel-app ecosystem is deferred. / 外部应用权限及 Skill 归档纳入既有资源权限验收，不新增通道生态。
- LocalAI [4.12.0](https://github.com/mudler/LocalAI/releases/tag/v4.12.0) adds account-scoped history, remote MCP client credentials, persistent Qdrant and explicit prompt-cache controls. Voice/motion/decision breadth is deferred; its proposed add-on split is still a plan. No hardware, credential or cache result is reproduced here. / 账号历史、MCP 凭据、持久向量及缓存控制属厂商能力；语音/动作/决策扩展暂缓，插件拆分仍属计划，本轮无对应实测。

Google's [3.1 Pro guide](https://ai.google.dev/gemini-api/docs/models/gemini-3.1-pro-preview) still labels that separate ID preview; Argon's stable label does not promote it. / 3.1 Pro 独立型号仍标为预览，不因 Argon 稳定而升级状态。

## Repository Reconciliation / 仓库核对

| Actual implementation / 真实实现 | Evidence and remaining boundary / 证据与边界 |
| --- | --- |
| [Registry](../features/competitive/source-registry.ts), [`/api/competitive/registry`](../app/api/competitive/registry/route.ts), [review tests](../tests/competitive-review.test.ts) | 18 dated built-in seeds; digests describe curated claims, not raw fetched pages. GET is read-only; existing persisted operator records are not overwritten or redated. Content refresh cannot auto-accept claims. / 18 条带日期种子，摘要为整理声明而非抓取页面；GET 只读，保留操作员记录，抓取不自动评审。 |
| [Model lifecycle](../lib/agent/provider-model-lifecycle.ts), [request policy](../lib/agent/provider-request-policy.ts), [`/api/providers/capabilities`](../app/api/providers/capabilities/route.ts) | New Argon/M3.1/K3.1 identities remain unreviewed, with no defaults changed. **Unreviewed is not a universal dispatch prohibition**: custom text/tool paths can still dispatch unless a specific admission rule rejects them. No live compatibility or entitlement established. / 新 ID 未评审，不改默认值；未评审不等于全局禁止执行，自定义文本/工具路径仍可能发送，账号和兼容性未经实测。 |
| [Provider dispatch](../lib/agent/providers.ts), [response transport](../lib/agent/provider-response.ts), [protocol tests](../tests/agent-protocol-lifecycle.test.ts), [response tests](../tests/v6.6-provider-response-lifecycle.test.ts) | Current native header is `2023-06-01`; sampling can still be sent. Mocked actual dispatch now checks that pair. Existing no-redirect/deadline/byte/SSE/no-repeat controls remain implemented. Signal checks around tools do not terminate running subprocesses or settle approval waits. / 保留旧 header 与可选采样，并验证实际分发构造；已有传输保护保留，工具前后检查不等于子进程终止或审批收敛。 |
| [Model acquisition](../features/models/model-acquisition.ts), [`/api/models/acquisitions`](../app/api/models/acquisitions/route.ts) | Artifact URL normalization checks HTTP(S); fetch follows redirects and curl uses `--location`. Reviewed path has no per-hop address/DNS binding policy. This is a **source-review gap**, not an exploit test or a completed fix; configured local inference must remain a separate policy class. / 下载路径仅检查协议，fetch/curl 跟随重定向，未见逐跳地址及 DNS 连接绑定；属源码审计缺口，非利用实测或修复，不能误禁配置的本地推理。 |
| [Replay](../features/agent/replay-validation.ts), [cache attribution](../features/agent/interaction-cache.ts), [usage](../lib/agent/usage.ts) | Atomic exchanges and original signed blocks, soft local budgets and native/local usage separation exist. No provider-native in-loop summary, durable account/prefix binding, visible compaction lifecycle or 12-hour invoice reconciliation established. / 已有原子回放、签名保真、软预算及原生/本地用量区分；不代表原生压缩、持久账号绑定、压缩状态或账单对齐。 |
| [Workflow executors](../features/workflows/node-executor-registry.ts), [reducer](../features/workflows/execution-reducer.ts), [workflow API](../app/api/workflows/route.ts), [closure tests](../tests/workflow-execution-closure.test.ts) | Typed model/tool/retrieval executors and replay-safe/manual-review recovery exist. Not evidence of Dify `.ifpkg` compatibility, nested child-graph cancellation or exact nested billing. / 已有类型化执行与恢复边界，不等于 Dify 包兼容、子图取消或精确嵌套计费。 |
| [Parser/index](../lib/agent/knowledge-index.ts), [enterprise retrieval](../features/retrieval/enterprise-service.ts) | Text/CSV transactions/local hash vectors and configured remote embedding/rerank HTTP ports exist. Do not claim all embedding support is missing. External search cost/provenance, XLSX fidelity and shared knowledge/tenant acceptance remain open. / 本地索引及配置式远程嵌入/重排端口已存在；缺口是外部搜索治理、额外解析及多租户验收，而非完全没有远程接口。 |
| [Training plan](../features/finetune/training-execution-plan.ts), [backend capabilities](../features/finetune/training-capabilities.ts), [`/api/finetune/training-execution-plan`](../app/api/finetune/training-execution-plan/route.ts) | Model/parameter preflight and local worker pins exist; LLaMA-Factory/SWIFT stay preview-only. Decision task type/inference/export needs a distinct contract; exact MLX optimizer/cursor resume is unsupported. / 已有预检与本地固定，联合后端仅预览；决策任务需独立契约，精确 MLX 续训仍不支持。 |
| [Skill grants](../features/extensions/permission-grants.ts), [team policy](../features/governance/team-studio-marketplace.ts), [artifact verification](../features/artifacts/provenance-gate.ts) | Workspace/revocation policy and configured-key cryptographic signatures exist, not merely schema checks. They do not prove lazy executable skill isolation, portable resource remapping, MFA or Sigstore/OCI acceptance. / 工作区授权、撤销及真实公钥验签已实现，不只是结构检查；仍不证明可执行 Skill 隔离、资源重映射、MFA 或 OCI 验收。 |

The [October 8 release evidence](./release-evidence/v6.6.0-v6.6.4-provider-response-lifecycle-2026-10-08.md) and [October 12 validation](./competitive-review-2026-10-12.md) remain historical. Current checks below do not turn those records into fresh live-provider, browser or production receipts. / 历史验证不改日期，下列本地复测不冒充新的厂商、浏览器或生产回执。

## Roadmap Impact / 路线图影响

Only eight existing `nextSlice` values in the [typed train](../features/experiments/release-train.ts) change. Objectives, acceptance history, status and numbering do not. / 仅修改八项既有后续说明，不修改目标、历史验收、状态或编号。

| Priority / 优先级 | Existing owner / 既有任务 | Planned acceptance / 计划验收 |
| --- | --- | --- |
| P0 | v3.8.1 | API/SDK/header/request compatibility, MiniMax-specific controls and dated Kimi migration eligibility. / 协议版本组合、具体型号约束及有日期的账号迁移准入。 |
| P0 | v3.8.3 | Stop running tools/approval waits and nested execution without repeating committed effects; validate tool arguments/retries/replay. / 整轮及子执行停止，不重放副作用，验证参数/重试/回放。 |
| P0 | v3.8.4 | Observable atomic compaction, durable recovery and separate native cache write/accounting. / 可观察原子压缩、持久恢复及独立缓存写入核算。 |
| P0 | v3.8.6 | Per-hop URL policy, non-public ranges, DNS/connection binding and fetch/curl parity. / 逐跳 URL、非公网地址、DNS/连接绑定及双路径一致性。 |
| P1 | v3.8.7 | Unified token budgets, opt-in decode, explicit unsupported modalities and native media lineage. / 统一预算、可选长输出、明确不支持项及原生媒体来源。 |
| P1 | v3.9.0 | Preserve parser/embedding acceptance; govern authenticated search, cost, origins and citations; beta knowledge remains gated. / 保留解析/嵌入验收，补搜索费用、源及引用治理，beta 知识能力仍设门禁。 |
| P1 | v3.9.2 | Distinct decision-task recipes with pinned worker/backend parity; no worker promotion. / 决策任务独立契约及固定版本对齐，不放行 worker。 |
| P1 | v3.9.3 | Opt-in lazy discovery, portable resource remapping, data-layer permissions and honest nested usage. / 显式发现、资源重映射、数据权限及近似用量标注。 |

`v3.8.8`/`v3.8.9` retain their October 12 migration/runtime follow-ups: a newer vendor tag alone does not justify rewriting an unchanged decision. New model IDs only update the source watchlist, not runtime lifecycle records. / 迁移及运行时计划保留原日期，不能仅为版本号刷新而改决策；观察目录不改变运行生命周期契约。

## Rejected Ideas / 未采纳方案

- Blindly bumping Anthropic headers/SDKs, changing paid defaults/tiers, or treating catalog omission/future restrictions as retirement today. / 不单独升级协议、不换付费默认值，不把目录省略或未来限制当已退役。
- Copying voice, browser computer use, decision APIs or hosted sandboxes ahead of current safety and execution contracts. Decision-task assessment is planned, not implementation. / 不抢先扩展语音、电脑操作、决策 API 或托管沙箱；训练任务评估仍为计划。
- Equating UI hiding with authorization, an origin allowlist with DNS safety, inference redirects with all downloads, or source inspection with exploit validation. / 不混淆可见性与权限、origin 与 DNS、推理与下载，也不把代码审查说成利用验证。
- Calling beta knowledge services GA, approximate nested usage exact billing, new weights hosted API entitlement, or vendor scores/prices Studio performance/savings. / 不提升 beta、近似计费、权重权益或厂商指标的证据等级。
- Installing vendor dependencies, running paid inference/training, overwriting operator reviews or inherited edits, creating release numbers, committing or publishing. / 不安装依赖、不调用付费模型/训练、不覆盖既有工作、不加版本、不提交发布。

## Coverage Limits / 覆盖限制

Official public pages were read, not authenticated vendor accounts. DeepSeek's first-party query URL was used for the update page; no search request was executed. A direct GLM-5.3-Flash API guide could not be retrieved and official-domain search did not establish one; therefore the weight recipe is not promoted to API support. No exhaustive SDK/dependency/CVE audit, live DNS-rebinding test or deployed multi-user acceptance was performed. / 读取公开官方页，未登录供应商账号或执行搜索接口；未取得 GLM Flash API 指南，不据权重资料推断 API。未进行完整依赖/CVE、DNS 利用或部署多用户审计。

## Validation / 验证

Executed locally with Node **22.22.2**; no historical result is reused as a current pass. / 使用 Node 22.22.2 本地执行，不复用历史通过结果。

| Check / 检查 | Result / 结果 | Boundary / 边界 |
| --- | --- | --- |
| Focused changed-contract tests | **61 passed, 0 failed / 61 项通过** | Source seeds, planned criteria, dispatch header/sampling and replay; not vendor-account acceptance. / 种子、计划、分发构造及回放，非账号验收。 |
| `npm test` | **425 passed, 0 failed / 425 项通过** | Current dirty checkout, not public release. / 当前工作区，非已发布代码。 |
| `npm run typecheck:changed` | **Seven partitions passed / 七分区通过** | core-agent, core-finetune, core-scripts, agent-api, agent-ui, admin, app; includes inherited changes. / 包含既有改动。 |
| `npm run lint`, targeted ESLint | **Passed / 通过** | Hygiene: 1,139 files; ESLint: registry/train and both changed tests. Not full-repository ESLint or a security audit. / 规范检查 1,139 个文件，局部 ESLint 覆盖两个类型化模块及两个测试，非全仓 ESLint 或安全审计。 |
| `git diff --check`, local report links | **Passed / 通过** | Whitespace and local reference checks; no star chart restored. / 空白及本地链接检查通过，未恢复 stars 图。 |

Local logs / 本地日志: `output/competitive-review-2026-10-26/`. No new production build, browser/full HTTP smoke, vendor inference, real training, runtime upgrade or external receipts are claimed. / 不宣称本轮有生产构建、浏览器/完整 HTTP、厂商推理、真实训练、升级或外部回执。

Delivery / 交付: requested document surfaces and typed seeds/train prepared **locally for review only**. No commit, GitHub/ModelScope push or publication. Distribution / 分发 **HOLD**; production / 生产 **BLOCKED**. / 所需文档、来源及类型化列车仅本地供审阅，不提交、不推送发布，原生产门禁不变。
