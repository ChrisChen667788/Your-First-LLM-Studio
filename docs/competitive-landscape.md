# Competitive Landscape, Frontier Model Radar, and Product Direction

## 2026-12-21 · Can two runs be compared? / 两次结果还能比较吗？

[Current execution order](./iteration-plan-after-50-2026-12-18.md) · [W06 handoff](./continuation-w06-2026-12-20.md) · [Earlier multilingual review](./global-benchmark-review-2026-12-18.md)

The curated catalog supports search, confirmed installation, local import and
restoration. W06 reproduced a public selection in two directories on **one Mac**.
Cache and sampling state were unknown on both sides. Independent setup, another
physical device and an unprompted return by a user still need evidence.

Review date: 2026-12-21 (Asia/Shanghai; previous completed review: 2026-12-14)
Source policy: first-party documentation, API model catalogs, release notes, and
maintainer repositories only. Vendor benchmark claims are treated as product
claims until reproduced by First LLM Studio.

Latest review: [2026-12-21 bilingual factual delta, repository reconciliation,
rejected ideas and validation](./competitive-review-2026-12-21.md). All 10
products and 8 model/Agent providers were checked. Catalog observations are not
launch dates, runtime support or account entitlement.

## Executive Decision

First LLM Studio should not compete as another chat client or as a visual clone
of LM Studio. Its defensible position is an **evidence-driven, local-first model
engineering workbench** in which Model Hub, Agent, RAG, Compare, Benchmark,
Fine-tune, adapters, workflows, and release review share one reproducible
lineage.

The market has moved in three directions that the product now needs to absorb:

1. Local runtimes are becoming server products: model lifecycle, parallel
   requests, batching, idle eviction, remote devices, and API diagnostics are
   expected rather than optional.
2. Agent products are becoming durable execution systems: stateful sessions,
   resumable protected actions, multi-agent teams, isolated workspaces,
   managed sandboxes, budgets, memory, and lifecycle webhooks are becoming the
   reference experience.
3. Model catalogs change too quickly for static configuration: capability
   discovery, model alias/deprecation tracking, multimodal preflight, workload
   routing, and automatic fallback must be product contracts.

The original approved roadmap was `v3.8.0-v3.9.4`; its repository-owned
contracts were implemented on September 2 and remain **evidence-needed**, not
production-approved. The September 21 `v6.2.0-v6.3.4` batch implements bounded
provider lifecycle, usage/replay, CSV/index and training-artifact recovery.
The December 21 review keeps the December 18 post-50 schedule and incorporates
the December 19 and 20 source work. Three W07 recovery plans and eight existing
evidence checks change, without adding releases. The runtime lifecycle table still needs explicit new
retirement/routing handling; source-registry facts do not silently change dispatch.
New vendor IDs are watchlist entries, not new dispatch support. External gates
remain `HOLD` / `BLOCKED`.

The October 1 [v6.4.0-v6.5.4 source continuation](./v6.4.0-v6.5.4-product-continuation-plan-2026-10-01.md)
implements bounded dispatch, replay, runtime-probe, skill-grant, reference-index
and local-worker controls against this review's follow-ups. It is a repository
implementation update, **not a new vendor-fact review**. Real managed connectors,
cross-account native replay, independent Sigstore/OCI verification and independent
worker acceptance remain open; no production gate changed.

The [November 2 batch](./release-evidence/v6.6.5-v6.6.9-compat-safety-2026-11-02.md)
implements bounded API-wire/account controls, owned-process cancellation and
address-pinned Hub transfers. The November 21 batches add
[request boundaries](./release-evidence/v6.6.10-v6.6.14-request-boundary-2026-11-21.md)
and [Responses/search/index/worker/package contracts](./release-evidence/v6.6.15-v6.6.19-post-review-2026-11-21.md).
They are implemented locally, not a complete provider protocol or deployed
identity/sandbox acceptance. Remaining work includes native reasoning-prefix
rules, verified payer/actor identity, nested cancellation, broader URL consumers,
real runtime acceptance and executable worker/package authority.
The [v6.6 response controls](./v6.6.0-v6.6.4-provider-response-lifecycle-plan-2026-10-08.md)
are implemented locally; they are not live-provider or production acceptance.
Stable Ollama 0.40 and Bionic decision APIs also expose a distinct non-chat
workload; decision/voice/animation expansion is deferred rather than marketed
as existing Studio functionality.

