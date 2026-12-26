# Competitive Review / 竞品复查报告

Reviewed / 复查：**2026-12-02, Asia/Shanghai**. Baseline / 对照：[November 23](./competitive-review-2026-11-23.md). First-party pages read this turn; dates on undated pages are observation dates, not launches. / 本轮读取官方页面，无日期的页面观察不当作发布日期。

Checkout / 检出：`main`, HEAD `1ec43611d305c21d2c4c1a5af756554895cd88dc` plus inherited uncommitted work. **420 source milestones through v6.6.19; public 1.5.1; distribution HOLD; production BLOCKED.** This is research and review preparation, not another release batch. / 保留已有工作；本次是复查，不是新增开发版本或生产放行。

## Decision / 结论

Material deltas: effective Gemini replacement routing and pricing; Claude model retirement versus mode removal; per-model engines, compatibility retry/cancel semantics and shared remote execution. Eight existing follow-ups change, not runtime defaults or release status. / 实质变化为已生效路由与价格、型号和模式退役的区别、逐模型引擎、兼容重试取消及共享远端执行；只更新八项既有验收，不改变运行默认值或发布状态。

The current code adds loopback endpoint evaluation, actual-model/variant evidence and exact-loopback Origin handling. These are implemented local contracts, not live vendor receipts. The lifecycle table still returns `unreviewed` for Sonnet 4.5 and Gemini 2.5 Pro; documentation does not fix dispatch. Unknown cost also remains admissible under a cost ceiling if other routing requirements pass. / 已有环回评测、型号证据与来源防护；退役与替代型号在运行表中仍未显式处理，文档更新不等于修复分发；价格未知也不会单独触发当前费用上限排除。这些缺口纳入 P0/P1，不宣称闭环。

## Official Delta / 官方变化

All 18 sources checked. Stable upstream, feature preview, deprecation and account gates are separate from implemented/planned Studio behavior. / 覆盖 18 项，上游稳定/预览/弃用/账号门禁与本项目实现状态分别标注。

