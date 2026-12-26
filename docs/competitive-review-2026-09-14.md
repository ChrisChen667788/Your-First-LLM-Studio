# Competitive Review: 2026-09-14

Reviewed: 2026-09-14 (Asia/Shanghai). Baseline: the 2026-08-31 review.
Disposition: local changes for review only; no push, publication, paid provider
probe, runtime upgrade, or production approval.

The checkout contains source-complete `v6.0.0-v6.1.4` Activation Review
Workbench changes. This review preserves them but does not certify external
organization acceptance. The preceding activation validation record covers
[`v5.8.0-v5.9.4`](./release-evidence/v5.8.0-v5.9.4-activation-operations-2026-09-10.md).
The current batch is recorded in
[`v6.0.0-v6.1.4`](./release-evidence/v6.0.0-v6.1.4-activation-review-2026-09-13.md).
Source milestone numbering is not the public release version.

## First-Party Findings

All links below were inspected for this review. Release dates come from the
maintainer release metadata; a catalog observation without a dated announcement
is a correction to our baseline, not proof of a launch during this fortnight.
Stable means a non-prerelease release or an explicitly stable/active catalog
entry, never validation of First LLM Studio. Mixed catalogs need per-model
checks. The selection is a relevant sample, not an exhaustive model ranking.

