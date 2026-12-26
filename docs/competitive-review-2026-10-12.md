# Competitive Review / 竞品复查

Review date / 复查日期: **2026-10-12**, Asia/Shanghai. Baseline / 基线: [September 30 review](./competitive-review-2026-09-30.md). Scope / 范围: 10 products and 8 model/Agent providers, first-party material only / 10 个产品及 8 个模型/Agent 供应商，仅使用第一方来源。

Repository / 仓库: `First-LLM-Studio`, local `main`, HEAD `3907d7b` plus preserved uncommitted work through `v6.6.4`; public `VERSION` remains `1.5.1`. This is a review, not a new release train, runtime upgrade, or acceptance run against vendor accounts. / 本地 main，保留既有未提交改动，源码进度至 v6.6.4，公开版本仍为 1.5.1。本轮是复查，不新增发布列车、不升级运行时，也不是供应商账号验收。

## Official Delta / 官方变化

Dates below identify vendor release notes, not our implementation date. Undated catalog facts are observations as of this review, not newly announced launches. "Unchanged" means no material delta found in the linked material, not an exhaustive claim about every vendor channel. / 下列日期为厂商发布记录日期，不是本项目实现日期；无日期目录仅表示本次观察，不冒充新发布。“无变化”仅指所列材料，非全渠道穷尽结论。

