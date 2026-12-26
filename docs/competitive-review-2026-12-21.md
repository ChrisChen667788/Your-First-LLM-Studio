# Competitive review / 竞品复查 · 2026-12-21

**Scope / 范围**: [Dec 14 review](./competitive-review-2026-12-14.md) → Dec 21, 2026 (Asia/Shanghai). Working tree based on `bb61c46`, including local changes. All 18 official sources rechecked; **12 updated, 6 retained**. Dates refer to the review unless attributed to a release. A catalog observation is not a launch date or an account probe.
本轮逐一核对 10 个产品、8 个模型或智能体供应商。12 条官方记录有影响决策的更新，6 条维持原判断。上次复查当日稍后可见的更新也计入本次差异。

**Decision / 结论**: Keep the [post-50 schedule](./iteration-plan-after-50-2026-12-18.md). W07 comes next. A reconnect must not repeat an uncertain operation, and a matching model name must not certify a matching run.
沿用 12 月 18 日排期，下一批仍处理断线、重启和换盘。原操作结果未知时先核对，不自动重发；名称相同也不能直接复用成绩。

| Time / 时间 | What changed / 对旧结果的影响 |
| --- | --- |
| Dec 14 | [DeepSeek](https://api-docs.deepseek.com/quick_start/pricing) changed the revision served under the same alias. 同一别名已换版本，不能用今天的版本补填旧答卷。 |
| Dec 15 | [Google](https://aistudio.google.com/docs/models/gemini-4-argon) split Argon behavior by project. [OpenAI](https://developers.openai.com/api/docs/deprecations#update-to-openais-self-serve-fine-tuning) closed self-service training jobs, not all tuned inference. 前者需区分新旧项目，后者需区分作业历史和模型推理。 |
| Pending / 尚未生效 | [Kimi](https://platform.kimi.com/docs/models) expects full K2.6/K2.7 Code retirement at month-end. [Gemini 4 cache pricing](https://aistudio.google.com/docs/caching) changes Jan 12, 2027. 两项均不按已全面生效处理，不能提前迁移或重算旧成本。 |

## Official Delta / 官方变化

Stable refers to the selected upstream release, not every feature. Beta and preview are scoped to the named interface. “Retained” means no material change found on the linked surface, not absence of other activity. The last column is our decision.
稳定指所选上游发行版，不等于其中每项能力都正式可用。“维持”仅针对所查页面及当前决策。右栏为本项目取舍。

| Source | Official observation / 官方事实 | Studio implication / 项目取舍 |
| --- | --- | --- |
| LM Studio | [Desktop 0.4.32](https://lmstudio.ai/changelog/lmstudio) and [Bionic 1.2.7](https://lmstudio.ai/changelog/bionic-v1.2.7) use model sampling preferences and recover stalled downloads. Desktop adds automatic llama.cpp load choices. 两个稳定版本都可能采用模型推荐参数并自动重连。 | Distinguish configured, inherited and measured settings. 记录参数来源；缺测不能按默认值补齐。 |
| Ollama | [0.40.25 stable](https://github.com/ollama/ollama/releases/tag/v0.40.25), despite an rc0 comparison link: MLX treats control-token spellings in messages as literal text. [0.40.24](https://github.com/ollama/ollama/releases/tag/v0.40.24) revised compatible tool handling. 标签与对比链接分开看。 | Pin the engine and test literal text versus tool calls. 按引擎版本复核文本与工具调用，不采用厂商提速数字。 |
| Open WebUI | [0.14.3 stable](https://github.com/open-webui/open-webui/releases/tag/v0.14.3) fixes HTTP streaming with WebSockets off, polling fallback and return to chat on reauthentication. 恢复连接后可回到原会话。 | Restore the view without dispatching again. 恢复界面不等于远端任务已停止。 |
| Jan | [0.8.8 stable](https://github.com/janhq/jan/releases/tag/v0.8.8), retained. Trusted Hosts checks browser origins. 浏览器与不带 Origin 的客户端有别。 | Keep origin and identity checks separate. 来源不代替身份认证。 |
| AnythingLLM | [1.21.0 stable](https://github.com/Mintplex-Labs/anything-llm/releases/tag/v1.21.0), retained. New keys can have scopes; existing keys keep full access. 新密钥限权不改变旧授权。 | Verify revocation separately. 旧授权单独验收。 |
| Dify | [1.21.0 stable](https://github.com/langgenius/dify/releases/tag/1.21.0), retained. MCP supports background polling and cancellation. 可查后台任务并发起取消。 | Require a final state, not just an accepted request. 取消请求被接收不等于已停止。 |
| Cherry Studio | [2.2.9 stable](https://github.com/CherryHQ/cherry-studio/releases/tag/v2.2.9) respects selected models without assistant defaults, accepts PDF data URLs without a media type in its gateway and suppresses late cancelled uploads in Notes. 适用范围分别为聊天、网关和笔记。 | Do not loosen file validation or infer remote cancellation. 不放宽文件校验，不从界面结果推断远端取消。 |
| LLaMA-Factory | [0.9.5 stable](https://github.com/hiyouga/LlamaFactory/releases/tag/v0.9.5), retained: Transformers v5 and named model families. 兼容矩阵维持。 | No worker acceptance from a release tag. 未增加本项目执行后端。 |
| ModelScope SWIFT | [4.6.2 stable](https://github.com/modelscope/ms-swift/releases/tag/v4.6.2), retained. Affected mcore-bridge 1.7.2 PLE/Engram tables start frozen on the host. 指定配方需核对冻结参数。 | Retain preflight and independent worker checks. 预检不等于执行。 |
| LocalAI | [5.3.0 stable](https://github.com/mudler/LocalAI/releases/tag/v5.3.0), not the [development build](https://github.com/mudler/LocalAI/releases). Background Responses can survive disconnect. Ollama compatibility fixes exact tags, seed and length stops. Distributed workers reclaim staged copies by default; single-server model reclaim is opt-in. 后台任务可继续运行，磁盘策略因部署而异。 | Reconcile original calls; never reclaim source files implicitly. 原操作先核对，换盘时保留原片。 |
| OpenAI | [API notes](https://developers.openai.com/api/docs/changelog): [self-serve jobs and history](https://developers.openai.com/api/docs/deprecations#update-to-openais-self-serve-fine-tuning) now return 410. Accessible tuned models remain usable until base shutdown. Agent outcomes are public beta; GPT-Live-1.2 video uses Live sessions. 作业接口已停，不等于所有微调模型停用。 | Keep local LoRA and hosted jobs distinct. 不停用本地训练，不把自动评判当独立确认。 |
| Anthropic | [Platform notes](https://platform.claude.com/docs/en/release-notes/overview): Plugins API and OpenTelemetry export out of beta. Git updates may wait for scans while an earlier revision serves. MCP connector image results are beta. 插件最新版与实际服务版可能不同；图片结果仍属测试功能。 | Bind grants to served revisions. Verify redaction and receipt. 按实际版本授权，单验脱敏与接收。 |
| Google | [Release notes](https://aistudio.google.com/docs/changelog): [Argon](https://aistudio.google.com/docs/models/gemini-4-argon) deprecated, existing projects route to Carbon, new projects cannot call Argon. Helium and Live 1 are GA. Helium PDFs default to page images; requested page text is billed. Decision 2 and Live Duplex 1 use v1beta interfaces. 路由已生效；正式模型与测试接口分开。 | Record project, served ID, PDF layers and usage. 按项目和实际输入计费，不默认开启多模态。 |
| Qwen | [Code CLI 0.30.9](https://github.com/QwenLM/qwen-code/releases/tag/v0.30.9) fixes 429 backoff and single-attempt behavior; standby workers are opt-in. [Model Studio](https://www.alibabacloud.com/help/en/model-studio/models) lists qwen4-max separately. 正式 CLI、夜间包、托管型号是不同对象。 | One retry budget per operation. 对单次模式验零额外派发，不转用预热性能数字。 |
| DeepSeek | [Dec 14 update](https://api-docs.deepseek.com/updates/): `deepseek-flash` serves `DeepSeek-V4.1-Flash-1214` without changing call name or price. Parallel tool calls are relevant to ordering. 别名和价格不变，修订已变。 | Do not add a synthetic model ID or import benchmark scores. 不把版本串伪造为可调用型号，不覆盖旧记录。 |
| MiniMax | [Messages](https://platform.minimax.io/docs/api-reference/text-anthropic-api) and [Chat](https://platform.minimax.io/docs/api-reference/text-openai-api): M3 defaults off for Messages/Responses, on for Chat. M4-Highspeed and optional US partner hosting require pay-as-you-go. Third-party DeepSeek-Flash has separate thinking controls. 默认思考随接口变，付费托管另有条件。 | Bind provider, host, transport and exact ID. 不自动切换地区、密钥或付费线路。 |
| Kimi | [Model list](https://platform.kimi.com/docs/models), retained. Pre-Nov 1 accounts can still use restricted K2.6 and K2.7 Code variants. K2.5 retired. 旧账号例外仍有效。 | Require account discovery; no blanket retirement yet. 按账号核对，不提前全停。 |
| Zhipu GLM | [Catalog](https://docs.bigmodel.cn/cn/guide/start/model-overview): [GLM-5.4](https://docs.bigmodel.cn/cn/guide/models/glm-5.4) and [5.3-Flash variants](https://docs.bigmodel.cn/cn/guide/models/vlm/glm-5.3-flash) list video, image, text and files, with thinking required. [Plain 5.3](https://docs.bigmodel.cn/cn/guide/models/text/glm-5.3) remains text-only. 型号前缀相同不代表能力相同。 | Probe each model and account. 不从系列名推断视觉可用或原型号退役。 |

## Repository Reconciliation / 仓库核对

| State / 状态 | Implemented and tested here / 已有实现与证据 | Remaining limit / 未覆盖范围 |
| --- | --- | --- |
| Local review / 本地复查 | [Registry](../features/competitive/source-registry.ts) and [API](../app/api/competitive/registry/route.ts): read-only GET, operator-controlled refresh. [Tests](../tests/competitive-review.test.ts) bind all 18 primary links and preserve operator reviews. 内置记录更新，不覆盖已保存判断。 | The review date is not a fetch receipt, entitlement or runtime migration. 日期不是联网回执、账号授权或迁移操作。 |
| Compatibility gap / 兼容缺口 | [Lifecycle](../lib/agent/provider-model-lifecycle.ts) reports the DeepSeek family, not the 1214 revision. [Request policy](../lib/agent/provider-request-policy.ts) explicitly gates plain GLM-5.3 and certain aliases. [Tests](../tests/provider-model-lifecycle.test.ts) exercise retirement, discovery and fallback. 已有部分型号和账号检查。 | Argon, Helium, M4-Highspeed and GLM-5.4 are unreviewed locally. That means neither blanket rejection nor supported dispatch. 未验证不能当作已接入，也不保证被自动拦截。 |
| Budget gap / 预算缺口 | [Routing POST](../app/api/providers/routing/route.ts) calls the [scorecard](../features/providers/workload-routing.ts). The characterization test still selects a measured candidate with null price under a cap. 有质量实测但无价格时，候选仍可能被选中。 | The ceiling is not a hard financial control. A known price is a **planned** requirement; no pricing or runtime change here. 费用硬限制尚未实现。 |
| Local recovery / 本地恢复 | [Upgrade route](../app/api/benchmarks/upgrade/route.ts) separates freeze, run, retry-failed, resume and stop. [Retry](../tests/benchmark-upgrade-retry.test.ts) binds a prior run; [stop](../tests/benchmark-run-stop.test.ts) checks late updates. [Tool recovery](../tests/tool-operation-recovery.test.ts) checks unknown writes after transport loss. 已有按原运行补测和工具操作查询。 | Not proof of hosted stop, 429 handling across transports or crash-safe reattachment at every stage. W07 still needs those checks. 不能把断线视为确认失败或取消成功。 |
| Local handoff / 同机移交 | [Public packs](../app/api/benchmarks/public-packs/route.ts) use [review, commit and status](../features/benchmark/public-operation.ts). Pending grants last five minutes in process; the journal is capped at 512. [Tests](../tests/public-operation.test.ts) check duplicate requests and fresh-process lookup. 原编号查不到仍为未知，查询不会执行原操作。 | Not a volume migration. Verify read-back before switching, with unplug and low-space cases. 跨盘复制、拔盘与空间不足需另测。 |
| Observability gap / 观测缺口 | Both [schema](../features/benchmark/public-environment.ts) and [producer](../features/benchmark/public-environment-server.ts) keep sampling and cache null. [Environment tests](../tests/public-environment.test.ts) reject ambiguous measurements. [Model identity tests](../tests/benchmark-model-identity.test.ts) distinguish same-alias quantizations. 两侧四个字段不能用推测填充。 | The [Dec 20 record](./continuation-w06-2026-12-20.md) reports 35 matches and four unknowns on one Mac with two data roots. Not a second device or an independent return. 复用了原记录，未新增推理或独立复现。 |
| Different protocols / 不同协议 | [Ollama probe](../features/runtime/ollama-conformance.ts) uses non-streaming generate. [Device CLI](../scripts/local-device-check.mjs) checks native done; its compatible path accepts finish reason or SSE marker. [Interactive reader](../lib/agent/provider-response.ts) rejects missing completion markers in [tests](../tests/user-managed-evaluation.test.ts). 非流式探测不能证明流式行为。 | Verify exact engine, tag, seed and length termination on actual services. 仍缺本轮指定引擎矩阵实测。 |
| Local vs preview / 本地与预检 | [Fine-tune API](../app/api/finetune/route.ts) delegates to [local operations](../features/finetune/application.ts); no direct OpenAI self-service job dependency found in the reviewed paths. [Operation tests](../tests/finetune-operation-route.test.ts) use mocks. [SWIFT preflight](../features/finetune/swift-worker-safety.ts) remains non-executable. 作业退役不要求停用本地 LoRA。 | No new worker, export or paid-provider acceptance. 没有新增外部训练或导出验收。 |
| Externally gated / 外部待验 | [Workflow package API](../app/api/workflows/packages/lineage/route.ts) and [reconciliation tests](../tests/competitive-reconciliation.test.ts) cover local lineage and planned cleanup. 本地能核对包来源。 | No accepted vendor plugin scan, organization identity or production telemetry delivery. 不替代组织权限、插件投放和追踪接收凭据。 |

## Roadmap and Rejections / 路线图与取舍

[Roadmap](./development-roadmap.md) · [Release notes](./next-10-release-train.md) · [Typed milestones](../features/experiments/release-train.ts). Eleven existing `nextSlice` values changed; 420 milestones through v6.6.19, no new release, date commitment, status or default. 调整 11 项后续验收，未更改版本、排期、状态或默认模型。

| Entries / 版本 | Planned acceptance / 待验条件 |
| --- | --- |
| v1.7.3, v1.10.5, v1.11.1 (W07, planned) | Reconnect by run ID; test one-attempt limits, lost replies, original preservation and incomplete destinations. 断线找原运行，限制重发，换盘失败保留原件。 |
| v3.8.1, v3.8.2, v3.8.7 (evidence-needed) | Bind project, provider host, protocol, revision, PDF layers and effective cost. 核对项目权限、实际修订、模态和预算，未知价格不应满足硬上限。 |
| v3.8.3, v3.8.8, v3.8.9 (evidence-needed) | Check parallel call identity, settings provenance and terminal behavior; preserve W11 load criteria. 并行结果按调用配对，核对采样来源和终态，保留 W11 负载条件。 |
| v3.9.2, v3.9.3 (evidence-needed) | Separate retired job operations from inference; verify served plugin revision and trace receipt. 区分训练作业和推理，核对服务中的插件版本与追踪回执。 |

**Rejected / 不采纳**: no automatic paid host switch or alias rewriting (account and cost differ); no blind retries or disk cleanup (unknown work can complete and originals may be unique); no automatic judge promotion, permissive PDF import or new live media integration (accuracy and protocol evidence missing). 不照搬厂商跑分、预热时延、自动清理或自动评判；不代用户选择付费地区，不把未知操作当作可安全重试。

**Release boundary / 发布边界**: [Ledger](../release-state.json): source 1.5.1, recorded GitHub release v0.4.0, desktop candidate v1.1.0-rc.2. Distribution **HOLD**, production **BLOCKED**. This is the local ledger, not a remote release query. 独立首装、签名、组织验收、远端工作节点与生产追踪等证据仍缺失。未推送或发布。

## Validation / 验证

Pre-edit baseline: Node 22.22.2, `npm test`, 919 passed, 0 failed, 1 conditional skip. 修改前全量基线共 920 项，跳过项为仓库没有 `.dockerignore` 时的条件检查。

| Check / 检查 | Result / 结果 |
| --- | --- |
| Focused `tsx --test` / 定向回归 | **222/222** across 26 files. Source links, lifecycle, train, price gap, retry and stop, public handoff, tool recovery, media, runtime and training contracts. 覆盖来源、型号、排期、费用缺口、恢复、移交、工具、模态与训练边界。 |
| `npm test` / 全量回归 | **920 passed, 0 failed, 1 skipped** of 921. The same conditional skip as the baseline. 新增一项 W07 计划检查，定向用例不重复相加。 |
| Static checks / 静态检查 | `npm run lint` (1,347 files), ESLint and TypeScript no-emit for three touched TypeScript files, `npm run validate:release-truth` and `git diff --check` passed. 类型检查限改动文件和依赖，并非全仓构建。 |
| Scope / 范围 | Working-tree comparison: ten files; train changes limited to eleven follow-ups, registry edits limited to review date and observations. No change to HEAD, staging, dependencies or release ledger. 未覆盖此前工作，未跑新设备、付费模型、训练、浏览器或生产验收。 |