## Method

### Product set

The comparison uses four peer groups so products are not scored against a role
they do not claim to fill:

- **Local model studios and runtimes:** LM Studio, Ollama, Jan, LocalAI.
- **Team AI, RAG, and app workspaces:** Open WebUI, AnythingLLM, Dify, Cherry
  Studio.
- **Training and evaluation stacks:** LLaMA-Factory and ModelScope SWIFT.
- **Frontier model and agent references:** OpenAI, Anthropic, Google, Qwen,
  DeepSeek, MiniMax, Kimi, and Zhipu GLM.

### Evaluation dimensions

Every review checks the same dimensions: onboarding and daily ergonomics;
model/runtime lifecycle; Agent and workflow execution; RAG and data
governance; Fine-tune and evaluation; team identity and policy; telemetry,
cost, and release evidence; deployment and ecosystem maturity.

Capability labels:

- **Core:** a primary first-party workflow with current official documentation.
- **Integrated:** product-owned and usable, but not the product's deepest
  specialization.
- **Ecosystem:** normally supplied by plugins, providers, or adjacent tools.
- **Not primary:** not a primary workflow in the reviewed official material.

### Evidence rules

- A vendor model name is current only when an official model catalog or API
  release note confirms its callable identifier.
- Preview, beta, stable, and deprecated models are recorded separately.
- Vendor benchmark charts do not become First LLM Studio quality evidence.
- A repository contract or local fixture proves source behavior only. It does
  not prove cloud authorization, production readiness, or external acceptance.
- Each refresh records the review date and changes the roadmap only when the
  finding changes a product decision or acceptance criterion.

## Product Comparison

| Product | Core punch | Runtime / Model Hub | Agent / RAG / Workflow | Fine-tune / Evaluation | Main gap relative to First LLM Studio | What to adopt |
| --- | --- | --- | --- | --- | --- | --- |
| **First LLM Studio** | Evidence-driven local model lifecycle | **Core:** MLX-aware catalog, hardware fit, profiles, server actions, normalized local/remote targets | **Core:** protected tools, Compare, ACL/citations, replay, typed workflows | **Core:** durable LoRA recipes, eval/save events, best checkpoint, adapter/export lifecycle, Benchmark lineage | Desktop distribution, heterogeneous runtime receipts, ecosystem scale, deployed identity/team proof, and independent production evidence remain incomplete | Preserve one lineage and make every borrowed capability evidence-aware |
| **LM Studio** | Local model-to-server ergonomics; separate Bionic Agent app | **Core:** desktop/headless service, CLI, GGUF/MLX discovery, download/load/unload, idle TTL, parallel requests, continuous batching, remote devices | **Integrated:** stateful API, MCP and tool use; Bionic adds coding/document workflows | **Not primary** | Fine-tune-to-release evidence is not a primary workflow in the reviewed material | Server-instance UX, hot switch, request diagnostics, explicit local/remote execution |
| **Ollama** | Lowest-friction local runtime distribution | **Core:** pull/create/copy/delete, resident-process state, simple API | **Ecosystem:** native tools, embeddings and structured outputs; full workbench supplied by clients | **Not primary** | Limited experiment, governance, and evidence UX | Stable backend adapter, structured output conformance, portable model packaging |
| **Open WebUI** | Broad team AI workspace | **Integrated:** many providers and Ollama | **Core:** hybrid RAG, reranking, tools, MCP, knowledge, arena and feedback | **Integrated:** evaluation/feedback, not a training studio | Less opinionated model-training and release lineage | Connector breadth, team resource permissions, RAG feedback and evaluation; keep extension execution isolated |
| **Jan** | Open-source local desktop plus terminal Agent | **Core:** model hub, llama.cpp/MLX/cloud, hardware fit, OpenAI-compatible server | **Integrated:** Projects, Assistants, MCP; preview Agent with shell/files/search, approvals, skills, memory and subagents | **Not primary** | Less complete quality/release control plane | Shared desktop/CLI session model, transparent server settings, approval-first local Agent |
| **AnythingLLM** | Workspace-centric private RAG and automation | **Integrated:** local/cloud providers and desktop recommendation | **Core:** workspaces, RAG, agents, flows, skills and scheduled jobs | **Not primary** | Less model/runtime and Fine-tune depth | Fast knowledge onboarding, workspace templates, approachable Agent flows |
| **Dify** | Visual AI application delivery | **Integrated:** provider/plugin catalog | **Core:** prompt apps, Agent strategies, low-code workflow, knowledge retrieval, datasource/trigger plugins | **Not primary** | Not a local hardware/model engineering workbench | Deployable workflow revisions, plugin taxonomy, application observability and review |
| **Cherry Studio** | China-friendly multi-provider desktop productivity | **Integrated:** broad provider switching | **Core:** knowledge bases with citations, search score, MCP, web search and prompt agents | **Not primary** | Limited reproducible model engineering evidence | Provider breadth, context-preserving model switch, citation inspection and desktop polish |
| **LLaMA-Factory** | Mature efficient-training breadth | **Integrated:** chat, export, vLLM/SGLang paths | Task-focused tool-use tuning | **Core:** many models, LoRA/QLoRA and preference methods, resume, monitors, MMLU/CEval/CMMLU, BLEU/ROUGE and quantized export | Not a general runtime/Agent/RAG operations studio | Backend capability matrix, parameter preflight, distributed/preference training, evaluation parity |
| **ModelScope SWIFT** | China ecosystem training plus multimodal evaluation breadth | **Integrated:** multiple inference backends | Task-focused | **Core:** training-time EvalScope, text/multimodal/custom datasets, OpenCompass/VLMEvalKit and multiple inference engines | Not a unified end-user model lifecycle workbench | Multimodal evaluator adapters, official dataset update policy, backend federation |
| **LocalAI** | Broad self-hosted local AI fabric | **Core:** modular backends, workers and hardware classes | **Core:** Agent/MCP/RAG/citations | **Integrated** | Desktop and experiment UX is less focused | Backend-neutral runtime contracts, distributed workers, policy middleware |

