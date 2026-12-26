# First-Party Competitive Review / 官方来源竞品复查：2026-09-30

Reviewed: 2026-09-30 (Asia/Shanghai). Previous review:
[2026-09-14](./competitive-review-2026-09-14.md).
Scope: 10 products and 8 model/Agent providers; public official sources only.
Repository basis: local checkout at `a01e217`, including the existing uncommitted
`v6.0.0-v6.3.4` work. This is a local review, not a release or publication.

复查日期：2026-09-30（上海时间）；[上次复查](./competitive-review-2026-09-14.md)：
2026-09-14。范围：10 个产品和 8 个模型或 Agent 供应商，仅采用公开官方来源。
仓库基线为本地检出 `a01e217`，包含尚未提交的 `v6.0.0-v6.3.4` 工作。
本报告记录本地复查，不代表发布或对外同步。以下各节按英文原文、中文对照排列；
厂商表格中同一产品的两行对应同一项结论。

## Decision / 结论

Keep the evidence-driven, local-first model engineering position. The September
21 product-recovery batch already implements a bounded portion of the previous
follow-up. Do not schedule those source changes again. Focus next on exact-model
request compatibility, account-bound replay, runtime conformance and the real
connector/worker acceptance still missing. No additional numbered train is
created: public version `1.5.1`, 380 source milestones through `v6.3.4`, and
`evidence-needed` status remain unchanged. Distribution stays `HOLD`; production
stays `BLOCKED`.

保持以证据为依据、优先本地运行的模型工程产品定位。9 月 21 日的产品恢复批次
已实现上次后续计划中的部分有界源码能力，无需重复安排。下一步聚焦具体型号的请求兼容性、
与账户绑定的会话回放、运行时一致性，以及尚未完成的真实连接器和训练 worker 验收。
本次不新增版本序列：公开版本仍为 `1.5.1`，源码计划仍有 380 个里程碑，延伸至
`v6.3.4`；未取得证据的里程碑继续标记为 `evidence-needed`。分发状态维持
`HOLD`，生产状态维持 `BLOCKED`。

## Official Delta / 官方来源差异

Dates below describe the official release/event where available, not the review
date. A current catalog observation does not establish when a model launched.
"Stable" describes the cited vendor surface, never this repository's readiness.

下列日期在能够核实的情况下指厂商发布或事件日期，并非本次复查日期。当前目录中出现某个
型号，不能据此推断其发布日期。“稳定版”只描述所引厂商功能的状态，不代表本仓库
已完成验证或可用于生产。