| Source / 来源 | Verified observation / 核实观察 | State and impact / 状态与影响 |
| --- | --- | --- |
| LM Studio | [Bionic 1.1.8](https://lmstudio.ai/changelog/bionic-v1.1.8), Oct 9: decision APIs and image-aware compaction; coexistence needs LM Studio 0.4.26+. / 10 月 9 日：决策接口、图像感知压缩和共存版本要求。 | Released features; [Splash](https://lmstudio.ai/blog/splash-engine) remains experimental. No decision endpoint or Splash performance acceptance here. / 已发布能力；Splash 仍实验性，本仓库未验收决策接口或对应性能。 |
| Ollama | [0.40.0](https://github.com/ollama/ollama/releases/tag/v0.40.0) documents automatic MLX selection for supported Apple Silicon architectures; [0.40.2](https://github.com/ollama/ollama/releases/tag/v0.40.2) retains migration backups; [0.40.3](https://github.com/ollama/ollama/releases/tag/v0.40.3), Oct 11, pauses background upgrades. / 支持架构自动选 MLX、迁移保留备份，10 月 11 日暂停后台升级。 | Stable series. The 0.40.0 note predates the September 30 review and corrects its older reference; not every observation is a new October launch. Pin actual engine, model bytes, backup and downgrade. / 稳定版；0.40.0 是旧基线纠正而非十月新发布，需固定实际引擎、模型字节、备份及降级。 |
| Open WebUI | [0.12.0](https://github.com/open-webui/open-webui/releases/tag/v0.12.0), Oct 10: compaction between tool rounds, versioned multi-file skills, shared replies and MFA. / 10 月 10 日：工具回合间压缩、多文件 Skill 版本、共享回复和 MFA。 | Stable release, not Studio governance proof. Prioritize atomic in-loop compaction and real multi-user acceptance; defer voice/avatar breadth. / 稳定发布不代表本项目治理已验收；优先回合内原子压缩和真实多用户验证，暂不扩展语音/角色。 |
| Jan | [0.8.6](https://github.com/janhq/jan/releases/tag/v0.8.6), Oct 9: MTP concurrency, Linux/NVIDIA hotfixes, MCP image results remain images. / 10 月 9 日：MTP 并发、Linux/NVIDIA 修复及 MCP 图像保真。 | Stable hotfix. Hardware and image-result contracts need independent receipts, not base64 text substitution. / 稳定修复；硬件及图像结果须独立回执，不能用 base64 文本替代原生图像。 |
| AnythingLLM | [1.17.0](https://github.com/Mintplex-Labs/anything-llm/releases/tag/v1.17.0), Oct 1: spreadsheet dates/all sheets, original encoding and vector reset after Azure embedding deployment changes. / 10 月 1 日：表格日期及全部工作表、原编码、嵌入部署变更后的向量重置。 | Stable. Studio's text/CSV and local hash vectors do not prove XLSX ingestion or managed embedding revision parity. / 稳定版；本地文本/CSV 和哈希向量不能证明 XLSX 摄取或托管嵌入版本对齐。 |
| Dify | [1.17.1](https://github.com/langgenius/dify/releases/tag/1.17.1) remains the listed stable release: dataset keys and re-import repair were already reviewed. / 所列稳定版仍为 1.17.1，数据集密钥及重新导入修复已复查过。 | No new roadmap slice. Do not prescribe its bundled Weaviate migration to a repository without that dependency. / 不新增任务，不把其捆绑 Weaviate 迁移套用于本仓库。 |
| Cherry Studio | [2.1.6](https://github.com/CherryHQ/cherry-studio/releases/tag/v2.1.6), Oct 11: isolated Windows restore, refusal-vs-key error distinction and invalid parent rejection. / 10 月 11 日：Windows 恢复隔离、拒绝与密钥错误区分、无效消息父节点拒绝。 | Stable. Keep refusal classification and actor/session lineage in acceptance; no new provider retirement inferred for Studio. / 稳定版；完善错误分类和会话归属验收，不推断本项目供应商已退役。 |
| LLaMA-Factory | [0.9.5](https://github.com/hiyouga/LlamaFactory/releases/tag/v0.9.5) remains the listed stable release with Qwen3.5/3.6, Gemma4 and Transformers v5 support. / 所列稳定版仍为 0.9.5，模型及 Transformers v5 支持不变。 | No newly verified Studio worker. Preserve preview-only federation and independent worker gates. / 无新增本项目 worker 验收，联合后端仍仅预览。 |
| ModelScope SWIFT | [4.5.3](https://github.com/modelscope/ms-swift/releases/tag/v4.5.3) remains listed stable; multimodal distillation and last-checkpoint support were already reviewed. / 所列稳定版仍为 4.5.3，多模态蒸馏及检查点能力已复查。 | No new training, exact MLX resume or backend promotion. / 不新增训练、精确 MLX 续训或后端放行。 |
| LocalAI | [4.11.0](https://github.com/mudler/LocalAI/releases/tag/v4.11.0), Oct 2: ordered failover before response commitment, Sigstore-verified OCI galleries with digest-bound last-known-good caches, and decision models. / 10 月 2 日：提交响应前有序备用、Sigstore/OCI 验证及摘要绑定缓存、决策模型。 | Stable vendor features. Studio tool-loop retry fences and package signatures are not those complete integrations. / 厂商稳定能力；本项目重试门禁及包签名不等于完整接入。 |
| OpenAI | [Current models](https://developers.openai.com/api/docs/models) still feature GPT-6 Astra, GPT-6.1 Sol and GPT-6 Luna. / 当前目录主推型号未发生本轮实质变化。 | No paid-default or runtime-support change; catalog omission does not retire an old ID. / 不改付费默认型号或执行支持，目录未主推不等于旧 ID 退役。 |
| Anthropic | [October notes](https://platform.claude.com/docs/en/release-notes/overview): Haiku 5.5 on Oct 7, native capability fields on Oct 5/6, and dynamic managed workflows beta on Oct 9. / 10 月新增 Haiku 5.5、原生能力字段与 beta 动态工作流。 | Model release and beta workflows are separate. Add a watchlist ID, not dispatch support. / 模型发布与 beta 工作流分开；仅加观察 ID，不开放执行。 |
| Google | [Model catalog](https://ai.google.dev/gemini-api/docs/models): 3.8 Live Extended Thinking is stable; 3.1 Pro remains preview. Gemini 2.5 access is limited to existing users, explicitly not deprecated. / 3.8 Live Extended Thinking 为稳定型号，3.1 Pro 仍预览，2.5 限已有用户而非退役。 | Account access is distinct from lifecycle. Native Live transports remain outside the implemented text chat paths. / 账号权限与生命周期分开，原生 Live 不等于已有文本聊天接入。 |
| Qwen | [Qwen Code 0.25.1](https://github.com/QwenLM/qwen-code/releases/tag/v0.25.1), Oct 11: durable tool outcomes; Kubernetes CSI runtime experimental; H5 channel shapes planned. / 10 月 11 日：工具结果持久化，CSI 运行时实验性，H5 通道形状仍计划中。 | Stable CLI is not uniformly stable hosted execution. `/releases/latest` currently selects an SDK tag; CLI, desktop, SDK and nightly are separate. / CLI 稳定不代表托管执行全部稳定，latest 当前指 SDK 标签，需分产品面。 |
| DeepSeek | [Current changelog](https://api-docs.deepseek.com/updates/?release=deepseek-coder) still records `deepseek-flash` and continued V4 Pro service; no material newer entry observed. / 当前日志仍为 Flash 及继续提供 V4 Pro 服务，未观察到新增实质条目。 | Old Flash aliases remain temporary redirects; no automatic retirement or migration. Canonical fetch failed; the first-party query URL returned the full current page. / 旧 Flash 别名仍临时重定向，不自动退役/迁移；规范地址抓取失败，查询地址取得完整官方页面。 |
| MiniMax | [Native-compatible reference](https://platform.minimax.io/docs/api-reference/text-anthropic-api) retains M3.1 Flash Preview, M3 and M2.x distinctions; current plan branding is M Plan. / 兼容接口仍区分预览、M3 和 M2.x，当前套餐名称为 M Plan。 | Correct the older Token Plan wording in the watchlist, not entitlement or runtime dispatch. Do not enable premium tiers or infer measured throughput. / 更正观察目录中的旧称，不更改权益或分发，不自动升档或推断实测吞吐。 |
| Kimi | [Public model list](https://platform.kimi.com/docs/models) retains K3, K2.7 Code and K2.6; K2.5/moonshot-v1 retirement is unchanged. / 公开型号及既有退役公告不变。 | Public API IDs remain separate from Coding Plan aliases; no runtime migration. / API ID 与 Coding Plan 别名分开，不迁移默认运行型号。 |
| Zhipu GLM | [GLM-5.3](https://docs.bigmodel.cn/cn/guide/models/text/glm-5.3): text-only, required thinking and subscription-dependent protocol eligibility remain documented. / 文本模态、强制思考及订阅相关协议限制仍成立。 | No newly verified entitlement or vision; no inferred retirement of GLM-5.2. / 无新增账号或视觉验收，也不推断 5.2 退役。 |

## Request Compatibility / 请求兼容性

[Haiku's migration guide](https://platform.claude.com/docs/en/models/haiku-5-5/migration-guide) recommends omitting sampling parameters and removing assistant prefill; manual thinking budgets are not compatible. Forced tools are accepted without a thinking block, unlike a blanket rule for all 5.5 models. Signature-only thinking can have empty text, and account/model/prefix binding still matters. / Haiku 迁移应省略采样参数、移除 assistant prefill，不沿用手动思考预算；强制工具可被接受但不产生思考块，不能照搬“所有 5.5 型号”统一规则。仅签名思考块可以没有正文，但仍须遵守账号、型号和前缀绑定。

The [October 7 price change](https://platform.claude.com/docs/en/release-notes/overview) and [current pricing](https://platform.claude.com/docs/en/about-claude/pricing) put Sonnet 5.5 cache reads at $0.10/MTok. This is a vendor rate, not Studio invoice reconciliation or realized savings. / Sonnet 5.5 缓存读取报价为每百万 token 0.10 美元；这是厂商费率，不是本项目账单核对或实际节省。

## Repository Reconciliation / 仓库核对

| Actual code / 真实代码 | Implemented locally / 本地已实现 | Remaining boundary / 剩余边界 |
| --- | --- | --- |
| [Provider response module](../lib/agent/provider-response.ts), [dispatch](../lib/agent/providers.ts), [direct streams](../features/agent/chat-stream-application.ts), [tests](../tests/v6.6-provider-response-lifecycle.test.ts) | No redirects, whole-response deadlines, byte/event bounds, strict SSE tools and no whole-loop repeat after attempted tools. / 禁止重定向、完整限时、有界正文与事件、SSE 工具校验及不重跑已尝试工具。 | The [October 8 record](./release-evidence/v6.6.0-v6.6.4-provider-response-lifecycle-2026-10-08.md) is historical local validation, not a live vendor test this week. Warmup and in-flight subprocess termination are not fully covered. / 10 月 8 日是历史本地验证，非本周供应商实测，预热及子进程终止仍未全面覆盖。 |
| [Model lifecycle](../lib/agent/provider-model-lifecycle.ts), [request policy](../lib/agent/provider-request-policy.ts), `/api/providers/capabilities` | Exact IDs, bounded catalog discovery and conservative dispatch admission. Haiku 5.5 remains unreviewed. / 精确 ID、有界目录与保守门禁，Haiku 5.5 仍未评审执行。 | Native capability fields, Haiku-specific parameters/refusals and account eligibility need review before dispatch. / 原生能力字段、Haiku 参数/拒绝及账号权益须先验收。 |
| [Replay validation](../features/agent/replay-validation.ts), [usage](../lib/agent/usage.ts) | Whole tool exchanges and original signed blocks preserved; native versus local cache use separated. / 保留完整工具交换及签名块，区分原生与本地缓存。 | In-loop adaptive compaction, persistent account/prefix binding, managed workflow events and invoice-backed diagnostics remain planned/external. / 回合内压缩、持久化账号/前缀绑定、托管事件与账单诊断仍计划/外部门禁。 |
| [Runtime port](../features/runtime/operation-port.ts), [conformance](../features/runtime/openai-compatible-conformance.ts), [fleet](../features/runtime/fleet-conformance.ts) | Normalized contracts and exact-model, bounded probes. / 规范契约及精确型号有界探针。 | Real engine/version/MTP matrices and response-commit failover are not established by local fixtures. No decision API implementation found in `app`, `features`, `lib`. / 真实引擎版本/MTP 矩阵及提交边界备用未由夹具证明，所查源码未发现决策 API 实现。 |
| [Model Hub](../features/models/model-hub-operations-v3.ts), [artifact provenance](../features/artifacts/provenance-gate.ts) | Transfer/migration read models and real configured package-signature verification. / 传输/迁移读模型及配置公钥的真实包验签。 | Not Ollama format/engine migration or Sigstore/OCI verification; retain distinct last-known-good identities. / 不等于 Ollama 格式/引擎迁移或 Sigstore/OCI 验证。 |
| [Parser](../lib/agent/knowledge-parser.ts), [index transactions](../lib/agent/knowledge-index.ts), [vectors](../lib/agent/retrieval-vector-store.ts) | Text/CSV fidelity, dataset transactions, content-bound 192-dimensional local hash vectors. / 文本/CSV、数据集事务及内容绑定的 192 维本地哈希向量。 | XLSX/date/encoding, real web/PDF/Notion, managed embedding revisions and tenant RLS are not accepted. / XLSX/日期/编码、真实连接器、托管嵌入版本及租户 RLS 尚未验收。 |
| [Training plan](../features/finetune/training-execution-plan.ts), [recovery](../lib/finetune/recovery-service.ts) | Local launch/artifact pins; federation preview only. / 本地启动与工件固定，联合后端仅预览。 | Exact MLX optimizer/cursor resume unsupported; independent worker parity remains open. / MLX 精确续训不支持，独立 worker 对齐待完成。 |
| [Skill grants](../features/extensions/permission-grants.ts), [team policy](../features/governance/team-studio-marketplace.ts) | Workspace grant and marketplace policy boundaries. / 工作区授权及市场策略边界。 | Versioned bundles, real shared-chat actor ownership, MFA/recovery and OS isolation need separate proof. / 版本化 Skill、共享聊天归属、MFA/恢复及系统隔离仍需独立证明。 |

## Roadmap Decision / 路线图决策

Eight existing `nextSlice` descriptions change; objectives, acceptance history, status and numbering do not. / 仅改变八项既有后续说明，不改历史目标、验收、状态或编号。

| Priority / 优先级 | Existing owner / 既有任务 | Next acceptance / 后续验收 |
| --- | --- | --- |
| P0 | v3.8.1 | Exact-model native capability and Haiku request controls; no automatic migration. / 具体型号能力字段及请求约束，不自动迁移。 |
| P0 | v3.8.3 | Account/model/prefix replay and refusal classification after existing transport hardening. / 在已有传输加固之上完成回放绑定及拒绝分类。 |
| P0 | v3.8.4 | In-loop atomic compaction, signature-only thinking and dated cache billing. / 回合内原子压缩、仅签名思考及有日期账单核对。 |
| P1 | v3.8.7 | Native MCP image-result fidelity and model/account modality gates. / 原生 MCP 图像保真及型号/账号模态门禁。 |
| P1 | v3.8.8 | Engine/model manifest migration, backups, downgrade, independent OCI verification. / 引擎/模型清单迁移、备份、降级及独立 OCI 验证。 |
| P1 | v3.8.9 | Actual MLX/llama.cpp selection, MTP and pre-commit failover on pinned stable runtimes. / 固定稳定运行时下真实引擎选择、MTP 和提交前备用。 |
| P1 | v3.9.0 | Additional parser fidelity and managed embedding revision/deletion; do not redo completed CSV work. / 额外解析保真、托管嵌入版本及删除，不重做已有 CSV。 |
| P1 | v3.9.3 | Skill version/provenance, actor ownership and real multi-user authentication. / Skill 版本/来源、操作人归属及真实多用户认证。 |

The v3.9.2 training follow-up stays unchanged: no newly verified stable backend release warrants a new promise. Train remains 405 entries through `v6.6.4`, not 405 public releases. / v3.9.2 训练后续保持不变；未有新的稳定后端证据支持新增承诺。列车仍为 405 项至 v6.6.4，而非公开发行次数。

The curated Gemini watchlist now matches the selected current catalog references; removing the previously featured 3.7 ID from this shortlist does not mark it retired or change any dispatch/default model. Persisted operator reviews retain their original dates and claims; only built-in seeds are refreshed. / Gemini 观察短名单按当前所选目录更新；移除此前主推的 3.7 ID 不等于将其退役，也不修改执行或默认型号。操作员持久化复查保持原日期及声明，仅更新内置种子。

## Rejected Ideas / 未采纳方案

- Automatically adopting Haiku 5.5, premium service tiers or a new runtime; importing a generic Opus/Sonnet request rule into Haiku. / 不自动换型号、服务档或运行时，也不套用统一 5.5 参数规则。
- Treating stable CLI/release tags as stable CSI/hosted workflows or matching SDK/desktop version numbers. / 不把 CLI 标签等同于稳定托管/CSI，也不混淆 SDK/桌面版本。
- Adopting decision endpoints as ordinary chat models, or expanding voice, avatars, office tools and animation ahead of the current P0 backlog. / 不把决策模型当聊天型号，不抢先扩展语音、角色、办公或动画。
- Deleting migration backups or assuming package signatures prove Sigstore/OCI trust. / 不删除迁移备份，不把包签名当 OCI 信任证明。
- Using vendor scores, throughput, rate cuts, old local passes or artwork as new quality, savings or production receipts. / 不把厂商分数、吞吐、降价、历史本地通过或宣传素材当新验收。
- Overwriting persisted operator source reviews, resetting inherited work, adding release labels for research, pushing GitHub or publishing ModelScope. / 不覆盖操作员复查、不重置既有改动、不为研究加版本、不推送发布。

## Validation / 验证

Executed locally with Node 22.22.2 / 使用 Node 22.22.2 本地执行：

| Check / 检查 | Result / 结果 | Meaning / 含义 |
| --- | --- | --- |
| Focused review/roadmap/product/lifecycle/replay/response-train tests | 66 passed, 0 failed / 66 项通过、0 项失败 | All changed source seeds and planned follow-ups, read-only GET, preserved operator records, unreviewed catalog IDs, local signed-block preservation and document links. / 所有变更种子及后续计划、只读 GET、操作员记录保留、未评审 ID、签名块本地保留与文档链接。 |
| `npm test` | 423 passed, 0 failed, 0 skipped / 423 项通过、0 项失败、0 项跳过 | Current checkout regression, not independent vendor/account acceptance. / 当前工作区回归，非独立厂商/账号验收。 |
| `npm run typecheck:changed` | Seven partitions passed / 七分区通过 | Includes `admin` and `app`, which typecheck both changed typed modules; inherited work is also checked. / 包含两个类型化模块的 admin/app 及既有改动。 |
| `npm run lint` | Source hygiene passed for 1,139 files / 1,139 个文件规范通过 | Separate from TypeScript checking and full-repository ESLint. / 与类型检查及全仓库 ESLint 分开。 |
| Targeted ESLint | Passed, no output / 通过、无输出 | Registry, release train and review tests. / 登记表、列车和复查测试。 |
| `git diff --check` and local Markdown link assertions | Passed / 通过 | No whitespace errors or missing referenced local reports/source files. / 无空白错误或缺失本地引用。 |

Raw local logs / 本地原始日志: `output/competitive-review-2026-10-12/`. This run did not rebuild production, rerun browser/full production HTTP smoke, call paid vendor inference, train a real model, upgrade runtimes or collect external receipts. The October 8 build/97-route record remains dated historical evidence, not a fresh result. / 本轮未重新生产构建、浏览器或完整生产 HTTP 验证，未调用付费推理、真实训练、升级运行时或收集外部回执；10 月 8 日构建及 97 项路由记录保持历史日期，不冒充本轮结果。

All requested document surfaces and the typed train are prepared locally for review. No commit, GitHub/ModelScope push or public release; HEAD remains `3907d7b`, and existing uncommitted work is retained. / 所需文档及类型化列车均已在本地准备供审阅，未提交、推送或公开发布，HEAD 仍为 3907d7b，既有未提交工作保留。

Distribution / 分发: `HOLD`. Production / 生产: `BLOCKED`. No vendor inference, runtime upgrade, training job, external receipt, commit, push or publication is authorized by this review. / 本轮不授权供应商推理、运行时升级、训练作业、外部回执、提交或发布。