## Frontier Model and Agent Radar

This table is a provider-integration watchlist, not a claim that every model is
configured or paid for in the current installation.

| Provider | Official current reference | Agent reference | Product implication |
| --- | --- | --- | --- |
| OpenAI | [Self-serve fine-tuning shut down Dec 15](https://developers.openai.com/api/docs/deprecations#update-to-openais-self-serve-fine-tuning) | [Agent outcomes are public beta; Live video uses Live sessions](https://developers.openai.com/api/docs/changelog) | Job history is no longer available through this API; accessible tuned models can still serve until base shutdown |
| Anthropic | [OpenTelemetry export and Plugins API out of beta](https://platform.claude.com/docs/en/release-notes/overview) | MCP connector image results in beta; Git updates may wait for scans | Record the served version, redact traces and verify actual delivery |
| Google | [Argon deprecated](https://aistudio.google.com/docs/models/gemini-4-argon): existing projects route to Carbon; new projects cannot call it | [Helium and Live 1 GA; Decision 2 and Live Duplex 1 on v1beta](https://aistudio.google.com/docs/changelog) | Verify PDF layers and billed text; [cache pricing](https://aistudio.google.com/docs/caching) changes Jan 12, 2027 |
| DeepSeek | [deepseek-flash now serves revision 1214](https://api-docs.deepseek.com/quick_start/pricing) | Parallel tool results need call identity | Do not relabel old answers or treat the alias as a pin |
| MiniMax | [M4-Highspeed and partner hosting](https://platform.minimax.io/docs/api-reference/text-anthropic-api) require pay-as-you-go access | M3 thinking defaults differ by transport; third-party DeepSeek-Flash has separate controls | Bind host, model, protocol and entitlement |
| Kimi | [Catalog](https://platform.kimi.com/docs/models): K2 restricted, pre-November-1 users can continue; end-December retirement planned | Restricted-account discovery is implemented locally | Do not equate the retired-section heading with blanket retirement |
| Zhipu GLM | [GLM-5.4](https://docs.bigmodel.cn/cn/guide/models/glm-5.4) and [5.3-Flash variants](https://docs.bigmodel.cn/cn/guide/models/vlm/glm-5.3-flash) list multimodal inputs | Thinking required; [plain GLM-5.3](https://docs.bigmodel.cn/cn/guide/models/text/glm-5.3) is text only | Never infer capabilities from a shared prefix |
| Qwen | [CLI 0.30.9](https://github.com/QwenLM/qwen-code/releases/tag/v0.30.9) fixes 429 backoff and single-attempt handling | Standby workers and preview diagnostics are opt-in | Keep retries bounded and separate cold from warmed runs |

### December 21 Material Changes

- **Repeatability:** [LM Studio 0.4.32](https://lmstudio.ai/changelog/lmstudio)
  and [Bionic 1.2.7](https://lmstudio.ai/changelog/bionic-v1.2.7) can apply model
  preferences. [Ollama 0.40.25](https://github.com/ollama/ollama/releases/tag/v0.40.25)
  changes MLX handling of literal control-token text. Pin the build and observe
  the settings before attributing a change to weights.
- **Recovery:** [Open WebUI 0.14.3](https://github.com/open-webui/open-webui/releases/tag/v0.14.3)
  restores HTTP streaming and polling continuity. [LocalAI 5.3.0](https://github.com/mudler/LocalAI/releases/tag/v5.3.0)
  can keep a background response alive after disconnect. Reattach by run ID;
  never use client reconnection as authority to repeat work.
- **Inputs:** [Cherry Studio 2.2.9](https://github.com/CherryHQ/cherry-studio/releases/tag/v2.2.9)
  accepts a wider PDF representation. Do not relax local validation or assume
  equivalent PDF extraction, cost or coverage across transports.

### December 14 Material Changes (Historical)

**Reproduce the run, not just the model name.** [Bionic 1.2.6](https://lmstudio.ai/changelog/bionic-v1.2.6)
can choose context size and persist prompts. [Ollama 0.40.22](https://github.com/ollama/ollama/releases/tag/v0.40.22)
can restore MLX state from disk. [SWIFT 4.6.2](https://github.com/modelscope/ms-swift/releases/tag/v4.6.2)
documents a default that freezes affected tables on the host. Record actual
engine settings, cold versus restored runs and trainable parameters before comparing.

**Prove the result of cancellation.** [Dify](https://github.com/langgenius/dify/releases/tag/1.21.0)
exposes background polling and cancellation. [Cherry Studio](https://github.com/CherryHQ/cherry-studio/releases/tag/v2.2.8)
separates closing an ACP session from cancelling approval. Studio tests local
abort and revocation; hosted late results and scoped access still need evidence.
See the [18-source comparison](./competitive-review-2026-12-14.md) for the remaining
changes and the [execution order](./iteration-design-2026-12-12.md) for priorities.

### December 2 Material Changes (Historical)

The [bilingual report](./competitive-review-2026-12-02.md) separates effective
model migration from parameter removal and stable releases from nightly features.
Local text evaluation now supports registered loopback endpoints with actual-model
and timing receipts; model-variant checks and exact-loopback Origin tests exist.
They do not certify every engine or remote URL consumer. The December 2 baseline
was 526/528 with two inherited failures. Eight follow-ups changed at that review.

### November 23 Material Changes (Historical)

The [dated bilingual report](./competitive-review-2026-11-23.md) records all
18 sources and maps ten changed follow-ups to actual routes/tests. Bionic remote
execution, Open WebUI's Tether trust boundary, Dify scanner/HITL/telemetry changes
and LocalAI replacement preservation sharpen existing acceptance criteria.
Human-only approvals stay in place; sandboxed terminals do not imply sandboxed
stdio MCP. The source train remains 420 entries through v6.6.19. Three inherited
full-suite failures were reproduced before editing and remain explicitly reported;
focused checks are not a green full-suite or production claim.

The [November 16 review](./competitive-review-2026-11-16.md) remains a historical
snapshot. Its missing inbound/Responses/preflight contracts were subsequently
implemented on November 21; broader identity and execution acceptance is still open.

### October 26 Material Changes (Historical)

[Bionic 1.1.9](https://lmstudio.ai/changelog/bionic-v1.1.9) adds on-demand tool
discovery; [Open WebUI 0.12.4](https://github.com/open-webui/open-webui/releases/tag/v0.12.4)
makes skill lazy loading opt-in and compaction visible. Hiding UI controls does
not revoke capability. [Jan 0.8.7](https://github.com/janhq/jan/releases/tag/v0.8.7)
extends Stop to the whole turn, including tools and approval waits.
[Dify 1.18.0](https://github.com/langgenius/dify/releases/tag/1.18.0) adds portable
workspace resources and nested workflow controls; its new knowledge service is
beta and nested usage may be approximate.

[LocalAI 4.12.1](https://github.com/mudler/LocalAI/releases/tag/v4.12.1) tightens
user-URL redirect/address policy. Studio inference redirect refusal does not
prove URL download/DNS safety. [SWIFT 4.6.0](https://github.com/modelscope/ms-swift/releases/tag/v4.6.0)
adds decision-task recipes, not a Studio worker or hosted GLM vision entitlement.
LLaMA-Factory's selected stable reference is unchanged. Eight existing follow-ups
change; numbering, public defaults and `HOLD` / `BLOCKED` do not. See the
[dated review](./competitive-review-2026-10-26.md) for all 18 sources, actual
routes/tests, rejected expansion and that review's validation. Its missing-tool
cancellation and Hub URL findings were subsequently addressed within the
bounded November 2 implementation; the historical report is not rewritten.

### October 12 Material Changes (Historical)

[Bionic 1.1.8](https://lmstudio.ai/changelog/bionic-v1.1.8) adds decision APIs
and image-aware compaction. [Ollama 0.40.0](https://github.com/ollama/ollama/releases/tag/v0.40.0)
changes supported Apple Silicon engine selection; its note predates the prior
review. [0.40.3](https://github.com/ollama/ollama/releases/tag/v0.40.3) pauses
background upgrades. Pin manifests, backups and real engine versions.
[Open WebUI 0.12.0](https://github.com/open-webui/open-webui/releases/tag/v0.12.0)
extends in-loop compaction and versioned skill/shared-chat governance.
Jan, AnythingLLM, Cherry Studio and LocalAI have updated stable references;
their material parser, runtime and recovery deltas are scoped in the
[dated report](./competitive-review-2026-10-12.md). Dify, LLaMA-Factory and SWIFT
retain their reviewed stable references. The source train remains 405 entries,
with no default-model migration or change to `HOLD` / `BLOCKED`.

### September 30 Product Corrections (Historical)

Bionic adds transcript introspection while Splash remains experimental. Ollama
stable and prerelease runtime behavior must be evaluated separately. Open WebUI
adds terminal-scoped skills; AnythingLLM extends parser/sync fidelity; Cherry
adds identity-based pairing; LocalAI adds fleet operations. Jan, Dify,
LLaMA-Factory and SWIFT have no newer listed stable release in this review.
Direct sources and remaining acceptance are in the
[September 30 review](./competitive-review-2026-09-30.md); the
[September 14 report](./competitive-review-2026-09-14.md) remains historical.

## First LLM Studio Advantages

1. **One reproducible evidence graph.** Agent turns, Retrieval citations,
   Compare lanes, Benchmark runs, Fine-tune jobs, checkpoints, adapters,
   workflow execution, and release decisions can share immutable references.
2. **A more complete LoRA product loop.** Durable recipe inputs, capability
   preflight, training/eval/save markers, best-checkpoint selection, chart and
   report export, adapter attach/rollback, and release-package checks are one
   product path rather than disconnected commands.
3. **Local and remote models are comparable.** Runtime targets, profiles,
   provider health, failure classes, latency, token use, and quality evidence
   use shared contracts.
4. **Incomplete truth is visible.** Promotion gates, compatibility evidence,
   source/external/production separation, and fail-closed cloud controls reduce
   the risk of presenting a fixture as production proof.
5. **Apple Silicon is treated as a real constraint.** Hardware fit, unified
   memory pressure, MLX execution, prewarm, unload, and external storage are
   modeled in the user workflow.

## Weaknesses, in Competitive Priority Order

| Priority | Weakness | Competitive consequence | Required closure |
| --- | --- | --- | --- |
| P0 | Bounded discovery/lifecycle now exists, but new request constraints still need exact-model review | A catalog-only model can be visible without compatible thinking, tools or entitlement | Exact-model request policies and real account/fallback receipts; no implicit migration |
| P0 | Agent execution is less complete than managed-agent references | Durable long tasks, budgets, multi-agent work, sandbox lifecycle and resume are not yet one polished contract | Agent harness conformance, stateful interactions, isolated teams, managed/local sandbox adapter |
| P0 | Desktop and Local Server polish trails LM Studio/Jan | First-run, multi-instance serving, request diagnosis and remote-device use require more operator knowledge | Model-card operations, hot switch, batching/concurrency, idle TTL, logs and remote nodes |
| P1 | Runtime breadth is stronger in contracts than externally repeated deployments | Apple Silicon strength does not yet prove Linux/NVIDIA/AMD or separate-node reliability | Representative backend matrix and independent failover receipts |
| P1 | Local CSV/index transactions exist; connector fidelity and tenant isolation remain narrower | Open WebUI, AnythingLLM and Dify shorten enterprise onboarding | Web/PDF/Notion sync and deletion evidence, managed indexes and tenant RLS beyond local dataset keys |
| P1 | Training backend breadth trails LLaMA-Factory/SWIFT | Advanced model families, preference methods, distributed training and official multimodal evaluators need external tools | Federated MLX/LLaMA-Factory/SWIFT ports with capability-safe recipes and unified artifacts |
| P1 | Team and extension foundations lack public ecosystem scale | Fewer community integrations and less deployed multi-user proof | Signed marketplace policy, workspace templates, real OIDC/SCIM/RLS and cross-platform sandbox receipts |
| P2 | Release evidence is deep but can dominate product discovery | New users may see controls before achieving a first useful result | Progressive disclosure: guided quick path first, evidence drill-down always available |
| External | Apple signing, cloud KMS/Object Lock, real IdP, independent production and organization receipts remain absent | Distribution and production claims must stay blocked | Obtain independent receipts; do not replace them with local fixtures |

## Approved `v3.8.0-v3.9.4` Roadmap

Implementation update, 2026-09-02: all 15 repository-owned contracts are
source-complete and are classified `evidence-needed`. The `/experiments`
projection intentionally remains on local HOLD wherever it lacks measured
workload, provider-account, runtime, OS-sandbox, licensed multimodal, managed
RAG/training, multi-user, or independent acceptance receipts. Source completion
does not alter distribution or production status.

| Version | Product slice | Acceptance focus | Competitive source |
| --- | --- | --- | --- |
| `v3.8.0` | Competitive intelligence registry | Official-source records have owner, category, checked-at, digest, stability and change reason | Model catalogs and release notes |
| `v3.8.1` | Provider capability discovery | `/models` plus bounded probes detect text, vision, tools, structured output, thinking, context and availability | DeepSeek, OpenAI, Anthropic, Gemini, MiniMax, Kimi, GLM |
| `v3.8.2` | Workload routing scorecards | Quality, latency, cost, reliability, privacy and locality produce explainable route choices and fallback receipts | Frontier model tiering |
| `v3.8.3` | Agent harness conformance | Tool calls, approvals, resume, cancellation, idempotency, branching and session events run against a shared suite | Codex, Claude Managed Agents, Antigravity, Qwen Code |
| `v3.8.4` | Stateful interaction and cache adapter | Stateful/stateless turns, previous-interaction linkage, cache diagnostics and token savings are measurable | Gemini Interactions, OpenAI Responses, Anthropic cache diagnostics |
| `v3.8.5` | Isolated multi-agent teams | Parallel agents use isolated workspaces, shared tasks, bounded budgets and controlled merge/review | Qwen Agent Team, managed multi-agent systems |
| `v3.8.6` | Secure sandbox fabric | Local and remote tool execution share resource, network, secret, artifact and teardown policies | Claude/Google managed sandboxes, Codex sandboxing |
| `v3.8.7` | Multimodal capability and evaluator registry | Official documentation gates image/audio/video tasks; unsupported models explain why and link the source | Kimi, Gemini, SWIFT/EvalScope |
| `v3.8.8` | Model Hub operations v3 | Download, verify, load, serve, switch, unload, migrate and inspect are available on the canonical model card | LM Studio, Jan, Ollama |
| `v3.8.9` | Local Server diagnostics v3 | Multi-instance health, concurrency, batching, idle TTL, request logs, cancellation, accounting and API parity are testable | LM Studio/llmster, Ollama, LocalAI |
| `v3.9.0` | Governed connector and index lifecycle | Incremental sync, parser revisions, hybrid retrieval, reranker, ACL, deletion and rollback share a corpus revision | Open WebUI, AnythingLLM, Dify |
| `v3.9.1` | RAG quality and feedback loop | Citation, retrieval, answer, leakage, freshness and human feedback create repeatable regression gates | Open WebUI evaluation and team RAG |
| `v3.9.2` | Fine-tune backend federation | MLX, LLaMA-Factory and SWIFT recipes negotiate supported parameters and produce one artifact/report contract | LLaMA-Factory, ModelScope SWIFT |
| `v3.9.3` | Team Studio and governed marketplace | Shared profiles, prompts, recipes, datasets, extensions and workflows honor workspace policy and review | Open WebUI, Dify, AnythingLLM |
| `v3.9.4` | Competitive promotion gate | No competitive claim or roadmap change is fresh without a <=14-day official-source review and reproducible product evidence | This methodology |

Execution order is fixed by risk: `v3.8.0-v3.8.4` closes model and Agent drift;
`v3.8.5-v3.8.9` closes execution/runtime ergonomics; `v3.9.0-v3.9.3`
expands RAG, training and team workflows; `v3.9.4` makes the review cadence a
release gate. External production gates remain independent of this source plan.
The detailed ownership and remaining evidence are recorded in
[`v3.8.0-v3.9.4-competitive-product-plan-2026-09-02.md`](./v3.8.0-v3.9.4-competitive-product-plan-2026-09-02.md).

## Biweekly Review Playbook

The scheduled review runs no less frequently than every two weeks and applies
the following strategy loop:

1. **Detect:** check official model catalogs, release notes, product docs and
   maintained repositories; record additions, removals, deprecations and
   changed stability labels.
2. **Classify:** map each change to model/runtime, Agent/workflow, RAG,
   Fine-tune/evaluation, governance, observability or distribution.
3. **Verify locally:** determine whether the repository already has a real
   contract, only a UI/read-model, an external gate, or no implementation.
4. **Assess impact:** score user value, competitive urgency, implementation
   leverage, safety/operational risk and evidence cost.
5. **Decide:** update the matrix and roadmap only for a material delta; retain
   rejected ideas with a reason so the same novelty is not repeatedly proposed.
6. **Validate:** run document/link checks and focused repository validation;
   never push a claim that conflicts with release truth.

The automation prepares repository changes and a delta report for review. It
does not silently manufacture benchmark results, external receipts, production
approval, or remote release history.

## Official Sources

### Products

- [LM Studio desktop/headless/CLI comparison](https://lmstudio.ai/docs/app/basics/lmstudio-vs-llmster-vs-lms), [REST API](https://lmstudio.ai/docs/developer/rest), [model download](https://lmstudio.ai/docs/cli/local-models/get), [LM Link](https://lmstudio.ai/docs/lmlink/basics/add-device)
- [Ollama documentation](https://docs.ollama.com/), [OpenAI compatibility](https://docs.ollama.com/api/openai-compatibility), [tool calling](https://docs.ollama.com/capabilities/tool-calling), [structured outputs](https://docs.ollama.com/capabilities/structured-outputs)
- [Open WebUI features](https://docs.openwebui.com/features/), [tools](https://docs.openwebui.com/features/extensibility/plugin/tools/), [evaluation](https://docs.openwebui.com/features/administration/evaluation/)
- [Jan documentation](https://www.jan.ai/docs), [local API server](https://www.jan.ai/docs/desktop/api-server), [Agent](https://www.jan.ai/docs/agent), [MCP](https://www.jan.ai/docs/agent/mcp)
- [AnythingLLM documentation](https://docs.anythingllm.com/)
- [Dify plugin types](https://docs.dify.ai/en/develop-plugin/getting-started/choose-plugin-type), [knowledge retrieval](https://docs.dify.ai/guides/knowledge-base/retrieval)
- [Cherry Studio knowledge-base tutorial](https://docs.cherry-ai.com/en-us/knowledge-base/knowledge-base-tutorial), [Agents](https://docs.cherry-ai.com/cherry-studio-wen-dang/en-us/cherrystudio/preview/agents)
- [LLaMA-Factory WebUI](https://llamafactory.readthedocs.io/en/latest/getting_started/webui.html), [evaluation](https://llamafactory.readthedocs.io/en/latest/getting_started/eval.html)
- [ModelScope SWIFT evaluation](https://swift.readthedocs.io/en/v3.7/Instruction/Evaluation.html)
- [LocalAI documentation](https://localai.io/)

### Models and agents

- [OpenAI model catalog](https://developers.openai.com/api/docs/models)
- [Anthropic model catalog](https://platform.claude.com/docs/en/models/overview), [Claude Platform release notes](https://platform.claude.com/docs/en/release-notes/overview)
- [Gemini models](https://ai.google.dev/gemini-api/docs/models), [latest model](https://ai.google.dev/gemini-api/docs/latest-model), [managed agents](https://ai.google.dev/gemini-api/docs/agents), [Interactions API](https://ai.google.dev/gemini-api/docs/interactions-overview)
- [DeepSeek models and pricing](https://api-docs.deepseek.com/quick_start/pricing), [change log](https://api-docs.deepseek.com/updates), [List Models API](https://api-docs.deepseek.com/api/list-models)
- [MiniMax model catalog](https://platform.minimax.io/docs/guides/models-intro), [API overview](https://platform.minimax.io/docs/api-reference/api-overview), [Mini-Agent](https://platform.minimax.io/docs/token-plan/mini-agent)
- [Kimi model list](https://platform.kimi.com/docs/models), [vision models](https://platform.kimi.com/docs/guide/use-kimi-vision-model)
- [Zhipu GLM quickstart](https://docs.bigmodel.cn/cn/guide/start/quick-start), [GLM-5](https://docs.bigmodel.cn/cn/guide/models/text/glm-5)
- [Qwen3-Coder](https://qwenlm.github.io/blog/qwen3-coder/), [Qwen Code Agent Team update](https://qwenlm.github.io/qwen-code-docs/en/blog/updates/weekly-update-2026-06-18/), [worktree and steering update](https://qwenlm.github.io/qwen-code-docs/en/blog/updates/weekly-update-2026-07-23/)

---

# 中文结论

2026-12-21 复查 18 个产品与供应商，12 项更新、6 项维持原判断，详见[中英对照报告](./competitive-review-2026-12-21.md)。
既有项目请求 Argon 已转到 Carbon，新项目不能调用；DeepSeek 同名接口更换了修订。
两次成绩能否比较，要看实际响应、采样和缓存记录。同机复原题单不等于异机结果已复现。

本轮只调整 11 项后续验收，保留 420 个源码里程碑和 12 月 18 日更新后的执行顺序。W07 先做断线、重启与换盘。
[发布台账](../release-state.json)区分源码 1.5.1、GitHub 已记录发行版 v0.4.0 和桌面候选版 v1.1.0-rc.2。
分发 HOLD、生产 BLOCKED 不变，未自动迁移模型或发布。

本轮不是把 First LLM Studio 改造成另一个聊天客户端，而是进一步明确
它的差异化：**本地优先、证据驱动、覆盖模型工程完整生命周期的工作台**。

当前最强优势是 Agent、Retrieval、Compare、Benchmark、Fine-tune、Adapter、
Workflow 和发布门槛能共享可复现证据；最紧急的短板则是 provider 型号漂移、
Agent 长任务/多 Agent/沙箱闭环、Local Server 产品化、RAG 连接器与索引运维、
LLaMA-Factory/SWIFT 后端广度，以及真实多用户和外部生产证据。

因此 `v3.8.0-v3.9.4` 的 15 个源码版本依次处理：

1. 官方竞品情报注册表、模型能力探测、模型退役与自动降级；
2. 可解释模型路由、Agent conformance、stateful interaction/cache；
3. 隔离式多 Agent、统一沙箱、原生多模态 capability/evaluator registry；
4. Model Hub 与 Local Server v3；
5. 企业 RAG connector/index/quality lifecycle；
6. MLX、LLaMA-Factory、SWIFT 微调后端联邦；
7. Team Studio、受治理 marketplace 与双周竞品 promotion gate。

上述版本已推进为 `source-complete / evidence-needed`。Apple 签名、真实
Provider/workload、IdP/SCIM、异构远端节点、云 KMS/Object Lock、组织签收和
独立生产授权仍保持 `HOLD` / `BLOCKED`，不会因为源码契约或本地 fixture 被
提前标记为完成。
