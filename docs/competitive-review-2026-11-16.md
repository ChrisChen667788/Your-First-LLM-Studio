# Competitive Review / 竞品复查报告

Review / 复查：**2026-11-16, Asia/Shanghai**. This completes the interrupted November 9 review using sources read on November 16, not a backdated November 9 snapshot. / 本报告接续中断的 11 月 9 日任务，采用 11 月 16 日读取的官方资料，不倒签为 11 月 9 日快照。

Baseline / 基线：[October 26 review / 10 月 26 日复查](./competitive-review-2026-10-26.md) and [November 2 implementation / 11 月 2 日实现](./release-evidence/v6.6.5-v6.6.9-compat-safety-2026-11-02.md). Checked checkout / 检出：`main`, HEAD `3907d7b` plus inherited uncommitted work. **410 source milestones through v6.6.9; public v1.5.1; distribution HOLD; production BLOCKED.** No new numbered releases or production acceptance. / 保留原有未提交工作，不新增编号，不提升生产状态。

## Decision / 结论

The prior five-version source batch is present: native API-wire validation, restricted Kimi account discovery, owned-process cancellation, human approval boundaries and pinned Hub downloads. Do not schedule those again as missing implementations. The remaining P0 work is **signed-prefix/account binding, inbound browser-request enforcement and broader execution ownership**, not a claim that all API, cancellation or URL risks are closed. / 前轮五版本源码已存在，不重复列为尚未开发；剩余 P0 聚焦签名前缀与账号绑定、入站浏览器请求防护及更广执行所有权，不声称所有兼容、取消和 URL 风险已关闭。

This review changes curated source seeds, nine existing `nextSlice` descriptions and documentation only. Runtime dispatch/defaults and deployed policy are unchanged. / 本轮只改来源种子、九项既有后续说明及文档，不改变运行分发、默认值或部署策略。

## Official Delta / 官方变化

All 10 products and 8 providers/Agent references were checked. Dates below identify vendor releases when stated; an undated model-page observation is not a launch date. Stable vendor release, preview feature and gated account access are separate dimensions. / 覆盖 10 个产品与 8 个供应商/Agent；有日期者为官方发布日，无日期页面观察不等于新品发布时间；稳定发布、预览功能和账号准入分别判断。

