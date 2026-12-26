# Competitive Review / 竞品复查报告

Review / 复查：**2026-11-23, Asia/Shanghai**. First-party sources were checked on this date; a page observation is not a release date or account-access receipt. / 官方资料以当日读取为准；页面观察不等于发布日期或账号准入回执。

Baseline / 基线：[November 16 review / 上次复查](./competitive-review-2026-11-16.md), [v6.6.10-v6.6.14](./release-evidence/v6.6.10-v6.6.14-request-boundary-2026-11-21.md) and [v6.6.15-v6.6.19](./release-evidence/v6.6.15-v6.6.19-post-review-2026-11-21.md), both November 21. Checkout / 检出：`main`, HEAD `3907d7b` plus inherited uncommitted work. **420 source milestones through v6.6.19; public 1.5.1; distribution HOLD; production BLOCKED.** / 保留已有未提交工作，不新增版本、不提升生产状态。

## Decision / 结论

Both November 21 source batches exist. Inbound request checks, scoped tool approvals, Responses probes, hosted-search adaptation, embedding identity, SWIFT preflight and package grants are not missing implementations. Their remaining boundaries are **exact provider protocol, authenticated actor/payer identity, native reasoning-prefix rules, nested cancellation and deployed execution authority**. / 两批源码已落地，不重复排期；后续重点为精确协议、可验证身份与付款方、原生推理前缀、嵌套取消及实际部署执行权限。

This review changes 18 curated source records, ten existing `nextSlice` descriptions, documentation and tests only. It does not change inference dispatch, defaults, dependencies or production policy. **The full baseline suite was already failing before these edits: 437/440 passed, three failed.** Focused passes must not be presented as a green full suite. / 本轮仅改来源、十项后续说明、文档及测试，不改推理分发、默认值、依赖或生产策略；修改前全量基线已有三项失败，不以局部通过替代全量结果。

## Official Delta / 官方变化

All 10 products and 8 provider/Agent references were checked. Stable vendor releases, preview/beta features, deprecated routes and gated accounts are separate labels; none establishes Studio acceptance. / 共 18 项；稳定版、预览特性、弃用路由及账号门禁分别标记，均不自动成为本项目验收。