| Source / 对象 | Official facts and maturity / 官方事实与成熟度 | Decision / 决策 |
| --- | --- | --- |
| LM Studio | [Desktop 0.4.29](https://lmstudio.ai/changelog/lmstudio) and [Bionic 1.2.3](https://lmstudio.ai/changelog/bionic-v1.2.3), Nov 25, stable: engine/version selection per model; Bionic adds cross-session rollback and drops legacy Splash models. / 稳定版支持逐模型引擎与版本，旧 Splash 不再支持。 | Pin engine/draft/hardware identity and rollback; packaging is not performance proof. / 固定引擎与硬件身份，不把打包当实测。 |
| Ollama | [0.40.19](https://github.com/ollama/ollama/releases/tag/v0.40.19) selected stable: Inkling snapshots and MLX history buffers. [0.40.20-rc0](https://github.com/ollama/ollama/releases/tag/v0.40.20-rc0) remains prerelease despite its heading. / 稳定与预发布分开，版本标题不决定成熟度。 | Revalidate pinned engine/history behavior; no vendor speed claim imported. / 补固定引擎验收，不转用上游性能数据。 |
| Open WebUI | [0.13.5](https://github.com/open-webui/open-webui/releases/tag/v0.13.5), Nov 25: folder instructions, version-gated terminal skills, delegated progress/approval/stop and automatic routing with first/random fallback. / 项目指令、终端能力及委派控制更新。 | Preserve measured routing eligibility and execution ownership; reject random fallback. Long-chat figures are vendor benchmarks only. / 不照搬随机回退，不把长会话跑分当本项目成绩。 |
| Jan | [0.8.8](https://github.com/janhq/jan/releases/tag/v0.8.8) remains selected stable; origin/tool/path boundaries unchanged. / 稳定引用未变。 | No new task solely for a version bump; deployed proxy acceptance remains open. / 不重复排期，部署代理仍需独立验收。 |
| AnythingLLM | [1.20.0](https://github.com/Mintplex-Labs/anything-llm/releases/tag/v1.20.0) unchanged: opt-in per-server identity forwarding and editable approvals. / 本轮无新增实质变化。 | Keep prior identity, payload-binding and timeout requirements. / 保留身份、动作绑定和超时验收。 |
| Dify | [1.20.0](https://github.com/langgenius/dify/releases/tag/1.20.0) unchanged: opt-in scanning, verified HITL, OTLP HTTP/protobuf and removed snapshot format. / 稳定引用及前轮边界未变。 | No repetition or automatic scanner/data-egress activation. / 不重复排期或自动启用外发扫描。 |
| Cherry Studio | [2.2.6](https://github.com/CherryHQ/cherry-studio/releases/tag/v2.2.6), Nov 30, stable: goal controls, crash-safe archives, read-only plan shell, output-token/usage-field recovery and cancel cleanup. UTF-16/legacy indexing fixes require reindex of affected data. / 新增恢复及兼容边界；临时 0.0.0-rc.2 非稳定。 | Budget-preserving retries must not repeat tools or ignore aborts. Keep human approval; do not copy automatic rewrite approvals. / 保预算、防重复副作用，保留人工授权。 |
| LLaMA-Factory | [0.9.5](https://github.com/hiyouga/LlamaFactory/releases/tag/v0.9.5) remains stable. / 稳定引用未变。 | Federation still preview without executable worker receipts. / 联合执行仍预览，无真实 worker 回执。 |
| ModelScope SWIFT | [4.6.1](https://github.com/modelscope/ms-swift/releases/tag/v4.6.1) unchanged. / 稳定引用未变。 | Keep plugin/media/HMAC/nonce/dependency acceptance; preflight is not training. / 保留安全验收，预检不等于训练。 |
| LocalAI | [5.1.1](https://github.com/mudler/LocalAI/releases/tag/v5.1.1), Nov 30, stable; [5.1.0 migration](https://github.com/mudler/LocalAI/releases/tag/v5.1.0) requires per-peer pairing and coordinated workers; old model-config POST returns 410. Android/Colibri remain experimental. Web retention controls exclude API-key requests and worker logs. / 稳定主线含破坏性迁移，实验客户端与保留范围另列。 | Test revocation, mixed versions and retention surfaces; reject universal zero-retention or mobile on-device inference claims. / 不宣称全域零保留或手机端推理。 |
| OpenAI | [Nov 24 changelog](https://developers.openai.com/api/docs/changelog): mutable `chat-latest` refreshed, Responses healthcare configurations added. GPT-6.2 tools still require Responses; Agents remains beta. / 新配置不是固定模型快照。 | Record observation without adding a clinical product line or changing paid defaults. / 仅记录，不扩展临床产品线或默认模型。 |
| Anthropic | [Nov 30 / Dec 2 notes](https://platform.claude.com/docs/en/release-notes/overview): Sonnet 4.5 retired on Claude API; Opus 4.8 fast mode removed but model remains. Bedrock Managed Agents is beta with AWS IAM/billing. / 型号退役与模式移除不同，云平台 beta 有独立身份计费。 | Per-host lifecycle and parameter gates remain planned; do not generalize Claude API retirement to every host. / 按宿主验收，不全平台泛化。 |
| Google | [2.5 Pro](https://aistudio.google.com/docs/models/gemini-2.5-pro) now routes to 3.8 Flash at replacement rates, with signature/thinking/removed-parameter migration. [Dec 1 notes](https://aistudio.google.com/docs/changelog) end Carbon/Argon introductory pricing. Tool retrieval remains Preview. / 替代路由和标准价格已生效，不能继续写“未来”。 | Bind served model, API semantics and cost date; do not silently migrate defaults or historical invoices. / 绑定实际型号与价格日期，不改历史账单。 |
| Qwen | [CLI 0.29.1](https://github.com/QwenLM/qwen-code/releases/tag/v0.29.1), Nov 29, stable: work polling opt-in/off by default, shared resident workspaces with read-only concurrency. [Dec 1 nightly](https://github.com/QwenLM/qwen-code/releases/tag/v0.29.1-nightly.20261201.1948bd1f) adds further pull-held/native-modal changes, not stable. / CLI、SDK 和 nightly 分开。 | Validate writer ownership, reattach and cancellation; do not promote nightly behavior. / 验收写入所有权及取消，不提升预发布。 |
| DeepSeek | [Updates](https://api-docs.deepseek.com/updates/) still lead with Nov 13 application APIs. / 无新增实质协议变化。 | Local hosted-search adapter exists; full safety/refusal/live-account acceptance remains external. / 适配已有，完整事件与账号待验收。 |
| MiniMax | [Native reference](https://platform.minimax.io/docs/api-reference/text-anthropic-api) still limits M3.1 thinking/sampling/tier semantics. / 原协议约束延续。 | Model-specific restrictions, not universal M3 tier denial or global M2 retirement. / 按型号判断，不扩大退役范围。 |
| Kimi | [Catalog](https://platform.kimi.com/docs/models) retains K3.1 and pre-Nov 1 K2 account exceptions; end-December retirement is still planned. / 旧账号例外仍在，月底下线尚未生效。 | Do not retire all accounts early. / 不提前全量下线。 |
| Zhipu GLM | [GLM-5.3](https://docs.bigmodel.cn/cn/guide/models/text/glm-5.3) remains text-only, thinking-required, with subscription-history protocol restrictions. / 限制未变。 | No new modality or account acceptance. / 不提升模态或账号状态。 |

## Repository Reconciliation / 仓库核对

| State / 状态 | Actual code, route and test / 实际实现与测试 | Boundary / 边界 |
| --- | --- | --- |
| Implemented locally / 本地已实现 | [Endpoint store](../features/runtime/user-managed-endpoints.ts), [route](../app/api/benchmarks/endpoints/route.ts), [tests](../tests/user-managed-evaluation.test.ts) | Only loopback HTTP(S) and optional /v1; no credentials/query/hash/LAN. Atomic refresh conflicts and invalid catalogs preserve ownership. Not remote-node support. / 仅环回，冲突及坏目录保护已有，非远端支持。 |
| Implemented locally / 本地已实现 | [Text adapter](../features/runtime/user-managed-chat.ts), [Compare route](../app/api/compare/route.ts), endpoint tests above | Actual model, finish, provider usage, first/visible-token timing and abort exist. Concurrent work also added optional provider-reported native decode TPS, not independently measured engine performance. It always sends `max_tokens` and `stream_options`; no alternate-field recovery. No tools, lifecycle management or paid call here. / 有回执与取消；并行开发新增可选的提供方原生解码速率字段，并非独立性能实测。无通用字段重试、工具或托管模型生命周期。 |
| Implemented locally / 本地已实现 | [Model identity](../features/benchmark/model-identity.ts), [identity tests](../tests/benchmark-model-identity.test.ts), [stop tests](../tests/benchmark-run-stop.test.ts) | Requested versus reported model/quantization/context remain distinct; unverified history cannot become a compatible variant. These tests mock providers. / 请求与实际值分开，夹具不等于引擎实测。 |
| Implemented locally / 本地已实现 | [Middleware](../middleware.ts), [loopback tests](../tests/middleware-loopback-origin.test.ts) | Handles NextURL loopback normalization without general remote-origin permission. Existing Host/Origin/8 MiB checks do not prove deployed proxy or all-URL security. / 环回归一化不等于放开远端，也不是部署验收。 |
| Implemented, remaining gap / 已实现但有缺口 | [Model lifecycle](../lib/agent/provider-model-lifecycle.ts), [request policy](../lib/agent/provider-request-policy.ts), [review tests](../tests/competitive-review.test.ts) | Sonnet 4.5 and Gemini 2.5 Pro remain unreviewed; unknown custom models are not universally denied. Exact migration and fast-mode admission still planned, not fixed by source seeds. / 未显式处理新退役与替代路由，观察目录不修改分发。 |
| Implemented, remaining gap / 已实现但有缺口 | [Routing scorecard](../features/providers/workload-routing.ts), [product tests](../tests/competitive-product-train.test.ts) | Missing measured quality excludes routing, but null price alone does not fail a cost ceiling. No effective-date tariff binding. / 质量门禁已有，未知成本和价格日期契约未闭环。 |
| Implemented narrower controls / 较窄实现 | [Process runner](../lib/agent/workspace-process.ts), [scope](../lib/agent/tool-approval-scope.ts), [reconciliation tests](../tests/competitive-reconciliation.test.ts) | Owned-process cancel/human approval is not remote child-graph stop, verified identity or shared-writer fencing. / 本地归属取消不等于远端与身份闭环。 |
| Preview / 预览 | [SWIFT preflight](../features/finetune/swift-worker-safety.ts), [package lineage](../features/workflows/package-lineage.ts) | Preflight, grants and cleanup plans remain non-executing; no new training/package receipt. / 仍是预检与计划，无新增真实执行证据。 |
| Historical evidence / 历史证据 | [Nov 27 handoff](./architecture-refactor-plan.md#2026-11-27-开发交接核对--refactor-handoff) | Documents build, 99 HTTP checks and fixture browser checks; not rerun or promoted today. Compare ownership was fixed there. / 当时构建与界面证据保持日期，本轮不冒充重跑。 |
| Externally gated; production-blocked / 外部门禁与生产阻断 | [Typed train](../features/experiments/release-train.ts), [Nov 21 evidence](./release-evidence/v6.6.15-v6.6.19-post-review-2026-11-21.md) | No independent provider/worker/signing/organization receipts added; public 1.5.1, HOLD / BLOCKED stay. / 无新增独立回执，不提升生产状态。 |

## Roadmap Impact / 路线图影响

Only these eight `nextSlice` values change; objectives, status, historical evidence, milestone count and defaults do not. / 仅八项后续说明变化。

| Owner / 版本 | Priority | Delta / 变化 |
| --- | --- | --- |
| v3.8.1 | P0 | Effective model/host/parameter migrations; mutable aliases are not pinned runs. / 生效迁移，别名不能代替固定型号。 |
| v3.8.2 | P1 | Dated tariff/tier/model evidence, missing-price cost-ceiling policy; no random fallback. / 日期化价格及未知成本处理。 |
| v3.8.3 | P0 | Goal/archive retry, shared-writer ownership, cancellation before reattach. / 目标恢复、写权限及重连前取消。 |
| v3.8.6 | P0 | Retain loopback controls; peer revocation and mixed-worker compatibility. / 保留环回防护，补远端撤销与版本兼容。 |
| v3.8.8 | P1 | Per-model engine/draft/hardware identity and rollback. / 逐模型引擎身份与回滚。 |
| v3.8.9 | P0 | Output-field/usage-field compatibility without budget drift, repeated effects or lost aborts. / 兼容重试保预算、无重复、可取消。 |
| v3.9.0 | P1 | Encoding/parser reindex, page provenance and storage-specific retention. / 编码重建、页码证据及分层保留策略。 |
| v3.9.3 | P1 | Shared workspace/peer revocation, pinned plugins and exact configuration migration. / 共享执行撤销、固定插件及明确迁移。 |

Unchanged prefix, modality and training follow-ups keep their November 23 dates. / 前缀、模态及训练决策未变，保留原日期。

## Rejected Ideas / 未采纳方案

- No automatic paid/default migration, provider retries, scanner activation, dependency/runtime install or training during research. / 不自动改默认、开启重试扫描、安装或训练。
- No random fallback, model self-approval, automatic command rewrite approval or promotion of nightly/experimental features. / 不随机回退、自批或提升实验状态。
- No clinical, mobile-inference or universal zero-retention product claims; no copied speed/score/savings claims. / 不扩大临床、手机推理或全域零保留范围，不转用跑分。
- No historical evidence rewriting, unrelated test relaxation, star-chart restoration, commits, tags or publication. / 不改历史、不放宽无关测试、不恢复 stars 图、不发布。

## Validation / 验证

Node 22.22.2; logs and before-snapshots in `output/competitive-review-2026-12-02/` (local/gitignored). / 原始日志及改前快照仅本地。

| Check / 检查 | Result / 结果 | Evidence / 证据 |
| --- | --- | --- |
| Before-edit full suite / 修改前全量测试 | **526/528 passed; 2 failed; 0 skipped** / 通过 526，失败 2 | `baseline-tests.log` |
| Focused regressions / 定向回归 | **92/92 passed; 0 skipped** / 全部通过 | `focused.log` |
| Final review contract rerun / 报告定稿后复查契约重跑 | **20/20 passed; 0 skipped** / 全部通过 | `final-review-tests.log`; `tsx --test tests/competitive-review.test.ts` |
| After-edit full suite / 修改后全量测试 | **533/535 passed; same 2 failures; 0 skipped** / 仍为相同两项失败 | `full-tests.log`; `npm test` |
| Changed-partition types / 变更分区类型检查 | **7/7 passed**: core-agent, core-finetune, core-scripts, agent-api, agent-ui, admin, app | `typecheck.log`; `npm run typecheck:changed` |
| Review test types / 复查测试类型检查 | **Passed** / 通过 | `test-typecheck.log`; local `tsconfig.tests.json` |
| Source hygiene / 源码卫生检查 | **1,224 files passed** / 通过 | `lint.log`; `npm run lint` |
| Targeted ESLint / 定向 ESLint | **3 changed TypeScript files passed** / 三个变更文件通过 | `targeted-eslint.log` |
| Patch and contract audit / 差异及契约审计 | **Passed**: exactly 8 `nextSlice` edits; other train bytes and registry behavior preserved; empty index; version/package files unchanged from HEAD / 仅八项后续说明变化，保留其他契约，不暂存或改版本 | `diff-check.log`, `audit.json`, `review-only.patch` |

This review adds three tests; other work added tests during the full runs, so the seven-test total increase is not solely this review. Benchmark code and adapter files changed concurrently. `audit.json` separates the ten review-owned files from observed concurrent changes; `review-only.patch` compares those files with their before-snapshots, not with HEAD. Results are run-specific observations of a shared dirty worktree, not acceptance of an immutable final checkout or of all inherited work. / 本轮新增三项测试，全量数量增加七项还包含并行开发。审计分列本轮十个文件与观察到的并行修改，专用补丁以本轮改前快照为基准，不混用 HEAD。各项结果属于运行时观察，不代表冻结版本或全部历史改动已验收。

The before-edit full suite passed **526/528**, no skips. Two inherited failures: [Agent replay](../tests/agent-protocol-lifecycle.test.ts) expects 400 while admission returns 422; [historical batch](../tests/v669-compat-safety.test.ts) incorrectly assumes v6.6.5-v6.6.9 are the last five milestones. Compare ownership now passes; do not repeat the November 23 three-failure status as current. / 修改前两项失败仍是错误码与旧批次定位；Compare 已恢复，不沿用过期“三项失败”。

No live paid inference, independent vendor account, production build, browser smoke, deployed proxy/DNS or remote worker acceptance was performed this turn. Focused mock tests cannot replace these receipts. / 本轮未做真实付费推理、独立账号、构建浏览器或部署网络及远端训练验收。

Delivery / 交付：Local review only, no commit/tag/push/publication. / 仅本地待审，不提交发布。