| Source / 对象 | Verified fact and status / 已查证事实与状态 | Studio decision / 本项目决策 |
| --- | --- | --- |
| LM Studio | [Desktop 0.4.28](https://lmstudio.ai/changelog/lmstudio), Oct 31, and [Bionic 1.2.0](https://lmstudio.ai/changelog/bionic-v1.2.0), Nov 5. Bionic bundles oMLX and carries approvals to forks. / 桌面与 Bionic 分别发布；新增引擎包及分支审批继承。 | Stable references, not measured engine parity. Fork permissions need explicit identity/revocation semantics. / 稳定引用不是引擎实测，分支权限需身份与撤销契约。 |
| Ollama | [0.40.16](https://github.com/ollama/ollama/releases/tag/v0.40.16), Nov 9: explicit Responses truncation and empty catalog arrays. [0.40.17-rc0](https://github.com/ollama/ollama/releases/tag/v0.40.17-rc0) concurrent MLX generation is prerelease. / 截断及空目录修正已稳定，并发改动仍预发布。 | Current Studio probe is Chat Completions, not Responses. No concurrency/performance claim. / 现有探针不覆盖 Responses，不宣称并发性能提升。 |
| Open WebUI | [0.13.3](https://github.com/open-webui/open-webui/releases/tag/v0.13.3), Nov 8: scheduled agents retain terminal/folder and recheck availability. [0.13.1](https://github.com/open-webui/open-webui/releases/tag/v0.13.1) adds opt-in review-model permissions, falling back to approval on errors. / 定时任务绑定环境，自动审查显式开启，失败回人工。 | Preserve human approval; assess context binding and review failure, not automatic local authorization. / 保留人工审批，补上下文及失败验收，不自动授予本地权限。 |
| Jan | [0.8.8](https://github.com/janhq/jan/releases/tag/v0.8.8), Oct 28: browser-origin Trusted Hosts, opt-in API tools and workspace link containment. / 浏览器来源白名单、API 工具显式启用及文件链接边界。 | Distinguish inbound origin checks from outbound SSRF. Test actual routes, not policy fixtures alone. / 区分入站来源与出站 SSRF，验收真实路由。 |
| AnythingLLM | [1.19.0](https://github.com/Mintplex-Labs/anything-llm/releases/tag/v1.19.0), Oct 26: opt-in Docker Lemonade engine, neutralized CSV formulas and capped embed request bodies. / Docker 引擎默认关闭，CSV 公式及请求体防护更新。 | Keep runtime choice explicit; include export/input boundaries in safety acceptance. / 显式选择运行时，将导出和输入边界纳入验收。 |
| Dify | [1.19.0](https://github.com/langgenius/dify/releases/tag/1.19.0), Nov 4: nested invocation traces and v2 packages with transitive workflow dependencies. Old traces are not backfilled. / 嵌套调用追踪与包含传递依赖的 v2 包，不回填旧追踪。 | Plan version/remapping and parent-child trace acceptance; no `.ifpkg` interoperability claim. / 补版本重映射及父子追踪验收，不宣称包互通。 |
| Cherry Studio | [2.2.2](https://github.com/CherryHQ/cherry-studio/releases/tag/v2.2.2), Nov 13: per-app computer-use approval; new installs export skills only after opt-in, removing only owned links when disabled. / 按应用审批，Skill 导出需开启且只清理自建链接。 | Do not adopt its default-on computer use. Preserve scoped grants and ownership-aware cleanup. / 不照搬默认开启电脑操作，保留授权范围及所有权清理。 |
| LLaMA-Factory | [0.9.5](https://github.com/hiyouga/LlamaFactory/releases/tag/v0.9.5) remains the selected stable release. / 稳定引用未变。 | No new worker receipt; federation remains preview-only. / 无新增 worker 回执，联合执行仍仅预览。 |
| ModelScope SWIFT | [4.6.1](https://github.com/modelscope/ms-swift/releases/tag/v4.6.1), Nov 13: no silent checkpoint-plugin restoration, media-path checks, authenticated control messages and Megatron topology preflight. / 不静默恢复插件，补媒体路径、控制通道认证及并行拓扑预检。 | Add restore-time authority and dependency-pinned acceptance before real workers. / 实际 worker 前补恢复权限及固定依赖验收。 |
| LocalAI | [4.12.1](https://github.com/mudler/LocalAI/releases/tag/v4.12.1) remains selected stable; per-hop public-address and pinned-connection controls unchanged. / 逐跳地址与连接绑定规则未变。 | Studio Hub implementation now exists; remaining URL consumers and real CDN/proxy acceptance stay separate. / 本项目 Hub 已实现，其他入口与真实网络验收另列。 |
| OpenAI | [Changelog](https://developers.openai.com/api/docs/changelog): Terra added Oct 26; Agents tool replacement/async compaction Oct 30 remain public beta. Rosalind requires trusted access; [Cyber](https://developers.openai.com/api/docs/models/gpt-6-cyber) requires Daybreak Red approval. / 新目录与 beta 会话语义，特定型号需独立准入。 | Watchlist only. No automatic review, paid tier, default model or deployment change. / 仅观察，不开启自动审查、不变更付费档位、默认模型或部署。 |
| Anthropic | [Nov 9/12 notes](https://platform.claude.com/docs/en/release-notes/overview): Fable 5.2, verified-organization Mythos 5.2, access-gated self-hosted Managed Agents. [Migration rules](https://platform.claude.com/docs/en/models/fable-5-2/whats-new-fable-5-2) require unchanged signed prefixes. / 新型号、受限自托管服务及严格签名前缀。 | Atomic replay is not prefix/account binding. New IDs unreviewed; Dreams remains research preview. / 原子回放不是前缀/账号绑定，新 ID 未评审，Dreams 仍研究预览。 |
| Google | [Changelog](https://aistudio.google.com/docs/changelog): Carbon/Hydrogen GA (Nov 10/12), distinct Decision API, Embedding 2 Preview deprecated and redirected (Nov 6). [2.5 Pro](https://aistudio.google.com/docs/models/gemini-2.5-pro) now deprecated; existing users retain access until planned Dec 1 routing. / 新 GA、独立决策 API；嵌入预览已重定向，2.5 Pro 的路由切换尚待 12 月 1 日。 | Correct the older non-deprecated description. No generic embedding-space equivalence or automatic provider migration. / 修正旧的“未弃用”表述，不泛化向量空间等价或自动迁移。 |
| Qwen | [CLI 0.27.4](https://github.com/QwenLM/qwen-code/releases/tag/v0.27.4), Nov 15: risky-action authorization and temporary directory grants. Unified Agent loop remains experimental; SDK latest is a separate artifact. / 风险授权与临时目录，统一循环仍实验性，SDK 与 CLI 分开。 | No SDK-tag substitution or automatic persistent filesystem access. / 不用 SDK 标签替代 CLI，不自动持久授权目录。 |
| DeepSeek | [Nov 13 update](https://api-docs.deepseek.com/updates/) and [API guide](https://api-docs.deepseek.com/guides/build_a_chatbot/): server-managed web search, URL/file input and safety for `deepseek-flash`; server tool events, citations and refusals need handling. / 服务端工具及事件、引用、拒绝语义。 | Correct the earlier standalone-search-only assessment; adapter, budget and citation work remain planned. / 不再仅按独立搜索端点评估，适配、预算及引用仍待开发验收。 |
| MiniMax | [M3.1/M3 native protocol](https://platform.minimax.io/docs/api-reference/text-anthropic-api) remains constrained; [Nov 10 H3 Image release](https://platform.minimax.io/docs/release-notes/models) is a separate image product. / 文本协议限制延续，H3 Image 是独立图像产品。 | No new text-model admission or image-generation scope; no global M2.x retirement inferred. / 不扩大文本准入或图像范围，不推断 M2.x 全面退役。 |
| Kimi | [Model catalog](https://platform.kimi.com/docs/models): K3.1 Pro is current; users registered before Nov 1 can still use K2.6 and K2.7 Code, with full retirement planned for end-December. / K3.1 Pro 为当前型号，11 月 1 日前注册用户仍可使用指定旧型号，全面下线计划在 12 月底。 | Keep account-catalog checks; the retired-section heading does not override per-model exceptions or prove this account's access. / 保留账号目录检查，“已下线”栏目标题不覆盖型号例外，也不证明当前账号准入。 |
| Zhipu GLM | [GLM-5.3](https://docs.bigmodel.cn/cn/guide/models/text/glm-5.3) remains text-only, thinking-required, with account-history-dependent protocol access. / 文本模态、强制思考及账号相关协议限制未变。 | No new vision or account acceptance; retain current restrictions. / 无新增视觉或账号验收，保留约束。 |

Additional modality boundary / 补充模态边界：[Hydrogen model guide](https://aistudio.google.com/docs/models/gemini-4-hydrogen) separates the unified context from default synchronous output and opt-in long decode. [3.1 Pro](https://aistudio.google.com/docs/models/gemini-3.1-pro-preview) still says preview. Neither a GA sibling nor vendor image/video generation proves Studio native-media evaluation. / 统一上下文、默认同步输出和可选长解码不同；同系列 GA 不会提升另一个预览型号，也不证明本项目原生多模态评测。

## Repository Reconciliation / 仓库核对

| State / 状态 | Code, route and evidence / 代码、路由与证据 | Remaining boundary / 剩余边界 |
| --- | --- | --- |
| Implemented locally / 本地已实现 | [Native wire](../lib/agent/anthropic-wire.ts), [dispatch](../lib/agent/providers.ts), [capabilities](../lib/agent/provider-capabilities.ts), [capability route](../app/api/providers/capabilities/route.ts), [v669 tests](../tests/v669-compat-safety.test.ts) | Official-host API version is opt-in; restricted Kimi requires current account catalog. Unknown watchlist IDs are **not universally blocked from custom dispatch**. No new account/inference receipt. / 官方版本显式选用，Kimi 受限型号需账号目录；未知观察型号并非全局禁止自定义分发，没有新增真实推理回执。 |
| Implemented locally / 本地已实现 | [Process runner](../lib/agent/workspace-process.ts), [tools](../lib/agent/server-tools.ts), [turn lifecycle](../features/agent/turn-lifecycle.ts), [decision route](../app/api/agent/tool/decision/route.ts) | Owned POSIX process cancellation and approval revocation are tested. Not remote child-graph stop, rollback or complete filesystem sandbox certification. / 已测归属进程取消及审批撤销，非远程子图取消、回滚或完整沙箱认证。 |
| Implemented locally / 本地已实现 | [Artifact transport](../features/models/artifact-http.ts), [acquisition](../features/models/model-acquisition.ts), [Hub metadata](../features/models/hub-transfer-session.ts), [acquisition route](../app/api/models/acquisitions/route.ts) | Per-hop DNS/socket pinning, scoped credentials, bounded ranges; required proxies fail closed. Not every URL consumer or independent public CDN/TLS acceptance. / 逐跳绑定及有界传输已实现；强制代理路径拒绝，非全站或真实公网验收。 |
| Source-review gap / 源码复查缺口 | [Network policy rehearsal](../features/models/server-network-policy.ts), [instance registry](../features/models/server-instance-registry.ts), decision route above | The rehearsal evaluates supplied scenarios. The inspected decision route parses JSON and forwards a signal, without an application-level Host/Origin guard. No browser exploit or deployed-proxy audit performed. / 策略演练只判定场景；所查审批路由未见应用层 Host/Origin 校验，未执行浏览器利用或代理部署审计。 |
| Planned / 计划 | [Replay](../features/agent/replay-validation.ts), [cache](../features/agent/interaction-cache.ts), [response transport](../lib/agent/provider-response.ts) | Atomic tool exchanges preserve signed blocks, but are not durable account/full-prefix bindings or native compaction. New server-tool event and billing contracts need explicit adaptation. / 原子交换及签名保真不等于账号/完整前缀绑定、原生压缩或新工具协议适配。 |
| Implemented narrower contract / 实现范围较窄 | [Runtime conformance](../features/runtime/openai-compatible-conformance.ts), [route](../app/api/runtime/openai-conformance/route.ts), [tests](../tests/runtime-conformance-continuation.test.ts) | Bounded model discovery and Chat Completions checks exist; not Responses truncation conformance or prerelease engine throughput. / 有目录及聊天探针，没有 Responses 截断或预发布引擎吞吐验收。 |
| Planned / 计划 | [Workflow executors](../features/workflows/node-executor-registry.ts), [reducer](../features/workflows/execution-reducer.ts), [closure tests](../tests/workflow-execution-closure.test.ts) | Existing typed execution/recovery is not transitive package interoperability, external nested traces or exact nested billing. / 既有执行恢复不等于包互通、外部嵌套追踪或精确计费。 |
| Preview / 预览 | [Training worker support](../features/finetune/backend-recovery.ts), [preflight](../features/finetune/training-execution-plan.ts), [artifact recovery](../lib/finetune/recovery-service.ts), [tests](../tests/finetune-backend-recovery.test.ts) | MLX worker and artifact checks exist; no executable SWIFT/LLaMA-Factory worker here, no exact MLX optimizer/cursor resume. SWIFT security fixes are not inherited automatically. / 有 MLX 及工件检查，无两类联合 worker、精确续训，也不会自动继承上游修复。 |
| Implemented / 已实现 | [Source registry](../features/competitive/source-registry.ts), [GET route](../app/api/competitive/registry/route.ts), [review tests](../tests/competitive-review.test.ts) | GET does not overwrite operator-persisted reviews. Curated claim hashes are not fetched-page receipts; source refresh cannot auto-approve facts. / 不覆盖操作员记录，整理声明摘要非抓取回执，抓取不自动批准事实。 |
| Externally gated / 外部门禁 | [Typed release train](../features/experiments/release-train.ts), November 2 evidence above | Independent account, runtime, worker, signing and organization receipts remain absent from this review. Distribution HOLD; production BLOCKED. / 本轮未提供独立账号、运行时、worker、签名或组织回执，生产仍阻断。 |

## Roadmap Impact / 路线图影响

Only the following existing `nextSlice` values change. Milestone objectives, scope, acceptance history, status, count and public version stay unchanged. `v3.8.8` retains its October 12 follow-up. / 仅修改下列后续说明；目标、范围、历史验收、状态、数量及公开版本不变，v3.8.8 保留旧日期。

| Owner / 所属版本 | Priority | Acceptance delta / 验收变化 |
| --- | --- | --- |
| v3.8.1 | P0 | Retain implemented wire/account controls; assess exact-model lifecycle and future routing. / 保留已实现兼容与准入，补具体型号生命周期及未来路由。 |
| v3.8.3 | P0 | Nested execution/trace ownership; approval revocation across actors/forks, no timeout auto-grant. / 嵌套执行归属、跨分支撤销，超时不自动授权。 |
| v3.8.4 | P0 | Complete signed-prefix/account binding, observable async compaction and separate billing. / 完整前缀绑定、可观察异步压缩及独立核算。 |
| v3.8.6 | P0 | Actual inbound Host/Origin enforcement, input/export bounds and remaining URL/path consumers. / 真实入站防护、输入导出边界及剩余 URL/路径入口。 |
| v3.8.7 | P1 | Exact modality, synchronous/long-decode budgets and non-chat Decision APIs. / 精确模态、输出预算及独立决策接口。 |
| v3.8.9 | P1 | Responses-specific truncation/empty-catalog tests alongside existing engine receipts. / 补 Responses 语义，保留原引擎证据要求。 |
| v3.9.0 | P1 | Hosted server-tool citations/usage plus explicit embedding-space migration. / 托管工具引用/用量及明确的向量空间迁移。 |
| v3.9.2 | P1 | Checkpoint-restored execution authority, media/control paths and pinned topology. / 检查点恢复执行权限、媒体/控制路径及固定拓扑。 |
| v3.9.3 | P1 | Transitive package lineage, temporary grants and owned-resource cleanup. / 传递依赖来源、临时授权及归属资源清理。 |

## Rejected Ideas / 未采纳方案

- No automatic model switch, paid inference, worker install, training or vendor runtime upgrade. / 不自动换模型、调用付费推理、安装 worker、训练或升级运行时。
- No copying default-on computer use, model self-approval or permissive tool-argument coercion into protected execution. / 不照搬默认电脑操作、模型自批或宽松参数转换。
- No blanket Kimi retirement, universal Gemini reindex exemption, or promotion of preview/gated models to accepted runtime support. / 不全量判定 Kimi 退役、不泛化免重建索引、不提升预览或受限型号状态。
- No new media/voice/decision product line ahead of compatibility and safety. / 兼容和安全前不新增媒体、语音或决策产品线。
- No vendor speed/score/cost claims converted to Studio measurements; no fixture converted to external production proof. / 厂商性能、分数与价格不是本项目实测，夹具不是生产回执。
- No rewriting historical reports, replacing operator records, restoring the star chart, committing or publishing. / 不改写历史报告、不覆盖操作员记录、不恢复 stars 图、不提交发布。

## Validation / 验证

Environment / 环境：Node **22.22.2**, local working tree on **2026-11-16**. Raw logs / 原始日志：`output/competitive-review-2026-11-16/` (local, gitignored / 仅本地、不纳入 Git)。

| Check / 检查 | Result / 结果 | Evidence / 证据 |
| --- | --- | --- |
| Seven focused suites / 七组定向回归 | **100/100 passed**, none skipped / 全通过、无跳过 | `focused.log` |
| Full `npm test` / 全量测试 | **440/440 passed**, none skipped / 全通过、无跳过 | `full-tests.log` |
| `npm run typecheck:changed` | **7/7 partitions passed** / 七分区通过：core-agent, core-finetune, core-scripts, agent-api, agent-ui, admin, app | `typecheck.log` |
| `npm run lint` | **1,143 files passed** source hygiene / 源码规范通过；该命令不替代上列类型检查 | `lint.log` |
| Targeted ESLint / 定向 ESLint | **3 changed TypeScript files passed**, exit 0 / 三个本轮改动文件通过 | `targeted-eslint.log` |
| Train and Git checks / 计划与 Git 核对 | **Only 9 `nextSlice` values changed** against pre-review snapshots; all other train bytes preserved; `git diff --check` passed; index empty; public version/package files unchanged from HEAD. / 对比本轮前快照，仅九处后续说明改变；其余计划内容不变，差异检查通过，暂存区为空，版本及包文件未变。 | `audit.json`, `diff-check.log`, `before/` |

The initial focused run passed 97/100. Three assertions still described the October review (model lifecycle and controls now implemented); they were updated to the checked sources/current code before the successful rerun. No failures were hidden or tests skipped. / 首轮 97/100，三项断言仍描述旧复查中的生命周期及尚未实现状态，按已查官方资料和当前源码修正后重跑通过；保留失败日志 `focused-initial.log`，未隐藏失败或跳过测试。

Focused suites / 定向测试：`competitive-review`, `competitive-roadmap`, `competitive-product-train`, `v669-compat-safety`, `v6.6-provider-response-lifecycle`, `agent-protocol-lifecycle`, `provider-model-lifecycle` under `tests/*.test.ts`, using `node --import tsx --test`. The review test also checks all 18 source rows, local report links and the no-star-chart decision. / 七组测试覆盖来源及计划契约、兼容安全和协议生命周期；另检查 18 项来源覆盖、本地文档链接及不展示 stars 图的决定。

Coverage limits / 范围限制：Public first-party documentation only, not authenticated vendor sessions. No live model call, new production build, browser smoke, deployed origin/proxy test, external training or production acceptance in this review. November 2 build/HTTP/browser records remain historical. / 仅公开官方资料，未登录供应商或调用模型；本轮不提供新构建、浏览器、部署网络、真实训练或生产验收，11 月 2 日记录保持历史日期。

Delivery / 交付：Local review changes only; no commit, tag, GitHub/ModelScope push or publication. / 仅本地待审阅，不提交、不打标签、不推送发布。