| Product / 产品 | Official observation and status / 官方观察与状态 | Delta / decision / 差异与决策 |
| --- | --- | --- |
| LM Studio | Bionic [session introspection](https://lmstudio.ai/blog/introducing-introspection), Sep 17, is documented product functionality. [Splash](https://lmstudio.ai/blog/splash-engine), Sep 18, is an experimental backend with explicit Mac/OS/memory requirements. | Transcript recall is distinct from resumable provider state. Do not adopt the vendor's speed superlative or assume all Apple Silicon qualifies. |
| LM Studio（中文） | Bionic 的[会话追溯](https://lmstudio.ai/blog/introducing-introspection)于 9 月 17 日作为产品功能介绍；9 月 18 日的 [Splash](https://lmstudio.ai/blog/splash-engine) 属于实验性后端，且对 Mac 机型、系统和内存有明确要求。 | 跨会话查找记录与恢复供应商原生执行状态是两种能力；不采信未经本项目复现的速度宣传，也不推断所有 Apple Silicon 设备都适用。 |
| Ollama | Stable [v0.34.4](https://github.com/ollama/ollama/releases/tag/v0.34.4), Sep 23, improves thinking-model structured output. [v0.34.3](https://github.com/ollama/ollama/releases/tag/v0.34.3) exposes per-model thinking controls. The [release list](https://github.com/ollama/ollama/releases) marks v0.35.0, v0.35.1-rc0 and v0.40.0-rc0 prerelease. | Add thinking/schema conformance to runtime acceptance. Decision-model APIs and default-MLX changes remain preview references. Do not pick the largest version as stable. |
| Ollama（中文） | 9 月 23 日的稳定版 [v0.34.4](https://github.com/ollama/ollama/releases/tag/v0.34.4) 改进思考模型的结构化输出；[v0.34.3](https://github.com/ollama/ollama/releases/tag/v0.34.3) 提供按模型设置的思考控制。[发布列表](https://github.com/ollama/ollama/releases)将 v0.35.0、v0.35.1-rc0 和 v0.40.0-rc0 标为预发布。 | 将思考参数和输出 schema 一致性纳入运行时验收；决策模型 API 与默认 MLX 的变化仍只作预览参考，不按版本号大小直接判断稳定性。 |
| Open WebUI | Stable [v0.11.4](https://github.com/open-webui/open-webui/releases/tag/v0.11.4), Sep 21, adds terminal-scoped skill discovery and per-turn instruction loading. | Review skill provenance and workspace changes; automatic discovery is not permission to execute untrusted extensions. |
| Open WebUI（中文） | 9 月 21 日的稳定版 [v0.11.4](https://github.com/open-webui/open-webui/releases/tag/v0.11.4) 加入终端作用域的 Skill 发现与每轮指令加载。 | 后续需要核对 Skill 来源及工作区变更；自动发现不能直接赋予不可信扩展执行权限。 |
| Jan | Stable [v0.8.4](https://github.com/janhq/jan/releases/tag/v0.8.4), Jul 23, remains the newest listed release. | No new material delta from Sep 14; retain backend/keyring and downgrade-boundary reference. |
| Jan（中文） | 7 月 23 日的稳定版 [v0.8.4](https://github.com/janhq/jan/releases/tag/v0.8.4) 仍是已列出的最新版本。 | 相比 9 月 14 日没有新的实质变化；继续保留后端配置、系统钥匙串及降级边界的参考。 |
| AnythingLLM | Stable [v1.16.2](https://github.com/Mintplex-Labs/anything-llm/releases/tag/v1.16.2), Sep 22, preserves scraped structure/PDF boundaries and removes stale vectors on watched-document sync. | Existing CSV/index recovery is not web/PDF connector acceptance. Keep those remaining cases explicit. |
| AnythingLLM（中文） | 9 月 22 日的稳定版 [v1.16.2](https://github.com/Mintplex-Labs/anything-llm/releases/tag/v1.16.2) 更好地保留抓取内容的结构和 PDF 页面边界，并在被监控文档同步时清理过期向量。 | 本项目现有的 CSV/索引恢复能力不能替代网页和 PDF 连接器验收，需继续单列这些场景。 |
| Dify | Stable [1.17.1](https://github.com/langgenius/dify/releases/tag/1.17.1), Sep 10, remains the latest listed release. | No new material delta. Dataset-key and parser acceptance remain relevant; bundled Weaviate migration is not applicable to our dependencies. |
| Dify（中文） | 9 月 10 日的稳定版 [1.17.1](https://github.com/langgenius/dify/releases/tag/1.17.1) 仍是已列出的最新版本。 | 无新的实质变化；数据集密钥和解析器验收仍有参考价值，其随附的 Weaviate 升级要求不适用于本项目依赖。 |
| Cherry Studio | Desktop [v2.1.3](https://github.com/CherryHQ/cherry-studio/releases/tag/v2.1.3), Sep 24, adds identity-based LAN pairing and continuation/schema fixes. Sep 29 entries are remote-protocol/transport packages, not newer desktop versions. | Prioritize request/replay compatibility. Remote mobile control requires an independent identity/approval design, not a UI-only copy. |
| Cherry Studio（中文） | 9 月 24 日桌面版 [v2.1.3](https://github.com/CherryHQ/cherry-studio/releases/tag/v2.1.3) 加入基于身份的局域网配对，并修复续接及 schema 兼容问题；9 月 29 日的条目属于远程协议或传输包，不是新版桌面程序。 | 优先处理请求和回放兼容性；移动端远程控制需要单独设计身份校验与批准流程。 |
| LLaMA-Factory | Stable [v0.9.5](https://github.com/hiyouga/LlamaFactory/releases/tag/v0.9.5), May 30, remains the latest listed release. | No new release delta; model breadth does not prove our training adapter executed. |
| LLaMA-Factory（中文） | 5 月 30 日的稳定版 [v0.9.5](https://github.com/hiyouga/LlamaFactory/releases/tag/v0.9.5) 仍是已列出的最新版本。 | 无新版差异；其模型覆盖面不能证明本项目的训练适配器已实际运行。 |
| ModelScope SWIFT | Stable [v4.5.3](https://github.com/modelscope/ms-swift/releases/tag/v4.5.3), Sep 8, remains the latest listed release, including checkpoint and backend repairs. | Retain version-pinned worker parity gates; do not label recipe preview as supported execution. |
| ModelScope SWIFT（中文） | 9 月 8 日的稳定版 [v4.5.3](https://github.com/modelscope/ms-swift/releases/tag/v4.5.3) 仍是已列出的最新版本，包含检查点及后端修复。 | 继续要求固定版本的 worker 等效性验收；配方预览不能表述为已支持实际执行。 |
| LocalAI | Stable [v4.10.0](https://github.com/mudler/LocalAI/releases/tag/v4.10.0), Sep 17, adds fleet operations, private-source credentials and a benchmark CLI. | Reuse benchmark provenance, credential-redaction and drain/cancel acceptance ideas; vendor telemetry is not our measured throughput. |
| LocalAI（中文） | 9 月 17 日的稳定版 [v4.10.0](https://github.com/mudler/LocalAI/releases/tag/v4.10.0) 加入实例群管理、私有来源凭据及基准测试 CLI。 | 可借鉴基准测试来源记录、凭据脱敏与任务排空/取消的验收方法；厂商遥测不等于本项目实测吞吐量。 |
| OpenAI | The [current catalog](https://developers.openai.com/api/docs/models) highlights `gpt-6-astra`, `gpt-6.1-sol` and `gpt-6-luna`. [Agents API](https://developers.openai.com/api/docs/guides/agents-api/overview) examples still include beta SDK surfaces. | Update the watchlist, not paid defaults. Removing older IDs from this curated list is not a retirement decision; hosted-agent acceptance remains external. |
| OpenAI（中文） | [当前模型目录](https://developers.openai.com/api/docs/models)重点列出 `gpt-6-astra`、`gpt-6.1-sol` 和 `gpt-6-luna`；[Agents API](https://developers.openai.com/api/docs/guides/agents-api/overview) 示例仍包含 Beta SDK 接口。 | 更新观察清单，不自动改动付费默认模型；从精选列表移除旧 ID 不等于宣布其退役，托管 Agent 仍需外部验收。 |
| Anthropic | [Sep 22-28 changes](https://platform.claude.com/docs/en/release-notes/overview): Opus/Sonnet 5.5, model-specific thinking/tool restrictions, GA cache diagnostics, beta signed compaction/inline tools. Sonnet thinking replay includes account binding. | New request and replay tests are planned, not implemented by refreshing this catalog. [Lifecycle table](https://platform.claude.com/docs/en/about-claude/model-deprecations) still distinguishes active older models from retired ones. |
| Anthropic（中文） | [9 月 22—28 日更新](https://platform.claude.com/docs/en/release-notes/overview)涉及 Opus/Sonnet 5.5 的型号专属思考与工具约束、已正式可用的缓存诊断，以及仍处 Beta 的签名压缩和内联工具；Sonnet 的思考回放还受账户绑定约束。 | 新请求与回放测试仍是计划项，更新目录不代表已经实现；[型号生命周期表](https://platform.claude.com/docs/en/about-claude/model-deprecations)仍需区分可用旧型号和已退役型号。 |
| Google | Catalog adds audio references; [Gemini 3.8 Live](https://ai.google.dev/gemini-api/docs/models/gemini-3.8-live) is stable. [Managed agents](https://ai.google.dev/gemini-api/docs/agents) remain Public Preview; [custom-agent limitations](https://ai.google.dev/gemini-api/docs/custom-agents) include no version rollback or nested delegation. | Stable model != stable hosted harness. Do not expand into a voice UI or infer full multi-agent parity. |
| Google（中文） | 目录增加音频模型参考，[Gemini 3.8 Live](https://ai.google.dev/gemini-api/docs/models/gemini-3.8-live) 标记为稳定版；[托管 Agent](https://ai.google.dev/gemini-api/docs/agents)仍处公开预览，[自定义 Agent 限制](https://ai.google.dev/gemini-api/docs/custom-agents)包括不支持版本回滚和嵌套委派。 | 稳定型号不意味着托管执行框架也稳定；本轮不据此扩展语音界面或声称完整多 Agent 等效。 |
| Qwen | Stable CLI [v0.24.7](https://github.com/QwenLM/qwen-code/releases/tag/v0.24.7), Sep 29, includes workspace-bound sessions/replay, with private, gated and opt-in managed paths. [Qwen3.8-Flash-Next](https://huggingface.co/Qwen/Qwen3.8-Flash-Next) remains an experimental model preview. | Replace the nightly-only CLI reference with a mixed-stability entry. A CLI version or weight name is not a provider API alias. |
| Qwen（中文） | 9 月 29 日的稳定版 CLI [v0.24.7](https://github.com/QwenLM/qwen-code/releases/tag/v0.24.7) 包含工作区绑定的会话和回放；相关托管路径仍可能私有、受门禁或需主动开通。[Qwen3.8-Flash-Next](https://huggingface.co/Qwen/Qwen3.8-Flash-Next) 仍是实验性模型预览。 | 将过去仅关注 nightly 的条目改为混合稳定性记录；CLI 版本号和模型权重名称均不能当作供应商 API 别名。 |
| DeepSeek | [Official changelog](https://api-docs.deepseek.com/updates/) still leads with Sep 10 V4.1 Flash: `deepseek-flash`, temporary old Flash redirects, continuing V4 Pro service. | No new material delta. Keep explicit migrations, old chat/reasoner retirement and account checks. |
| DeepSeek（中文） | [官方更新日志](https://api-docs.deepseek.com/updates/)最近的重要条目仍是 9 月 10 日发布的 V4.1 Flash：调用 ID 为 `deepseek-flash`，旧 Flash 暂时重定向，V4 Pro 继续提供服务。 | 无新的实质变化；继续明确迁移路径、旧 chat/reasoner 型号退役状态和账户可用性检查。 |
| MiniMax | [Compatibility docs](https://platform.minimax.io/docs/api-reference/text-anthropic-api) now list `MiniMax-M3.1-Flash-Preview`, limited to Token Plan/Code, with required thinking. M3 differs in thinking defaults; M2.7 is text/tool-only. | Mixed stability and entitlement-aware request tests; do not inherit M3 transport success or treat the preview as generally available. |
| MiniMax（中文） | [兼容接口文档](https://platform.minimax.io/docs/api-reference/text-anthropic-api)列出 `MiniMax-M3.1-Flash-Preview`，仅限 Token Plan 或 MiniMax Code，且思考不可关闭；M3 的思考默认行为不同，M2.7 仅支持文本及工具。 | 请求测试需按稳定性和账户权益分别覆盖；不能沿用 M3 的传输成功结果推定预览版可用，也不能把预览版描述为普遍开放。 |
| Kimi | [Public API model list](https://platform.kimi.com/docs/models.md) is unchanged. [Code model docs](https://www.kimi.com/code/docs/en/kimi-code/models.html) and [Sep 11 update](https://www.kimi.com/code/docs/en/kimi-code/whats-new.html) map `kimi-for-coding` to K2.8 Preview. | Baseline correction, not a new post-Sep-14 launch. Code entitlement/IDs are a different surface from `kimi-k3`; do not put Code IDs into the public-API fallback list. |
| Kimi（中文） | [公开 API 型号列表](https://platform.kimi.com/docs/models.md)未变；[Code 型号文档](https://www.kimi.com/code/docs/en/kimi-code/models.html)和[9 月 11 日更新](https://www.kimi.com/code/docs/en/kimi-code/whats-new.html)将 `kimi-for-coding` 映射至 K2.8 Preview。 | 这是对既有基线的纠正，不是 9 月 14 日之后的新发布；Code 的权益与 ID 和 `kimi-k3` 公开 API 属不同接口面，不能混入公开 API 回退清单。 |
| Zhipu GLM | [GLM-5.3 docs](https://docs.bigmodel.cn/cn/guide/models/text/glm-5.3.md) specify text-only, always-on thinking and subscription-dependent protocol restrictions. The [announcement](https://z.ai/blog/glm-5.3) is dated Aug 14. | Correct the prior GLM-5.2-only watchlist; not a September launch or proof GLM-5.2 retired. GLM-5.3-Flash is a separate modality surface, not an inherited capability. |
| 智谱 GLM（中文） | [GLM-5.3 文档](https://docs.bigmodel.cn/cn/guide/models/text/glm-5.3.md)说明该文本型号始终启用思考，并有依订阅状态而定的协议限制；[公告](https://z.ai/blog/glm-5.3)日期为 8 月 14 日。 | 修正此前仅列 GLM-5.2 的观察清单；这不构成 9 月新品或 GLM-5.2 退役的证据。GLM-5.3-Flash 属于独立模态接口，能力不能直接继承。 |

Retrieval notes: Kimi and BigModel HTML failed in the research reader; their
official Markdown pages were read directly over HTTPS. Kimi Code and Google
managed-agent observations use indexed official pages where direct rendering
failed; no launch date was inferred from crawl dates. A separate GLM-5.3-Flash
text-doc path returned 404, so its callable ID is not added to the registry.
Vendor benchmark figures, prices and speed claims are deliberately not copied
into our product evidence.

来源读取说明：研究工具未能直接读取 Kimi 和智谱的 HTML 页面，已通过 HTTPS 读取其官方
Markdown 页面；Kimi Code 和 Google 托管 Agent 的部分观察来自官方页面的搜索索引，
因直接渲染失败，未根据抓取时间推断发布日期。GLM-5.3-Flash 的一个独立文本文档路径
返回 404，因此没有把其可调用 ID 加入登记表。厂商基准测试数字、价格和速度宣传
均未写入本项目的产品证据。

## Repository Reconciliation / 仓库现状核对

The [September 21 validation record](./release-evidence/v6.2.0-v6.3.4-product-recovery-2026-09-21.md)
is historical evidence with scoped fixtures/browser checks, not a new test run
or an independently accepted deployment. Current code was inspected separately:

[9 月 21 日验证记录](./release-evidence/v6.2.0-v6.3.4-product-recovery-2026-09-21.md)
属于包含限定范围 fixture 与浏览器检查的历史证据，不构成本轮重新执行的测试，
也不代表部署已获独立验收。本轮另行检查了当前代码：

| Area / 范围 | Implemented code / route / tests / 已实现源码、路由与测试 | Still planned or externally gated / 仍在计划或需外部验收 |
| --- | --- | --- |
| Provider | [Exact lifecycle](../lib/agent/provider-model-lifecycle.ts), bounded credential-scoped discovery, explicit fallback and [capabilities route](../app/api/providers/capabilities/route.ts); [lifecycle tests](../tests/provider-model-lifecycle.test.ts), [connection tests](../tests/provider-connection-lifecycle.test.ts). | New 5.5/preview IDs remain `unreviewed` in dispatch metadata. Boolean capabilities do not implement model-specific thinking/tool-choice/entitlement rules. Native vision remains probe-required; no paid migration. |
| 供应商（中文） | 已有[型号生命周期](../lib/agent/provider-model-lifecycle.ts)、受凭据作用域约束的有界发现、显式回退和[能力路由](../app/api/providers/capabilities/route.ts)，以及[生命周期测试](../tests/provider-model-lifecycle.test.ts)和[连接测试](../tests/provider-connection-lifecycle.test.ts)。 | 新的 5.5 及预览版 ID 在运行时元数据中仍为 `unreviewed`。布尔能力标记未实现按型号区分的思考、工具选择和权益规则；原生视觉仍需探测，也未执行付费模型迁移。 |
| Agent | [Replay validation](../features/agent/replay-validation.ts) groups complete tool exchanges, [usage](../lib/agent/usage.ts) normalizes native cache counters, [stream application](../features/agent/chat-stream-application.ts) handles direct cancellation/incomplete streams; [protocol tests](../tests/agent-protocol-lifecycle.test.ts). | Preserving block bytes is not account/model/prefix-bound replay validation. Local trimming is not signed native compaction. GA diagnostics and invoice reconciliation are absent; delegated tool-loop cancellation remains unverified. |
| Agent（中文） | [回放校验](../features/agent/replay-validation.ts)按完整工具交换分组，[用量模块](../lib/agent/usage.ts)规范原生缓存计数，[流式应用](../features/agent/chat-stream-application.ts)处理直接取消和不完整流；已有[协议测试](../tests/agent-protocol-lifecycle.test.ts)。 | 保留内容块字节不等于已校验账户、型号和前缀绑定的回放；本地裁剪不等于供应商签名的原生压缩。正式版诊断和账单核对尚缺，委派工具循环的取消行为也未验证。 |
| Retrieval | [Dataset access](../features/retrieval/dataset-access.ts), [CSV parser](../lib/agent/knowledge-parser.ts), [index transactions](../lib/agent/knowledge-index.ts), [application](../features/retrieval/application.ts) and [query handler](../features/retrieval/query-application.ts); [regressions](../tests/retrieval-index-recovery.test.ts). | Web/PDF/Notion fidelity and real managed-connector sync/deletion remain pending. Local HTTP grants are not tenant RLS; trusted in-process Agent access still uses the default corpus. |
| 检索（中文） | 已有[数据集访问](../features/retrieval/dataset-access.ts)、[CSV 解析](../lib/agent/knowledge-parser.ts)、[索引事务](../lib/agent/knowledge-index.ts)、[应用层](../features/retrieval/application.ts)和[查询处理](../features/retrieval/query-application.ts)，并有[回归测试](../tests/retrieval-index-recovery.test.ts)。 | 网页、PDF、Notion 的内容保真，以及真实托管连接器的同步和删除仍待验收。本地 HTTP 授权不等于租户级行权限；受信任的进程内 Agent 仍使用默认语料库。 |
| Fine-tune | [Recovery service](../lib/finetune/recovery-service.ts), [action handler](../features/finetune/application.ts), [job controls](../features/finetune/job-control-state.ts); [backend tests](../tests/finetune-backend-recovery.test.ts), [UI controls](../tests/finetune-ui-controls.test.ts). | Artifact pins/read-back are not optimizer/cursor restoration. MLX exact resume is unsupported; other backend execution stays preview-only. No new training or independent worker acceptance. |
| 微调（中文） | 已有[恢复服务](../lib/finetune/recovery-service.ts)、[操作处理](../features/finetune/application.ts)和[作业控制](../features/finetune/job-control-state.ts)，并有[后端测试](../tests/finetune-backend-recovery.test.ts)及[界面控制测试](../tests/finetune-ui-controls.test.ts)。 | 工件固定与回读不等于优化器状态或游标恢复。MLX 不支持精确续训，其他后端的执行仍处预览阶段；本轮没有新的训练或独立 worker 验收。 |
| Runtime / skills | Existing [typed ownership](../features/experiments/release-train.ts) retains runtime and governed-marketplace contracts as `evidence-needed`. | New Ollama thinking-schema, LocalAI fleet/credential and workspace skill-scope scenarios are planned acceptance, not implemented integrations or OS sandbox proof. |
| 运行时 / Skill（中文） | 现有[类型化计划](../features/experiments/release-train.ts)仍将运行时及受治理扩展市场的合同标记为 `evidence-needed`。 | Ollama 思考及 schema、LocalAI 实例群及凭据、工作区 Skill 作用域等新增场景仍属计划中的验收项，不代表已接入或已证明操作系统沙箱隔离。 |

## Roadmap Impact / 路线图影响

Update existing `nextSlice` ownership only; do not rewrite historical release
acceptance or mark any new vendor feature complete.

仅更新现有 `nextSlice` 的后续责任描述；不改写历史发布验收记录，
也不将新观察到的厂商能力标记为已完成。

1. P0, `v3.8.1` / `v3.8.3`: exact model, endpoint and account request contracts;
   Claude 5.5 thinking/tool selection and account/model-bound replay; MiniMax
   preview entitlement; GLM protocol restrictions; Kimi Code/API separation.

   **中文：** 明确型号、接口和账户的请求合同；验收 Claude 5.5 的思考/工具选择
   与账户、型号绑定的回放，MiniMax 预览版权益、GLM 协议限制，以及 Kimi Code
   与公开 API 的边界。
2. P0, `v3.8.4`: signed provider compaction and diagnostics semantics after the
   implemented local usage/replay work, with delegated cancellation and billing
   acceptance still pending. Transcript recall is a separate future feature.

   **中文：** 在已实现的本地用量与回放基础上，验收供应商签名压缩和诊断语义；
   委派任务取消及账单核对仍待完成。跨会话记录检索是独立的后续能力。
3. P1, `v3.8.7` / `v3.8.9`: licensed native modality receipts, stable versus
   preview runtime matrices, thinking/structured-output conformance and
   credential-safe drain/cancel measurements. No voice-product expansion.

   **中文：** 收集已获授权的原生模态执行凭证，区分稳定版与预览版运行矩阵，
   验证思考和结构化输出一致性，以及凭据安全前提下的排空/取消测量；
   本轮不扩展语音产品功能。
4. P1, `v3.9.0` / `v3.9.2`: real connector fidelity/deletion and independent
   pinned worker resume/eval/export after local CSV/index/artifact validation.

   **中文：** 在本地 CSV、索引和工件校验之后，验收真实连接器的内容保真与删除传播，
   以及固定版本的独立 worker 续训、评测和导出。
5. P1, `v3.9.3`: skill provenance, workspace binding and revocation before
   adopting automatic discovery or remote control.

   **中文：** 在引入自动发现或远程控制前，完成 Skill 来源、工作区绑定及撤销机制验收。

## Rejected Ideas / 未采纳方案

- Adding another 15 version labels for a research refresh, or counting existing
  source milestones as public releases.

  **中文：** 不因一次研究更新再增设 15 个版本号，也不把现有源码里程碑计作公开发布。
- Automatically selecting newer or more expensive models; treating public API,
  Coding Plan and managed-agent identities as interchangeable.

  **中文：** 不自动选用更新或更昂贵的模型，也不将公开 API、Coding Plan 与托管
  Agent 的身份和权益混为一谈。
- Promoting prereleases, private opt-ins, vendor benchmarks, promotional artwork
  or passing fixtures into production evidence.

  **中文：** 不将预发布、私有开通、厂商基准、宣传素材或通过的本地 fixture
  提升为生产证据。
- Copying voice/video, office-suite or mobile-control breadth ahead of core
  compatibility, retrieval and training acceptance.

  **中文：** 在核心兼容性、检索和训练验收完成前，不照搬语音/视频、办公套件
  或移动控制的功能广度。
- Repeating completed CSV/index/cache source work, adopting a Weaviate upgrade
  without that dependency, or silently replacing operator-persisted reviews.

  **中文：** 不重复已完成的 CSV、索引和缓存源码工作，不在缺少对应依赖时安排
  Weaviate 升级，也不静默覆盖操作员持久化的复查记录。

## Local Validation / 本地验证

Executed locally on 2026-09-30 with Node.js 22.22.2:

以下检查于 2026-09-30 使用 Node.js 22.22.2 在本地执行：

| Check / 检查 | Result / 结果 | Scope / 范围 |
| --- | --- | --- |
| Focused review, roadmap, competitive-product and product-recovery tests | 22/22 passed | Dated source digests, stable/preview selection, catalog-only IDs, preserved operator reviews, read-only GET, planned follow-ups and local documentation links. |
| 专项复查、路线图、竞品产品和产品恢复测试（中文） | 22/22 通过 | 覆盖来源摘要与日期、稳定版/预览版区分、仅入目录的型号、保留操作员复查记录、只读 GET、后续计划和本地文档链接。 |
| `npm test` | 374/374 passed; no failures or skipped tests | Current checkout's complete test command, including the focused cases. This is local regression evidence, not vendor or production acceptance. |
| `npm test`（中文） | 374/374 通过，无失败或跳过 | 当前检出版本的完整测试命令，包含上述专项用例。这是本地回归证据，不是厂商能力或生产验收。 |
| `npm run typecheck:app` and `npm run typecheck:admin` | Passed | App and administrative API partitions. The admin compiler file list includes both changed typed modules: source registry and release train. |
| 应用及管理 API 类型检查（中文） | 均通过 | 管理 API 的编译文件列表覆盖本轮修改的两个类型化模块：来源登记表与发布计划。 |
| `npm run lint` | Passed for 1,130 files | Repository source-hygiene checks; this command does not itself perform TypeScript checking. |
| `npm run lint`（中文） | 1,130 个文件通过 | 仓库源码规范检查；该命令本身不执行 TypeScript 类型检查。 |
| `git diff --check` | Passed | Working-tree whitespace validation. |
| `git diff --check`（中文） | 通过 | 工作区差异的空白字符检查。 |

Updated contracts are the 18 built-in source records and eight existing typed
follow-up descriptions. Runtime dispatch, credentials, persistence schemas,
defaults and external receipts are unchanged. Regression checks preserve the
boundary between catalog references and reviewed runtime support; operator
reviews remain untouched and the README variants do not restore Star History.

本轮更新的是 18 条内置官方来源记录，以及 8 项既有类型化后续计划描述。
运行时分发、凭据、持久化 schema、默认值和外部回执未改变。回归测试确认：
目录引用不会自动升级为已复查的运行时支持，操作员记录保持原样，
README 各语言版本也未重新加入 Stars 趋势图。

No new production build, browser/route smoke run, paid provider invocation,
training job or independent worker acceptance was performed for this review.
Historical September 21 validation remains separately dated. Changes are local
and prepared for review only: no commit, push, GitHub/ModelScope publication or
release authorization. Distribution remains `HOLD`; production remains `BLOCKED`.

本轮未重新执行生产构建、浏览器或路由冒烟测试、付费供应商调用、训练作业或独立
worker 验收。9 月 21 日的历史验证保留独立日期。改动仅在本地供审阅，尚未提交、
推送、发布至 GitHub/ModelScope，也未获得发布授权。分发状态仍为 `HOLD`，
生产状态仍为 `BLOCKED`。