| Source / 对象 | Verified delta and status / 已查证变化与状态 | Studio decision / 本项目决策 |
| --- | --- | --- |
| LM Studio | [Desktop 0.4.28](https://lmstudio.ai/changelog/lmstudio) unchanged; [Bionic 1.2.2](https://lmstudio.ai/changelog/bionic-v1.2.2), Nov 20, adds remote skill installation and recovery fixes. [1.2.1 notes](https://lmstudio.ai/changelog) keep headless assistant API opt-in beta and external API models experimental. / 桌面版本不变；远端安装与恢复更新，beta/实验功能不能随应用版本晋级。 | Remote approvals, project instructions and model/reasoning switches need scoped recovery acceptance; bundled engines are not local performance evidence. / 补远端授权与恢复，不宣称引擎性能。 |
| Ollama | [0.40.17](https://github.com/ollama/ollama/releases/tag/v0.40.17) is now observed stable, superseding the prior rc-only observation: Apple Silicon concurrency, deferred tools and JSON Schema handling. Release/asset timestamps differ, so no inferred release date. / 本次已稳定，不倒改上次预发布快照；不推测发布日期。 | Stable upstream does not prove Studio throughput or complete schema/protocol compatibility. / 稳定发布不是本项目吞吐或完整兼容验收。 |
| Open WebUI | [0.13.4](https://github.com/open-webui/open-webui/releases/tag/v0.13.4), Nov 17: Tether replaces Direct Connections. Supported terminal workspaces fail closed into a sandbox; stdio MCP commands run outside it as the user. / 终端与 MCP 隔离边界不同，受 Tether 版本及系统限制。 | Separate remote terminal, stdio MCP and connector authority; do not advertise a universal sandbox. / 分别验收终端、MCP 与连接器权限。 |
| Jan | [0.8.8](https://github.com/janhq/jan/releases/tag/v0.8.8) remains selected stable; trusted origins, opt-in tools and path containment unchanged. / 稳定引用与防护方向未变。 | Studio middleware now exists; deployed proxy/identity acceptance remains separate. / 入站中间件已有，代理与身份验收仍待补。 |
| AnythingLLM | [1.20.0](https://github.com/Mintplex-Labs/anything-llm/releases/tag/v1.20.0), Nov 17: per-server opt-in MCP identity forwarding, configurable timeouts, paginated tools; editable email approval pauses its timer. / 身份透传显式启用，工具分页，编辑审批期间暂停计时。 | Forwarded context is not authenticated identity; approval must bind the edited action. / 上下文透传非身份认证，审批须绑定编辑后的动作。 |
| Dify | [1.20.0](https://github.com/langgenius/dify/releases/tag/1.20.0), Nov 18: OTLP HTTP/protobuf, not gRPC; opt-in malware scanning blocks unavailable verdicts by default; verified HITL and scoped PATs. OpenShell Home Snapshots removed. / 遥测协议、扫描失败策略、人工节点身份及沙箱兼容发生实质变化。 | Plan scanner-before-extraction with data-egress consent, signed callback verification and exact telemetry transport; do not imply retroactive traces or removed-format support. / 补提取前扫描、外发同意、签名回调与精确协议，不回填旧证据。 |
| Cherry Studio | [2.2.3](https://github.com/CherryHQ/cherry-studio/releases/tag/v2.2.3), Nov 19: command-risk parsing and richer approval context; unmatched commands may run automatically, mandatory denials remain in Full Access. / 改进命令风险与审批信息，但未命中规则的命令可自动运行。 | Keep Studio human-only approval; reject copying that automatic default. / 保留人工授权，不照搬自动执行默认值。 |
| LLaMA-Factory | [0.9.5](https://github.com/hiyouga/LlamaFactory/releases/tag/v0.9.5) remains selected stable. / 稳定引用未变。 | Federation remains preview-only without an executable worker receipt. / 无真实 worker 回执，联合执行仍预览。 |
| ModelScope SWIFT | [4.6.1](https://github.com/modelscope/ms-swift/releases/tag/v4.6.1) unchanged since Nov 13; restore plugins, media/control paths and topology remain the security focus. / 稳定引用未变。 | Local preflight now exists; it is not worker execution or replay-resistant control-channel acceptance. / 已有预检，不等于实际执行或控制消息抗重放验收。 |
| LocalAI | [5.0.1](https://github.com/mudler/LocalAI/releases/tag/v5.0.1), Nov 20: preserves the previous model until replacement verification and tightens wait/wake-up grants. `dev-master` remains unsupported prerelease. / 稳定版保护旧模型与唤醒授权，开发分支不提升为稳定。 | Existing `.part` promotion needs failure/crash recovery tests, not a duplicate feature; no platform-parity claim. / 补替换失败与崩溃验收，不重复造功能或宣称跨平台一致。 |
| OpenAI | [Nov 17 changelog](https://developers.openai.com/api/docs/changelog): GPT-6.2 Astra/Sol support both chat and Responses, but tools only through Responses. [Reasoning guide](https://developers.openai.com/api/docs/guides/latest-model?model=gpt-6.2-astra) requires dropping reasoning for specified prefix/model/end-user-organization changes. / 工具协议及推理复用有严格边界；Agents 仍 public beta，专项模型另有准入。 | Add watchlist IDs only. Generic Studio Chat Completions dispatch is not compatible tool execution; local cache hashing is not native reasoning validation. / 仅更新观察目录，不自动启用工具或推理复用。 |
| Anthropic | [Nov 17 notes](https://platform.claude.com/docs/en/release-notes/overview) and [billing connections](https://platform.claude.com/docs/en/manage-claude/oauth-apps/organization-billing-connections): linked organization billing is beta. Operator credentials can select linked payer profiles; OAuth connections are payer-scoped. / 关联计费为 beta，操作员凭证与付款方连接权限不同。 | Verify payer consent, binding and revocation before any billing change. Credential digests do not prove this. Fable/Mythos native-prefix/account gates and Dreams research preview remain. / 付款方需同意与撤销机制，不由本地摘要代替。 |
| Google | [Changelog](https://aistudio.google.com/docs/changelog): Neon GA Nov 18; [tool retrieval](https://aistudio.google.com/docs/tool-retrieval) Preview Nov 19 requires Interactions v1beta, not generateContent. [2.5 Pro](https://aistudio.google.com/docs/models/gemini-2.5-pro) deprecated; Dec 1 routing remains future. / GA 型号、预览工具协议与未来路由切换分开。 | [Neon budgets](https://aistudio.google.com/docs/models/gemini-4-neon): unified context is not default synchronous output or opt-in long decode. Deferred schemas confer no execution permission. / 分开上下文及输出预算，延迟发现不授予执行权。 |
| Qwen | [CLI 0.28.4](https://github.com/QwenLM/qwen-code/releases/tag/v0.28.4), Nov 22, stable: session-owned admission locks, private state and conflict-preserving command migration. SDK preview/nightly artifacts are separate. / CLI 稳定版本与 SDK 预览分开；会话锁、私有目录及迁移冲突保护更新。 | Add session ownership/migration acceptance, not automatic persistent filesystem grants. / 验收会话归属与迁移，不自动持久授权。 |
| DeepSeek | [API updates](https://api-docs.deepseek.com/updates/) retain the Nov 13 server-managed search/read-URL/file and safety contract. / 本次未见新增实质文本协议变化。 | Studio's opt-in search adapter now exists; complete refusal/safety events and live-account acceptance remain open. / 不再列为未开发，完整事件与真实账号仍待验收。 |
| MiniMax | [Native-compatible protocol](https://platform.minimax.io/docs/api-reference/text-anthropic-api) unchanged: M3.1 requires thinking, ignores sampling settings and omits `service_tier` support. [H3 release](https://platform.minimax.io/docs/release-notes/models) is separate image scope. / 原有限制延续，不扩展图像产品线。 | Protocol-list omission of M2.x is not global retirement; no new paid/default migration. / 不推断全面退役，不自动迁移。 |
| Kimi | [Catalog](https://platform.kimi.com/docs/models) unchanged: K3.1 Pro current; pre-Nov 1 registered users can continue specified K2 models until planned end-December retirement. / 旧账号例外与计划退役仍有效。 | Preserve per-account checks; do not mark all users retired early. / 保留账号级判断，不提前全量下线。 |
| Zhipu GLM | [GLM-5.3](https://docs.bigmodel.cn/cn/guide/models/text/glm-5.3) unchanged: text-only, required thinking and subscription-history-dependent protocol access. / 文本模态、强制思考及订阅历史约束未变。 | No vision entitlement or new runtime acceptance inferred. / 不推断视觉权限或本项目兼容已通过。 |

## Repository Reconciliation / 仓库核对

The following are source-level findings plus isolated local tests, not authenticated vendor, browser-deployment or production receipts. / 以下为源码核对与隔离测试，不是厂商账号、浏览器部署或生产回执。

| State / 状态 | Code and route / 代码与路由 | Remaining boundary / 剩余边界 |
| --- | --- | --- |
| Implemented locally / 本地已实现 | [Cache binding](../lib/agent/prompt-cache-binding.ts), [compaction](../features/agent/context-compaction.ts), [dispatch](../lib/agent/providers.ts) | Credential/endpoint/model/prefix digests and local atomic trimming exist. Tool definitions are not a complete native signed prefix; organization/payer identity is not authenticated. Zero billed tokens describes local trimming only. / 有摘要和本地裁剪，不是原生完整前缀、付款方或压缩计费证明。 |
| Implemented locally / 本地已实现 | [Approval scope](../lib/agent/tool-approval-scope.ts), [tools](../lib/agent/server-tools.ts), [decision route](../app/api/agent/tool/decision/route.ts) | Human-only actor/workspace-scoped grants and owned-process cancellation exist. Raw credentials/cookies/origin are scope inputs, not verified identities; anonymous same-origin requests can share an actor. Nested remote stop/resume remains planned. / 已有本地作用域与取消，未实现真实身份或远端子图控制。 |
| Implemented locally / 本地已实现 | [Middleware](../middleware.ts), [artifact transport](../features/models/artifact-http.ts), [acquisition](../features/models/model-acquisition.ts) | Mutating `/api` and `/v1` routes check Host/Origin/fetch-site and 8 MiB bodies; Hub has pinned addresses and verified `.part` promotion. Not all GET/URL consumers, deployed proxy identity or sandbox enforcement. / 入站写操作与 Hub 已有防护，不代表所有入口和部署环境。 |
| Implemented narrower contract / 较窄实现 | [Admission](../features/agent/request-admission.ts), [decision route](../app/api/providers/decision/route.ts) | Text-only admission and 4,096/16,384 output caps are local policy, not vendor Decisions or arbitrary native multimodal execution. / 本地文本准入与输出上限，不是厂商决策执行或多模态支持。 |
| Implemented local probes / 本地探针 | [Runtime conformance](../features/runtime/openai-compatible-conformance.ts), [route](../app/api/runtime/openai-conformance/route.ts) | Responses completion/usage and explicit overflow checks now exist after exact-model and chat prerequisites. Generic Agent dispatch still uses Chat Completions; probe passes are not whole-protocol acceptance. / 探针已有，不代表通用 Agent 已走 Responses。 |
| Implemented opt-in adapter / 显式适配 | [DeepSeek Responses](../lib/agent/deepseek-responses.ts), [provider transport](../lib/agent/provider-response.ts) | Bounded, no-redirect completed-response search separates safe citations and server-tool counts from tokens. Full streaming refusal/safety events, file scope and account acceptance are not established. / 有界搜索及引用用量拆分已实现，完整协议与账号仍待验收。 |
| Implemented local gates / 本地门禁 | [Embedding identity](../features/retrieval/embedding-space-contract.ts), [enterprise service](../features/retrieval/enterprise-service.ts), [route](../app/api/retrieval/enterprise/route.ts) | Endpoint/model/dimensions/revision digests and reindex gates exist. Caller-supplied principal headers are not an external IdP; new malware scanning/egress policy is planned. / 已有索引身份门禁，外部身份和提取前扫描另列。 |
| Preview; non-executing / 预览且不执行 | [SWIFT preflight](../features/finetune/swift-worker-safety.ts), [route](../app/api/finetune/swift-worker-preflight/route.ts) | Plugin allowlist, media realpath, HMAC timestamp and topology preflight exist. No executable SWIFT worker, nonce-consumption ledger or independently attested package pins. / 有预检，无真实 worker、nonce 抗重放账本或独立依赖证明。 |
| Implemented non-executing plans / 本地非执行计划 | [Package lineage](../features/workflows/package-lineage.ts), [route](../app/api/workflows/packages/lineage/route.ts) | Closure/mapping digests, temporary grants, revocation and owned cleanup plans exist. Manifest references are caller assertions; no external package-byte verification or actual deletion is proved. / 有依赖摘要和授权，不代表已验证外部包字节或执行资源删除。 |
| Implemented; externally gated / 已实现但外部受限 | [Source registry](../features/competitive/source-registry.ts), [GET](../app/api/competitive/registry/route.ts), [release train](../features/experiments/release-train.ts) | Read-only GET preserves operator reviews; curated digests are not fetched-page receipts. No new account/runtime/worker/signing/organization acceptance; HOLD / BLOCKED unchanged. / 不覆盖持久记录，整理摘要不是抓取证据，不提升生产状态。 |

The new [reconciliation tests](../tests/competitive-reconciliation.test.ts) exercise ten bounded contracts using temporary storage and mocked HTTP, with environment/mock cleanup. They intentionally expose narrower behavior rather than claiming an authenticated multi-user system. / 十项新增测试使用临时目录与模拟 HTTP，并恢复环境和 mock；测试有意说明现有实现边界，不声称多用户认证已闭环。

## Roadmap Impact / 路线图影响

Only ten existing `nextSlice` fields change. Objectives, scope, acceptance history, status, count and public version remain unchanged. / 仅改十项后续说明，其余字段及版本状态不变。

| Owner / 所属版本 | Priority | Remaining acceptance / 后续验收 |
| --- | --- | --- |
| v3.8.1 | P0 | Exact model/protocol and tool dispatch, distinct from discovery/probes. / 精确型号、协议与工具分发，不以发现或探针代替。 |
| v3.8.3 | P0 | Verified actor/edited-action binding, nested stop/resume and wake-up grants; never timeout auto-approval. / 身份、编辑动作绑定及嵌套取消，超时不授权。 |
| v3.8.4 | P0 | Complete native reasoning prefix, organization/payer consent/revocation and observable compaction. / 原生前缀、组织付款方同意撤销及可观察压缩。 |
| v3.8.6 | P0 | Real proxy/request/URL acceptance and separate terminal/MCP execution boundaries. / 真实代理与 URL 验收，分开终端及 MCP。 |
| v3.8.7 | P1 | Protocol-specific preview features and exact modality/output budgets; no media/world scope expansion. / 精确预览协议、模态与输出预算，不扩展生成世界产品线。 |
| v3.8.8 | P1 | Failed replacement/crash recovery preserving prior verified model and pinned engine compatibility. / 替换失败保护旧模型，补引擎兼容与崩溃验收。 |
| v3.8.9 | P1 | Deferred tools/JSON Schema plus real Responses overflow/runtime receipts. / 延迟工具、Schema 与真实运行时证据。 |
| v3.9.0 | P1 | Full hosted-search semantics, index migration and opt-in fail-closed scanning with egress consent. / 完整托管搜索、索引迁移及显式扫描外发策略。 |
| v3.9.2 | P1 | Real pinned workers, replay-resistant control channels and calibrated decision-task evaluation. / 真实固定依赖 worker、抗重放及决策评测校准。 |
| v3.9.3 | P1 | Executable package lineage, signed verified HITL, scoped tokens and exact OTLP transport. / 实际包执行、验证签名的人工节点、作用域令牌与遥测协议。 |

## Rejected Ideas / 未采纳方案

- No automatic paid-model/default migration, linked-billing activation, worker installation, training or runtime upgrade. / 不自动换付费模型、启用关联计费、安装训练或升级运行时。
- No unmatched-command auto-approval, model self-approval or assumption that stdio MCP inherits a terminal sandbox. / 不自动批准未命中规则的命令，不把终端沙箱泛化到 MCP。
- No document uploads to a scanner without explicit data-egress consent; an opt-in vendor feature is not automatically enabled locally. / 无外发同意不送检，上游可选特性不自动开启。
- No new world-generation, voice, video or presentation product line ahead of current compatibility and safety acceptance. / 不在兼容与安全前扩大世界生成、音视频或演示文稿产品线。
- No premature Kimi retirement, universal embedding-space equivalence or vendor benchmark claims as local/production evidence. / 不提前全量下线、不泛化向量空间、不把厂商跑分当本项目证据。
- No rewriting historical reports, relaxing unrelated failing tests, replacing operator reviews, restoring star charts or publishing. / 不改历史证据、不放宽无关失败断言、不覆盖记录、不恢复 stars 图、不发布。

## Validation / 验证

Environment / 环境：Node **22.22.2**, local working tree on 2026-11-23. Raw logs / 原始日志：`output/competitive-review-2026-11-23/` (local, gitignored / 仅本地，不入 Git)。

| Check / 检查 | Result / 结果 | Local evidence / 本地证据 |
| --- | --- | --- |
| Full suite before edits / 修改前全量基线 | **437/440 passed, 3 failed**, zero skipped / 三项失败，无跳过 | `baseline-tests.log`, `baseline-ownership.json` |
| Seven focused suites / 七组定向回归 | **81/81 passed**, zero skipped, including ten new reconciliation cases / 包含十项新增边界测试 | `focused.log`, `reconciliation-tests.log` |
| Full suite after edits / 修改后全量 | **447/450 passed, same 3 failed**, zero skipped / 仍为同三项失败，无跳过 | `full-tests.log`, `audit.json` |
| `npm run typecheck:changed` | **7/7 partitions passed**: core-agent, core-finetune, core-scripts, agent-api, agent-ui, admin, app / 七分区通过 | `typecheck.log` |
| Separate test-file typecheck / 两个本轮测试文件类型检查 | **Passed**, using the repository ES2017 target / 按仓库编译目标通过 | `test-typecheck.log`, `tsconfig.tests.json` |
| `npm run lint` | **1,173 source files passed** hygiene checks; not a substitute for typechecking / 源码规范检查通过，不替代类型检查 | `lint.log` |
| Targeted ESLint / 定向 ESLint | **4 changed TypeScript files passed**, exit 0 / 四个本轮文件通过 | `targeted-eslint.log` |
| AST and worktree audit / AST 与工作区核对 | Only **10 `nextSlice` values** changed; other train bytes and registry behavior preserved. All **202 unrelated baseline files** unchanged by hash. HEAD and version/package files unchanged; index empty; diff check passed. / 仅十处计划值变化，保留其余内容与无关改动 | `audit.json`, `audit.mjs`, `before/`, `review-only.patch`, `diff-check.log` |

Focused suites / 定向测试：`competitive-review`, `competitive-reconciliation`, `competitive-roadmap`, `competitive-product-train`, `runtime-conformance-continuation`, `v6.6-provider-response-lifecycle`, `provider-model-lifecycle` under `tests/*.test.ts`, run with `node --import tsx --test`. The three inherited failing suites are not hidden: they are included in both full-suite runs above. / 定向测试按本轮契约选择；三组已有失败仍包含在前后两次全量测试，不隐去、不跳过。

Initial harness results are retained: the new reconciliation file first passed 7/10; two cases used an unavailable Node 22 environment-mocking helper and one assumed `manual` redirects instead of the implementation's stricter `error`. Explicit environment restoration and the correct redirect expectation resolved them. A separate typecheck caught the review regex `s` flag under ES2017; an equivalent `[\s\S]` expression fixed it without changing behavior. / 保留首轮 7/10 日志；修正测试环境恢复及重定向预期后十项通过，另修正编译目标不支持的正则标志，不更改产品代码或放宽断言。Logs / 日志：`reconciliation-initial.log`, `test-typecheck-initial.log`.

Baseline failures, reproduced before edits / 修改前已复现的三项失败：

1. [Agent HTTP replay test](../tests/agent-protocol-lifecycle.test.ts): expected 400, received 422 after text-only admission; the first request remains rejected. The assertion stops before its second route check. / 原预期 400，实际 422，仍拒绝请求；未执行到第二路由断言，不能声称该测试全通过。
2. [Feature ownership](../tests/v16-feature-ownership.test.ts): `compare-copy-contract` expects `/api/benchmarks` text in the root workbench, while the current extraction places it in [workbench copy](../features/compare/workbench-copy.ts). / 文本归属检查未适配提取后的文件位置；不是已证实的运行行为退化。
3. [v669 train test](../tests/v669-compat-safety.test.ts): an old last-five assertion expects v6.6.5-v6.6.9, but the inherited train ends at v6.6.19. / 旧测试仍假定前轮是最后五项，当前已有后续批次。

These tests and their owned implementation were not changed to make this review green. They require a separate, contract-aware maintenance decision. / 本轮不为变绿修改这些测试或所属实现；应单独核定错误码、文件归属及历史批次断言契约。

Coverage limits / 范围限制：No live paid inference, vendor account session, production build, browser smoke, deployed proxy/DNS test, remote worker or production acceptance. November 21 static results remain historical; new isolated tests add local evidence only. / 未调用付费模型、登录厂商账号、执行生产构建、浏览器或部署网络验收、远端训练与生产验收；新增测试只补本地证据。

Delivery / 交付：Local review only. No commit, tag, GitHub/ModelScope push or publication. / 仅本地待审，不提交、不打标签、不推送发布。