| Product | Observed state and factual delta | Classification and implication |
| --- | --- | --- |
| LM Studio | [Bionic](https://lmstudio.ai/blog/introducing-lm-studio-bionic) is a separate app (July 16), with local/remote work and document checkpoints. [Auto Review](https://lmstudio.ai/blog/how-auto-review-works) (August 27) describes shell AST/capability analysis. | Previously omitted, not newly launched this fortnight. Separate runtime UX from Agent-app comparisons; parser approval is not OS isolation. |
| Ollama | [v0.34.0](https://github.com/ollama/ollama/releases/tag/v0.34.0), September 5, adds client tool-search/response-compaction compatibility; [v0.33.3](https://github.com/ollama/ollama/releases/tag/v0.33.3), September 2, reports cached prompt tokens. | Stable release delta. Add protocol-specific traces and distinguish billed cached tokens from local cache-hit estimates. |
| Open WebUI | [v0.11.3](https://github.com/open-webui/open-webui/releases/tag/v0.11.3), August 31, repairs conversation branches and stops startup on migration failure. | Stable baseline-day correction. Regression targets: reload/export branch identity and failed-upgrade behavior. |
| Jan | [v0.8.4](https://github.com/janhq/jan/releases/tag/v0.8.4), July 23, moves settings to a backend store and secrets to the OS keyring, retaining an older browser-storage downgrade snapshot. | Stable, older than the baseline. Review migration and downgrade disclosure; do not claim old browser copies disappear. |
| AnythingLLM | [v1.16.1](https://github.com/Mintplex-Labs/anything-llm/releases/tag/v1.16.1), August 27, groups Agent activity, warns before navigation aborts, and integrates Windows runtimes. | Stable, baseline correction. Background completion remains distinct from cancellation; no Windows support claim for this repository. |
| Dify | [1.17.1](https://github.com/langgenius/dify/releases/tag/1.17.1), September 10, adds dataset-scoped keys and parser repairs requiring re-import. Bundled Weaviate has a staged-upgrade warning. [1.17.0](https://github.com/langgenius/dify/releases/tag/1.17.0) already added sandbox snapshots and versioned skills. | Stable release delta plus older correction. Prioritize dataset isolation and explicit re-index/migration acceptance, not an automatic dependency upgrade here. |
| Cherry Studio | [v2.0.14](https://github.com/CherryHQ/cherry-studio/releases/tag/v2.0.14), September 9, labels automatic continuations, confirms export writes, and repairs PDF-table indexing. | Stable delta. Completion must represent a durable write; parser fixes require re-indexing. Its temporary DeepSeek catalog entry is not provider authority. |
| LLaMA-Factory | [v0.9.5](https://github.com/hiyouga/LlamaFactory/releases/tag/v0.9.5), May 30, includes Qwen3.5/3.6, Gemma4 and Transformers v5 compatibility. | Stable, no newer release observed on the inspected release list. Pin backend/environment versions before making training-parity claims. |
| ModelScope SWIFT | [v4.5.3](https://github.com/modelscope/ms-swift/releases/tag/v4.5.3), September 8, adds Qwen3.8-Flash-Next support, multimodal distillation and a last-checkpoint link, with resume/backend fixes. | Stable delta. Require real resume/export receipts; SWIFT remains preview-only in this repository. |
| LocalAI | [v4.9.0](https://github.com/mudler/LocalAI/releases/tag/v4.9.0), August 20, documents default-deny routes with exemptions and opt-in compression preserving complete tool-call units. | Stable, older correction. Test alias routes and tool-result pairing; no assertion that our routes have the same defect. |
| OpenAI | [Model catalog](https://developers.openai.com/api/docs/models) now recommends `gpt-6-astra`; GPT-5.6 tiers remain listed. [Agents API](https://developers.openai.com/api/docs/guides/agents-api/overview) documents managed sessions and sandbox execution; examples use beta SDK namespaces. | Current catalog correction. Do not infer account access or blanket GA for every Agent surface from the model listing. |
| Anthropic | [September release notes](https://platform.claude.com/docs/en/release-notes/overview) add Fable 5.1 (September 1), model-specific tool-choice/thinking-history rules, and Managed Agents permission-evaluation events (September 10). [Lifecycle table](https://platform.claude.com/docs/en/about-claude/model-deprecations) still marks Fable 5 active. | Active model delta, with beta features separately documented. Add model-specific request/replay tests; newer does not mean older is deprecated. |
| Google | [Catalog](https://ai.google.dev/gemini-api/docs/models) labels `gemini-3.8-flash` stable, keeps 3.7 stable and 3.1 Pro preview. [Managed agents](https://ai.google.dev/gemini-api/docs/agents) remain Public Preview. | Current catalog correction. Preserve stability, hosted execution and network-policy distinctions. |
| Qwen | [Qwen3.8-Flash-Next model card](https://huggingface.co/Qwen/Qwen3.8-Flash-Next) describes an experimental architecture preview. [September 13 Qwen Code nightly](https://github.com/QwenLM/qwen-code/releases/tag/v0.23.3-nightly.20260913.faa395885e) adds goal budgets and cross-session messaging. | Preview, not a stable CLI promotion or generic callable `qwen3-coder` ID. Keep weight IDs, API aliases, SDK versions and CLI tags separate. |
| DeepSeek | [September 10 changelog](https://api-docs.deepseek.com/updates/) releases V4.1 Flash as `deepseek-flash`; V4 Flash identities temporarily redirect. V4 Pro service continues after September 14. The log announced legacy chat/reasoner retirement for July 24. | Released model plus compatibility aliases. Do not prematurely retire V4 Pro or mistake an alias redirect for a pinned model version. No authenticated legacy-endpoint probe was performed. |
| MiniMax | [Current SDK contract](https://platform.minimax.io/docs/api-reference/text-anthropic-api) confirms `MiniMax-M3` with image/video blocks; M2.7 remains text/tool-only. | The old M3-is-unconfirmed assumption is obsolete as a vendor fact. This does not validate the local M3 account alias, transport, licensed assets, or native inference. |
| Kimi | [Catalog](https://platform.kimi.com/docs/models) lists K3 and K2.7 Code alongside K2.6; K2.5 and moonshot-v1 were retired August 31. | Current model and retired-alias correction. Remove retired fallback candidates in a separately tested routing change. |
| Zhipu GLM | [GLM-5.2 contract](https://docs.bigmodel.cn/cn/guide/models/text/glm-5.2) confirms the same text model ID, tools and structured output. | No material model-ID change verified. Vision-family capabilities must not be attributed to this text endpoint. |

## Repository Reconciliation

These are code-inspection findings, not paid inference or production tests.

| Ownership and surface | Actual implementation | Remaining work |
| --- | --- | --- |
| [`source-registry.ts`](../features/competitive/source-registry.ts), `/api/competitive/registry` | Dated built-ins, durable stored records, content-change decisions, freshness projection. This review refreshes 18 built-ins. Existing stored records win by ID. | Do not silently overwrite operator reviews. A docs edit or HTTP fetch does not accept pending changes or mint external receipts. |
| [`provider-capabilities.ts`](../lib/agent/provider-capabilities.ts), `/api/providers/capabilities` | Model-list discovery and policy candidates exist. Kimi still includes K2.5; DeepSeek policy still describes V4 Flash/text-only; Anthropic deprecation labels need per-model reconciliation. | Planned routing migration with exact model/transport/stability checks. This review deliberately does not alter routing order, credentials, or paid defaults. |
| [`interaction-cache.ts`](../features/agent/interaction-cache.ts), [`harness-conformance.ts`](../features/agent/harness-conformance.ts) | Local attribution and event validators; explicit ban on inferring financial savings from prompt-token observations. | Native compaction, cached-token usage, thinking-prefix preservation and complete tool-call/result replay need protocol-specific runs. |
| [`secure-sandbox-fabric.ts`](../features/extensions/secure-sandbox-fabric.ts) | Policy evaluation, not independent proof of OS process/network isolation. | Scoped denial and approval-reason traces plus real teardown/isolation receipts. Do not enable unattended actions based on competitor examples. |
| [`connector-index-lifecycle.ts`](../features/retrieval/connector-index-lifecycle.ts) | A reference corpus validates revision/deletion/rollback semantics. | Actual CSV leading-zero/empty-cell, PDF/Notion table, re-index read-back, dataset-key isolation and failed-upgrade tests are planned. |
| [`backend-federation.ts`](../features/finetune/backend-federation.ts), [`training-execution-plan.ts`](../features/finetune/training-execution-plan.ts) | Negotiated plans and common artifacts; SWIFT execution is explicitly preview-only in tests. | Pin SWIFT/Transformers versions and run independent workers through resume, evaluation and export before declaring parity. |
| Activation operations and the dirty v6 workbench | Committed signed intake/operations exist; the in-progress workbench adds operator review. | Keep this implementation sequence intact. Market research does not sign off the unfinished UI or change `HOLD` / `BLOCKED`. |

## Roadmap Decision

No new numbered release train, deadline, public version, or completion status is
created. The typed train's `nextSlice` text records the following **planned
follow-up acceptance work** against existing ownership. Historical source
completion applies to the original contract, not these new scenarios.

1. P0, Provider: model-specific alias, lifecycle and protocol reconciliation;
   test retired Kimi aliases, DeepSeek redirects and continuing Pro service,
   Claude tool-choice/replay constraints, and MiniMax modality/transport scope.
2. P0, Agent/Runtime: tool-result pairing across compaction/reload/cancel,
   native cached-token attribution and approval-decision provenance. A local
   reducer or event fixture alone cannot close this requirement.
3. P1, Retrieval: source-to-index table fidelity, dataset-scoped access,
   explicit re-indexing and fail-closed migration behavior.
4. P1, Fine-tune: version-pinned backend resume/eval/export runs. Keep SWIFT
   preview-only until a real worker and artifacts satisfy the existing gates.

These are recommended closure priorities after the current workbench batch,
not an instruction to interrupt it or run a vendor installer.

## Rejected or Deferred

- Copying a broad chat/office suite, voice keyboard or video-generation UI:
  dilutes the training/evaluation workbench and lacks an evidenced user need.
- Automatically selecting a newly advertised expensive model or an expired
  preview alias: catalog presence does not establish availability or consent.
- Treating an Agent nightly, model card, vendor score, generated promotional
  metric, or a green local fixture as production evidence: wrong evidence tier.
- Replacing all persisted source records or clearing pending reviews after a
  fetch: destroys review provenance and masks unresolved changes.
- Reproducing Dify's Weaviate upgrade here: this review has not identified that
  deployed dependency in this repository; it contributes an acceptance pattern.

## Validation

| Check executed on September 14 | Result |
| --- | --- |
| `tsx --test tests/competitive-review.test.ts tests/competitive-roadmap.test.ts tests/competitive-product-train.test.ts` | 19/19 passed, including 8 new review regressions |
| `npm test` | 284/284 passed, 0 failed, 0 skipped, against the combined dirty checkout |
| `npm run typecheck:changed` | `core-scripts` and `app` passed |
| `npm run typecheck:core:shared` | Passed |
| `npm run lint` | Source hygiene passed; lint does not itself perform typechecking |
| `git diff --check` | Passed |
| New report's relative links and README no-star-chart guard | Passed in the focused tests |

The registry GET check invokes the real route handler in-process against an
isolated temporary data directory. Fetch scenarios use controlled responses;
they verify that changed/failed fetches cannot accept claims, renew their review
date, or overwrite stored reviews. They are not live provider measurements.
The initial test invocation failed because the CommonJS runner rejects
top-level await; moving imports into the test setup hook resolved it.

No UI code was changed by this review, so no new browser/build acceptance is
claimed. The preceding workbench's pending browser validation remains pending.
No paid model benchmark, external worker, production deployment, remote push,
release tag, or publication was performed. The new source defaults affect fresh
registries only; existing persisted entries remain unchanged, including their
original review dates and unresolved decisions.

## 中文摘要

本轮覆盖 10 个同类产品及 8 个模型/Agent 厂商。主要修正型号与退役状态，
补充压缩/恢复、权限、RAG 数据保真和训练后端兼容性的验收要求。
新发布、补核旧事实、稳定版、预览版和已退役型号分开记录。现有 15 版本开发
继续保留；本次不新增版本号、不切换付费模型、不替换已有人工审阅记录，也不
推送 GitHub 或 ModelScope。分发 `HOLD`、生产 `BLOCKED` 不变。
