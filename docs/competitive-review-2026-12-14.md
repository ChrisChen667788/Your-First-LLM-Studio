# Competitive review / 竞品复查 · 2026-12-14

**Review window / 复查范围**: [2026-12-02 baseline](./competitive-review-2026-12-02.md) → 2026-12-14 (Asia/Shanghai). 10 products and 8 model or agent providers. Repository: working tree based on `4576c8b`, including uncommitted work. This supersedes the unfinished Dec 7 pass. The review date is not a release date.
本次复查覆盖 10 个产品和 8 家模型或智能体供应商，以当前工作区为准，合并 12 月 7 日未定稿的工作。复查日不是各产品的发布日期。

**Decision / 结论**: Keep the [Dec 12 execution order](./iteration-design-2026-12-12.md). Do not compare two runs by alias alone. First verify what ran, whether it finished, and which budget and permissions applied. No defaults or release gates change.
保留 12 月 12 日执行顺序。换模前先确认实际型号、完成状态、预算和权限，不能仅凭两个请求的模型名相同就合并结果。不改默认值或发布条件。

**Time-sensitive / 时点**: [Argon](https://aistudio.google.com/docs/models/gemini-4-argon) is deprecated **now**; automatic Carbon routing is scheduled for **Dec 15**, not observed here. The [Gemini 4 cache change](https://aistudio.google.com/docs/caching#gemini-4-caching-pricing-changes) is scheduled for **Jan 12, 2027**. Neither future event should rewrite historical results.
Argon 已弃用，自动改道尚未生效。12 月 15 日后需按实际响应核验，不能提前确认；明年 1 月 12 日的缓存计费规则也不能回填旧账。

## Official Delta / 官方变化

Stable means the named upstream release, not every option in it. Preview/beta applies only to the named interface. “Unchanged” means no material difference found on the linked surface since the baseline, not no vendor activity. The last column is our decision, not a vendor claim.
稳定指上游指定发行版，不代表其中每个选项或本项目均已可用。预览仅限标明的接口。“未变”仅指所查页面相对上次没有影响决策的新变化。最右列是本项目判断。

| Source | First-party observation / 官方事实 | Studio decision / 本项目取舍 |
| --- | --- | --- |
| LM Studio | [Desktop 0.4.31](https://lmstudio.ai/changelog/lmstudio) adjusts GGUF offload and respects model reasoning defaults. [Bionic 1.2.6](https://lmstudio.ai/changelog/bionic-v1.2.6) adds Qwen4 MLX auto context and persistent caching on macOS. 两个稳定产品分别改变卸载策略、推理默认值与缓存行为。 | Record effective context, offload and cold/restored state. 记录实际上下文、卸载位置及冷启动或恢复状态。 |
| Ollama | [0.40.22 stable](https://github.com/ollama/ollama/releases/tag/v0.40.22): inactive MLX conversations can return from disk after restart. Desktop and Go SDK flag streams ending before native `done`. 重启不保证冷缓存，提前断流不算完成。 | Test native and SSE termination separately. 原生流与兼容流分开验证，不引用上游提速数字。 |
| Open WebUI | [0.14.0 stable](https://github.com/open-webui/open-webui/releases/tag/v0.14.0): webhook-triggered automations can use the owner's access. 外部触发可沿用所有者权限。 | Check trigger, owner and resource independently. 不把触发者当成资源所有者。 |
| Jan | [0.8.8 stable](https://github.com/janhq/jan/releases/tag/v0.8.8), unchanged. Trusted Hosts checks browser origins; clients without Origin are a different case. 浏览器来源限制与无来源请求不同。 | Origin is not user authentication. 不按此放宽环回地址或身份校验。 |
| AnythingLLM | [1.21.0 stable](https://github.com/Mintplex-Labs/anything-llm/releases/tag/v1.21.0): custom roles and scoped, workspace-limited keys. Legacy keys retain full access. 自定义角色和新密钥可以限权，旧密钥不自动收窄。 | Test old grants and revocation, not just new roles. 单独验旧授权与撤权。 |
| Dify | [1.21.0 stable](https://github.com/langgenius/dify/releases/tag/1.21.0): MCP background poll/cancel, opt-in external A2A and CSV log export replacing the old message exporter. 后台可查询和取消，外部代理按需启用，日志导出合同变更。 | Reconcile final run state and retained exports. 核对任务终态及导出副本。 |
| Cherry Studio | [2.2.8 stable](https://github.com/CherryHQ/cherry-studio/releases/tag/v2.2.8): supported Cherry Support sandboxes ask before leaving confinement; closing local ACP no longer interrupts approval cancellation. 沙箱越界需确认，关闭本地会话不再打断撤销审批。 | Race close, cancel and late completion. 测试关窗、取消、迟到结果的先后顺序。 |
| LLaMA-Factory | [0.9.5 stable](https://github.com/hiyouga/LlamaFactory/releases/tag/v0.9.5), unchanged: Qwen3.5/3.6, Gemma 4 and Transformers v5. 兼容矩阵没有影响本轮决策的新变化。 | Require a pinned recipe and actual export. 不从型号列表推断可训练或导出。 |
| ModelScope SWIFT | [4.6.2 stable](https://github.com/modelscope/ms-swift/releases/tag/v4.6.2): mcore-bridge 1.7.2 defaults affected Qwen4 and DeepSeek-V4.1 PLE/Engram tables to host placement and frozen parameters. 这是影响特定配方的破坏性默认值变更。 | Compare trainable parameters before resume. 恢复前比对实际可训练参数和所在设备。 |
| LocalAI | [5.2.0 stable](https://github.com/mudler/LocalAI/releases/tag/v5.2.0): drafting adapts to load, step approvals default off. Fresh official Sandbox installs allow public HTTP(S); upgrades keep policy. 推测解码随负载变化；新装与升级的出网策略不同。 | Exclude [dev-master](https://github.com/mudler/LocalAI/releases/tag/dev-master) from stable comparisons. Do not inherit permissive defaults. 记录解码策略，按权限独立验收出网。 |
| OpenAI | [Dec 11 API notes](https://developers.openai.com/api/docs/changelog): [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) available on Chat and Responses. Direct audio, `video_read` and [beta persistent reasoning](https://developers.openai.com/api/docs/guides/persistent-reasoning) are Responses features. 两个接口都能请求模型，不代表音视频和持续推理能力相同。 | Probe each transport and budget. 按接口验收，预览功能不默认开启。 |
| Anthropic | [Platform notes](https://platform.claude.com/docs/en/release-notes/overview): Dec 9 [Messages async tools](https://platform.claude.com/docs/en/agents-and-tools/tool-use/async-tools) depend on model support; Managed Agents async is opt-in beta. Bedrock beta is dated Dec 1, correcting Dec 2. Sonnet 4.5 retired on Claude API; Opus 4.8 lost fast mode only. 异步工具区分接口，修正 Bedrock 日期；模式下线不等于整款模型退役。 | Track call IDs through running, wait and late results. 暂停不证明所有工具已停止。 |
| Google | [API notes](https://aistudio.google.com/docs/changelog): 2.5 Pro → 3.8 Flash and 2.5 Flash → 3.5 Flash-Lite effective Dec 1; 2.5 Flash-Lite unaffected. Interactions v1beta mid-turn system/tool changes are preview. [Argon](https://aistudio.google.com/docs/models/gemini-4-argon) → Carbon scheduled Dec 15. 两条旧路由已生效，Argon 尚待切换；中途改工具仅属指定接口预览。 | Equal prices can hide extra reasoning tokens. 单价相同不等于总费用相同。 |
| Qwen | [Code CLI 0.30.0 stable](https://github.com/QwenLM/qwen-code/releases/tag/v0.30.0): hook circuit breaking and recovery; managed-agent OTLP metrics default off independently of tracing. 钩子可熔断恢复，指标与追踪独立。 | Separate CLI from SDK, desktop, nightly and models. 不把不同发行渠道或本地追踪当成接口验收。 |
| DeepSeek | [API updates](https://api-docs.deepseek.com/updates/), unchanged since Nov 13: hosted search, file input, URL reading and refusal markers. 托管检索、读链接和拒答信号未见新变更。 | Separate server tools from local calls and URL policy. 本地下载防护不能证明供应商的出网策略。 |
| MiniMax | [M4 released Dec 3](https://platform.minimax.io/docs/release-notes/models). [Anthropic-compatible API](https://platform.minimax.io/docs/api-reference/text-anthropic-api): M4 and M3.1 Flash reject disabled thinking (400), default to max effort and count thinking within `max_tokens`. M3 defaults off. M4 与 M3.1 强制思考，过小预算可能没有正文。 | An unlisted `service_tier` or M2.x here does not prove global removal. 本页未列出不等于全局不支持或退役。 |
| Kimi | [Model list](https://platform.kimi.com/docs/models), unchanged: K3.1 Pro and highspeed listed; K2.6 and K2.7 Code variants still available to users registered before Nov 1, sunset expected end-December. K2.5 retired. 新老账号不同，月底计划不是已全面下线。 | Require account discovery. 按账号实查，不提前退役或迁移。 |
| Zhipu GLM | [GLM-5.3](https://docs.bigmodel.cn/cn/guide/models/text/glm-5.3), unchanged: text only, mandatory thinking. Prior Coding Plan subscriptions, even expired, currently restrict API use to Chat Completions. 曾订阅用户需单独核对协议。 | No vision, entitlement or performance inferred. 不推定视觉、权限或实测收益。 |

## Repository Reconciliation / 仓库核对

| State / 状态 | Local contract and evidence / 本地实现及证据 | Limit or next check / 边界与待验项 |
| --- | --- | --- |
| Implemented / 已实现 | [Registry](../features/competitive/source-registry.ts) and [GET/POST](../app/api/competitive/registry/route.ts): GET reads; operator POST observes changes. [Tests](../tests/competitive-review.test.ts) preserve saved reviews and prevent automatic claim acceptance. 已保存的运营复查记录优先，抓取不自动认可新结论。 | Built-in review time is not an HTTP fetch receipt. [Runtime lifecycle](../lib/agent/provider-model-lifecycle.ts) still returns `unreviewed` for GPT-6.3 Astra, Argon, M4 and Claude Sonnet 4.5. 这不是明确禁用，也不是授权可用；仍需单独实现退役与迁移规则。 |
| Gap / 缺口 | [Routing POST](../app/api/providers/routing/route.ts) calls the [scorecard](../features/providers/workload-routing.ts). A measured candidate with null price can still win under a cost cap; missing quality cannot. 成本上限只过滤已知超价项，未知价格不等于免费。 | Characterization, not a fix or an invoice. Require an explicit unknown-price decision before relying on a hard ceiling. 仅记录行为，不把评分结果当成强制预算控制。 |
| Implemented locally / 本地实现 | [User-managed targets](../features/runtime/user-managed-endpoints.ts) are loopback-only. [SSE reader](../lib/agent/provider-response.ts) rejects missing completion markers in [evaluation tests](../tests/user-managed-evaluation.test.ts). [Device CLI](../scripts/local-device-check.mjs) uses native `done` for Ollama, but accepts a finish reason or `[DONE]` in compatible streaming mode. 设备脚本与工作台判定有差异。 | [Ollama probe](../app/api/runtime/ollama/conformance/route.ts) calls [non-streaming generate](../features/runtime/ollama-conformance.ts); it cannot certify native interruptions. Test EOF after partial text on pinned engines. 非流式探测不能证明真实断流恢复。 |
| Local only / 仅本地 | [Tool decisions](../app/api/agent/tool/decision/route.ts) forward request cancellation. [Compatibility tests](../tests/v669-compat-safety.test.ts) cover a delegated child, revoked approval, restricted account lookup and address-pinned downloads. [Origin tests](../tests/middleware-loopback-origin.test.ts) cover inbound requests. 已有子进程、审批、账号、下载与入站边界验证。 | Hosted poll/cancel, authenticated callbacks, sandbox containment and other URL consumers still need separate tests. 不能由 Hub 下载、浏览器来源或本地进程停止推断全部连接器和远程任务已受控。 |
| Implemented locally / 本地实现 | [Reconciliation tests](../tests/competitive-reconciliation.test.ts) cover credential/prefix cache binding, bounded Responses probes, hosted search citation counts, reindex decisions and [package lineage](../app/api/workflows/packages/lineage/route.ts). 已实现本地前缀绑定及引用、索引、包依赖校验。 | No native signed replay, verified provider deletion or telemetry receipt. Gemini 4 can retain evicted implicit prefixes on encrypted SSD up to 12h except approved ZDR projects ([Dec 4](https://aistudio.google.com/docs/changelog)). 来源删除、日志清理与缓存过期需分别举证。 |
| Preview / 预检 | [SWIFT preflight POST](../app/api/finetune/swift-worker-preflight/route.ts) checks [plugins, paths, HMAC, package pins and topology](../features/finetune/swift-worker-safety.ts); even a passing report returns `executable: false`. 通过预检也不可执行训练。 | Independent worker, observed dependencies, resume/eval/export and parameter-placement evidence missing. 外部工作节点、恢复、评测与导出仍待实证。 |
| Local decision / 本地判断 | [Quality CI](../app/api/evaluation/quality-ci/route.ts) handles `verify-upgrade`; [tests](../tests/upgrade-quality-ci.test.ts) distinguish confirmation from replay without a frozen manifest. 通过为 200，证据不足为 422，清单冲突为 409。 | An old report that can be replayed is not an independently confirmed upgrade. 可回看不等于建议换模。 |

### Recomputed, not rerun / 本次复算，未重跑推理

The Dec 13 [A](./assets/verified-goals-2026-12-13/load-a.json) and [B](./assets/verified-goals-2026-12-13/load-b.json) receipts share model and recipe hashes. [evalDeviceGoals](../features/benchmark/device-goals.ts) gives highest contiguous levels **4 and 2**. Each records 72 correct, timely requests. B at four in flight, window 3: first-visible p50 **265.521 ms** exceeds **250 ms**. Shared passing level: **2**, not a general throughput recommendation.

两份记录的执行位置为用户声明本机。144 条计时请求都按时答对，不代表每窗首字等待均达标。两轮共同通过 2 档，只适用于该配置、短题和预设目标。详见[原记录](./development-updates-2026-12-13-followup.md)和[窗口测试](../tests/device-goals.test.ts)。本次没有跨设备复现或运行新引擎。

## Roadmap and Rejections / 排期与取舍

Only the following eleven [typed follow-ups](../features/experiments/release-train.ts) change. All stay `evidence-needed`; the [delivery order](./development-roadmap.md) and [release train](./next-10-release-train.md) keep 420 milestones through v6.6.19. 以下是计划验收，不是新功能交付，未改版本、状态、历史验收或默认模型。

| Existing versions / 既有版本 | Planned acceptance / 待验条件 |
| --- | --- |
| v3.8.1, v3.8.2, v3.8.4, v3.8.7 | Separate requested/served IDs, modality, thinking, system/tool revisions and dated cache costs. Google announces 1.25× tier base input for cache writes and 0.05× reads on Jan 12, 2027 ([notice](https://aistudio.google.com/docs/caching)). 分开核对实际型号、模态、思考、前缀和读写费用，不按未来价格计算当前成本。 |
| v3.8.3, v3.8.6, v3.9.0, v3.9.3 | Bind late results to the original call, revoke pending grants, retest sandbox egress after upgrade and trace retained copies. 验证取消后迟到结果不重复执行，区分授权、出网和副本清理。 |
| v3.8.8, v3.8.9, v3.9.2 | Record engine placement, cold/restored state, interruption and drafting under load, and frozen/trained tables on resume. 核对引擎配置、恢复状态、断流、负载下的解码策略和训练冻结参数。 |

**Rejected / 不采纳**: automatic paid-model migration, treating UI closure as cancellation, inheriting webhook owner rights or open network defaults, copying benchmark claims, and promoting catalog entries or preview plans into live integrations. 不自动切换付费模型，不将关窗视为取消，不照搬宽松权限，不把厂商跑分、目录或预检写成项目实绩。

**Externally gated / 外部待验**: [prior API and cancellation checks](./release-evidence/v6.6.5-v6.6.9-compat-safety-2026-11-02.md) and [worker and package checks](./release-evidence/v6.6.15-v6.6.19-post-review-2026-11-21.md) are local. The [ledger](../release-state.json) records source v1.5.1, GitHub release v0.4.0 and desktop candidate v1.1.0-rc.2, not a fresh remote release query. Distribution **HOLD**, production **BLOCKED**. 独立干净机器、工作节点、组织确认、计费和跨区故障切换等凭据仍缺失；本次无推送或发布。

## Validation / 验证

Before edits, `npm test`: 685 passed, 2 failed, 1 skipped. The two failures were missing README links to the [response plan](./v6.6.0-v6.6.4-provider-response-lifecycle-plan-2026-10-08.md), [response evidence](./release-evidence/v6.6.0-v6.6.4-provider-response-lifecycle-2026-10-08.md) and compatibility evidence. Restored the links; original assertions unchanged. 修改前两项文档合同失败，已补回链接，未放宽原断言。

| Check / 检查 | Result / 结果 |
| --- | --- |
| Node 22.22.2, focused `tsx --test` / 定向回归 | 166/166 in 18 files: source links and lifecycle, eleven follow-ups, routing, cancellation, URL controls, device records and upgrade decisions. 覆盖来源、版本计划、接口、工具取消、地址边界、自测及换模。 |
| `npm test` / 全量回归 | 688 passed, 0 failed, 1 conditional skip of 689. 仓库没有 `.dockerignore`，对应条件检查跳过。定向用例包含在全量中，不重复相加。 |
| Static checks / 静态检查 | `npm run lint` (1,263 files), ESLint and TypeScript no-emit for the three changed TypeScript files, `git diff --check` and `npm run validate:release-truth` passed. 类型检查限改动文件及其依赖，并非全仓构建。 |
| Scope / 改动范围 | Compared against the pre-edit working tree: only eleven `nextSlice` values changed in the train; registry edits only affect built-in observations and date. 未改发布台账、依赖、暂存内容或运行时路由。 |

No paid inference, new training, production deployment, external sign-off or remote publication was performed. 本次没有新增远端实测、生产验证或发布，不能据此解除发布限制。
