# Release Train and Post-v1 Product Roadmap

## 2026-12-21 · 续测与兼容性验收 / Recovery and compatibility

[复查报告与一手来源](./competitive-review-2026-12-21.md) · [版本计划](../features/experiments/release-train.ts) · [执行顺序](./iteration-plan-after-50-2026-12-18.md)

| Existing entries / 既有版本 | Acceptance change / 验收变化 |
| --- | --- |
| W07: v1.7.3, v1.10.5, v1.11.1 · planned | Reattach by ID, reconcile before retry, preserve originals on failed moves. 断线查原运行，未知不重发，换盘失败保留原件。 |
| v3.8.1, v3.8.2, v3.8.7, v3.8.8, v3.8.9 · evidence-needed | Check project eligibility, alias revision, PDF cost, actual sampling and terminal markers. 按项目、版本、模态费用及运行参数核对，区分断流与完成。 |
| v3.8.3, v3.9.2, v3.9.3 · evidence-needed | Check background results, retired training APIs and served plugin revisions. 核实后台任务终态、训练接口退役及实际插件版本。 |

Only these eleven `nextSlice` values change. No new versions or paid defaults. 仍为 420 项，分发 HOLD，生产 BLOCKED。

## 2026-12-18 · 再次换模与异机复测 / Second model choice and reproducibility

[最新 13 周与 30 个版本](./iteration-plan-after-50-2026-12-18.md) · [50 项历史交付](./implementation-50-2026-12-18.md) · [工程台账](../features/experiments/release-train.ts)

优先验证主动复用、独立首装和异机可比性，再验证开放任务、量化、上下文与 LoRA。W02–W14 共 28 项拟议增量。开发日期从 2026-12-21 到 2027-03-21。9 个按需版本与 4 项外部验收单列，不承诺到期发行。

The new schedule supersedes the earlier weekly calendar. It prioritizes a user’s next real model choice, independent setup and reproducibility. Prior status and release requirements remain unchanged.

## 2026-12-18 · Multilingual model evaluation / 全球用户评测

[逐版计划与验收](./iteration-design-2026-12-18.md) · [竞品与分片核查](./global-benchmark-review-2026-12-18.md) · [工程版本记录](../features/experiments/release-train.ts)

This earlier plan is retained as a scope reference. It retains all 30 work items and existing release requirements. The curated catalog now supports local search, installation and replay. Independent cross-device testing remains open.

## 2026-12-14 · Acceptance changes / 验收变化

[Review and official sources](./competitive-review-2026-12-14.md) · [Typed train](../features/experiments/release-train.ts). Eleven existing `nextSlice` fields changed; all remain `evidence-needed`. No renumbering or change to the December 12 schedule.

- v3.8.1 / v3.8.2 / v3.8.4 / v3.8.7: served identity, dated cache charges, prefix changes and modality-specific calls. 核对实际型号、计费生效日、上下文变更和模态接口。
- v3.8.3 / v3.8.6 / v3.9.0 / v3.9.3: late results after cancellation, sandbox egress, retained copies and grant revocation. 验证取消后迟到结果、沙箱出网、残留副本和撤权。
- v3.8.8 / v3.8.9 / v3.9.2: effective engine settings, native vs SSE termination and training parameter placement. 记录引擎实际配置，区分两种流结束标记，核对训练参数位置和冻结状态。

[Release ledger](../release-state.json): source v1.5.1, recorded GitHub release v0.4.0, desktop candidate v1.1.0-rc.2. Distribution `HOLD`; production `BLOCKED`. 台账不代表本轮发布或远端实时查询。

## 2026-12-12 逐版验收与取舍

[最新 30 份设计](./iteration-design-2026-12-12.md)分为 5 个优先交付、3 个硬件验证、2 个条件试验与 20 个按需启动的版本。11 条现有 nextSlice 补充实现与验收，原始版本状态和发行条件保留。

## 2026-12-11 后续版本实施明细

26 个 planned 版本、v1.7.0、v3.8.9 和两个外部受阻版本已列出可交付切片、依赖与验收方法。[30 份逐版设计](./iteration-design-2026-12-11.md)

## 2026-12-05 执行顺序与原版本归属

见[全量版本处置与逐周验收](./personal-evaluation-roadmap-2026-12-05.md)。v1.7.0 / v1.8.2 补齐评测可信度，v1.9.2 收敛首次使用，v3.8.9 承接单模型服务负载，v1.10.2 承接设备、配方与可比性，v1.9.0 单独验安装分发。用户在另一台 Mac 的自测可以增加该配置的实测记录。企业门槛仍按对应版本追踪。[产品内版本列车](../features/experiments/release-train.ts)

## 2026-12-02: effective migrations and runtime identity

The [18-source bilingual review](./competitive-review-2026-12-02.md) changes eight existing `nextSlice` values: v3.8.1, v3.8.2, v3.8.3, v3.8.6, v3.8.8, v3.8.9, v3.9.0 and v3.9.3. P0 distinguishes effective Gemini routing, Claude model retirement versus fast-mode removal, budget-preserving retries, cancellation and shared-worker ownership. P1 binds costs and engine/model identity to dated evidence and scopes retention claims by storage surface. Unchanged prefix, modality and training follow-ups retain their November 23 dates. No objective, historical acceptance or status changes.

本次核对已有环回端点评测、返回型号记录和取消测试，不扩大成远端接入或完整引擎验收。420 项至 v6.6.19、公开 1.5.1、HOLD / BLOCKED 不变。全量基线 526/528 通过；Compare 归属检查已由后续工作修复，剩余两项已有失败保留。不改历史报告，不提交、打标签或推送。

## 2026-11-23: existing acceptance criteria refreshed

The [current bilingual review](./competitive-review-2026-11-23.md) changes only ten `nextSlice` values: v3.8.1, v3.8.3, v3.8.4, v3.8.6, v3.8.7, v3.8.8, v3.8.9, v3.9.0, v3.9.2 and v3.9.3. Actual v6.6.10-v6.6.19 code is reconciled before specifying remaining protocol, native-prefix/payer identity, nested stop, URL/sandbox, model replacement, scanner and worker/package acceptance. New vendor references remain observations; Responses probes do not enable generic Agent Responses dispatch, and local grants/cleanup plans do not execute remote resources.

本轮不新增里程碑、不改 objective/status/历史验收，仍为 420 项、开发 v1.7.0-v6.6.19 source、公开 1.5.1、HOLD / BLOCKED。三项修改前已有的全量测试失败保留并说明原因，不通过放宽断言冒充完成。仅本地待审，不提交、打标签或推送 GitHub/ModelScope；历史批次报告保持原样。

## 2026-11-16: competitive review and remaining acceptance

The [18-source bilingual review](./competitive-review-2026-11-16.md) reconciles the November 2 implementation and changes only nine existing `nextSlice` values: v3.8.1, v3.8.3, v3.8.4, v3.8.6, v3.8.7, v3.8.9, v3.9.0, v3.9.2 and v3.9.3. P0 now distinguishes complete signed-prefix/account binding, real inbound browser-request protection and nested execution ownership from the already implemented wire, cancellation and Hub transport controls. P1 adds exact protocol/modality, hosted search, restore authority and package lineage checks. Vendor stable/preview/deprecated and account-gated states stay separate from local implementation and production acceptance.

2026-11-21：用户确认从 11 月 16 日复查的九项 nextSlice 中派生优先级最高的五个源码里程碑 v6.6.10-v6.6.14。该批落地后列车共 415 项；公开 v1.5.1、分发 HOLD、生产 BLOCKED 不变，无付费默认迁移、提交或推送。方案与实现边界见 [v6.6.10-v6.6.14 计划](./v6.6.10-v6.6.14-request-boundary-plan-2026-11-21.md) 和 [双语本地验证](./release-evidence/v6.6.10-v6.6.14-request-boundary-2026-11-21.md)。

2026-11-21 后续批次：用户确认从剩余 P1 nextSlice 派生 v6.6.15-v6.6.19，已实现 Responses API 运行时一致性、DeepSeek 托管搜索、embedding 空间迁移门禁、SWIFT 安全预检和 Workflow 包 lineage/临时授权。当前源码列车 420 项；公开版 v1.5.1、分发 HOLD、生产 BLOCKED 未变。实施计划：[v6.6.15-v6.6.19](./v6.6.15-v6.6.19-post-review-plan-2026-11-21.md)，静态验证：[双语记录](./release-evidence/v6.6.15-v6.6.19-post-review-2026-11-21.md)。


## 2026-11-02: v6.6.5-v6.6.9 compatibility and safety

The [five source milestones](./v6.6.5-v6.6.9-compat-safety-plan-2026-11-02.md) implement the October 26 priorities in native Messages dispatch, restricted-model discovery, tool cancellation/approval and Hub downloads. See the [bilingual validation record](./release-evidence/v6.6.5-v6.6.9-compat-safety-2026-11-02.md) for actual checks and excluded claims. 410 source milestones through v6.6.9; public v1.5.1, distribution HOLD and production BLOCKED are unchanged. Hosted workflow stop/resume, billing/compaction, independent provider accounts and deployed egress tests remain open.

## 2026-10-26 competitive review follow-up

The [current bilingual report](./competitive-review-2026-10-26.md) updates only
`nextSlice` for `v3.8.1`, `v3.8.3`, `v3.8.4`, `v3.8.6`, `v3.8.7`, `v3.9.0`,
`v3.9.2`, `v3.9.3`. No milestone objective, historical acceptance, status or
number changes. P0 covers API-version/model compatibility, running-tool and
approval cancellation, observable compaction and URL redirect/DNS policy.
P1 adds precise modality budgets, governed paid search, decision-task recipe
preflight and workspace package/skill authorization. Existing transport bounds
are implemented locally, not tasks to repeat or proof of these broader contracts.

Kimi's October 31 new-user restriction and planned end-December retirement stay
separate from current availability. New watchlist IDs remain unreviewed runtime
support; old IDs are not retired by catalog omission. `v3.8.8`/`v3.8.9` retain
October 12 follow-ups. Train stays 405 entries through `v6.6.4`, public `v1.5.1`,
distribution `HOLD`, production `BLOCKED`. No runtime/dependency upgrades, paid
defaults, commit, push or publication.

## 2026-10-12 competitive review follow-up

The [current review](./competitive-review-2026-10-12.md) updates only eight
existing planned follow-ups: `v3.8.1`, `v3.8.3`, `v3.8.4`, `v3.8.7`, `v3.8.8`,
`v3.8.9`, `v3.9.0`, `v3.9.3`. Recent local transport controls are not tasks
to repeat and do not prove independent account/runtime acceptance. Haiku
request rules, signed replay, engine/model migration, native images, additional
parsers/embedding revisions and multi-user ownership are the remaining focus.
The `v3.9.2` training follow-up, all historical statuses and acceptance,
405 entries through `v6.6.4`, public `v1.5.1` and `HOLD` / `BLOCKED` stay unchanged.
No automatic paid-default migration, runtime upgrade, commit or publication.

## 2026-10-08 v6.6.0-v6.6.4 provider response lifecycle

Five implemented [source boundaries](./v6.6.0-v6.6.4-provider-response-lifecycle-plan-2026-10-08.md)
cover inference redirect refusal, header/body cancellation deadlines, actual-byte
budgets, fail-closed streaming assembly and redacted recovery. Direct chat and
delegated tools use the same transport; a failed later request cannot repeat
an already attempted tool loop. The typed train has 405 entries through `v6.6.4`;
the five new entries remain `evidence-needed` for independent workloads.
See the [validation record](./release-evidence/v6.6.0-v6.6.4-provider-response-lifecycle-2026-10-08.md).
No paid default, public `v1.5.1`, distribution `HOLD` or production `BLOCKED` changes.

## 2026-10-06 v6.5.5-v6.5.9 runtime conformance continuation

Five implemented [source boundaries](./v6.5.5-v6.5.9-runtime-conformance-plan-2026-10-06.md)
harden exact-model probe gating, bounded/no-redirect transport, redacted
evidence, optional-probe dependencies and current fleet baseline matching.
The typed train has 400 entries through `v6.5.9`; these five remain
`evidence-needed`. Real-version runtime matrices and external owner receipts
are not complete. See the [validation record](./release-evidence/v6.5.5-v6.5.9-runtime-conformance-2026-10-06.md).
Public `v1.5.1` and `HOLD` / `BLOCKED` are unchanged.

## 2026-10-01 v6.4.0-v6.5.4 product continuation

The [next fifteen source milestones](./v6.4.0-v6.5.4-product-continuation-plan-2026-10-01.md)
turn selected September 30 follow-ups into implemented controls in existing
dispatch, replay, conformance, skill-grant, reference connector, and local MLX
launch paths. The typed train is 395 entries through `v6.5.4`; each new item
remains `evidence-needed`. Live account eligibility, persistent signed replay,
managed connector ingestion, sandboxed skill execution, exact MLX resume and
independent worker parity are not implied. See the
[validation record](./release-evidence/v6.4.0-v6.5.4-product-continuation-2026-10-01.md).
Public `v1.5.1` and `HOLD` / `BLOCKED` are unchanged.

## 2026-09-30 competitive review follow-up

The [current review](./competitive-review-2026-09-30.md) updates eight existing
`nextSlice` descriptions after reconciling the completed September 21 source
work: provider contracts, Agent replay/cache, modality/runtime acceptance,
connector fidelity, training-worker parity and skill provenance. These are
planned or externally gated follow-ups, not eight completed integrations.
The typed train remains 380 milestones through `v6.3.4`; public `v1.5.1` and
all existing statuses are unchanged. Catalog refresh is not runtime migration,
independent evidence or permission to publish. Distribution is `HOLD` and
production is `BLOCKED`.

## 2026-09-21 v6.2.0-v6.3.4 product recovery

The [fifteen-milestone continuation](./v6.2.0-v6.3.4-product-recovery-plan-2026-09-21.md)
implements provider lifecycle/discovery/dispatch (4), Agent native usage/replay
(4), CSV/dataset/index recovery (4), and training pins/preflight/read-back (3).
The typed train now has 380 source milestones. All new entries remain
`evidence-needed` for independent workload acceptance. Local implementation and
validation do not grant paid-model migration, exact MLX resume, managed-index
isolation, backend-worker parity, distribution or production authority.
See the [operator guide](./product-recovery-operator-guide.md) and
[validation record](./release-evidence/v6.2.0-v6.3.4-product-recovery-2026-09-21.md).

## 2026-09-18 v6.0.0-v6.1.4 activation review workbench

The fifteen source boundaries are complete: bounded review queries and
manifest selection, lineage/coverage/conflict/quarantine views, authenticated
case actions, rotation and decision preflight, snapshot-fenced admission,
verified restore and preview, audit lifecycle, CLI workflows, and the
bilingual browser workbench. Local validation records 284 tests, 96 route
checks, and four desktop/mobile locale configurations. See the [plan](./v6.0.0-v6.1.4-activation-review-plan-2026-09-13.md),
[operator guide](./activation-operations-operator-guide.md), and [validation
record](./release-evidence/v6.0.0-v6.1.4-activation-review-2026-09-13.md).
External organization acceptance remains pending; distribution stays `HOLD`
and production stays `BLOCKED`.

## 2026-09-14 competitive review follow-up

The [dated review](./competitive-review-2026-09-14.md) covers all 18 tracked
products/providers. Keep the current v6 workbench sequence. Afterwards, prioritize
model/alias lifecycle and model-specific transport tests, compaction/replay and
cached-token attribution, RAG parser/re-index/dataset isolation, then pinned
training-backend recovery. At review time these were **planned follow-up scenarios**, reflected
in the typed train's `nextSlice`, not new completed versions. No public version,
production approval, routing default or automatic publication is changed.

## 2026-09-10 v5.8.0-v5.9.4 activation operations

The preceding v5.6-v5.7.4 batch established actual Ed25519 verification and
durable signed intake. This continuation numbers fifteen operator boundaries:
policy registry, trust snapshot, authority rotation and admission, replay and
freshness, discrepancy projection, quarantine claims and fencing, currentness
quorum, decision admission and one-shot consumption, the non-authorizing
firewall, portable audit export, and reverified merge. Local source evidence
cannot grant distribution or production authority. See the [implementation
plan](./v5.8.0-v5.9.4-activation-operations-plan-2026-09-10.md).

## 2026-09-09 v5.6.0-v5.7.4 verified activation intake

The preceding plan ended at v5.5.4. This continuation numbers fifteen concrete
intake boundaries: strict envelopes, public-key trust, actual signatures,
issuer/audience scope, key validity, atomic batches, replay protection,
revision control, preview, independent pairing, renewal/revocation, signed
resolution, decision verification, backup merge, and API/CLI/inbox operations.
See the [implementation plan](./v5.6.0-v5.7.4-activation-intake-plan-2026-09-09.md).
Source milestones are distinct from public releases and external acceptance.

## 2026-09-09 v5.4.0-v5.5.4 external evidence activation train

The next 15 source versions define what an independently reviewable activation package must contain after relay: one bounded relay/handoff manifest, current signed global stage evidence, paired observer and receipt evidence for all fourteen domains, quarantine, expiry/replay exclusion, and a decision request pinned to a separate authority. The default activation intake remains unavailable. A locally stored manifest or decision-shaped receipt cannot authorize distribution or production. See the [`implementation plan`](./v5.4.0-v5.5.4-external-evidence-activation-plan-2026-09-09.md) and [`source-gate record`](./release-evidence/v5.4.0-v5.5.4-external-evidence-activation-source-gate-2026-09-09.md). External remains `HOLD`; production remains `BLOCKED`.

## 2026-09-08 v5.2.0-v5.3.4 external evidence relay train

The next 15 source versions provide a controlled relay boundary after external handoff: pinned HTTPS authority descriptors, opaque one-shot credential resolution, bounded digest-only request/receipt envelopes, strict intake, quarantine, freshness/replay protection, fourteen-domain reconciliation, independent decision relay, and a non-authorizing production firewall. The default transport remains unavailable until a controlled resolver and authority endpoint are configured. See the [`implementation plan`](./v5.2.0-v5.3.4-external-evidence-relay-plan-2026-09-08.md) and [`source-gate record`](./release-evidence/v5.2.0-v5.3.4-external-evidence-relay-source-gate-2026-09-08.md). External remains `HOLD`; production remains `BLOCKED`.

## 2026-09-08 v5.0.0-v5.1.4 external evidence handoff train

The next 15 source versions provide the safe delivery boundary after an authority campaign: digest-only handoffs, short-lived credential/trust/rotation/archive witnesses, observer delivery, authority dispatch, signed receipt verification, discrepancy state, fourteen-domain coverage, renewal, decision requests, and production safety interlock. Nine deterministic controls pass locally; persisted handoffs, witnesses, observer receipts, verified receipts, and coverage remain zero. See the [`implementation plan`](./v5.0.0-v5.1.4-external-evidence-handoff-plan-2026-09-08.md) and [`source-gate record`](./release-evidence/v5.0.0-v5.1.4-external-evidence-handoff-source-gate-2026-09-08.md). External remains `HOLD`; production remains `BLOCKED`.

## 2026-09-08 v4.8.0-v4.9.4 evidence authority campaign train

The next 15 source versions operationalize the remaining external-evidence request without granting authority: opaque credential references, strict non-local HTTPS profiles, trust snapshots, retention-policy digests, complete fourteen-domain campaign manifests, independent assignments, short-lived challenges, receipt intake/quarantine, renewal, escrow coverage, and release/production separation. Nine deterministic controls pass locally; persisted external profile, campaign, receipt, and coverage counts remain zero. See the [`implementation plan`](./v4.8.0-v4.9.4-evidence-authority-campaign-plan-2026-09-08.md) and [`source-gate record`](./release-evidence/v4.8.0-v4.9.4-evidence-authority-campaign-source-gate-2026-09-08.md). External remains `HOLD`; production remains `BLOCKED`.

## 2026-09-08 v4.6.0-v4.7.4 evidence acceptance lifecycle train

The next 15 source versions operationalize the boundary after adjudication: strict authority configuration, durable package intake, state transitions, independent re-observation, external verification/read-back challenge contracts, decision and revocation ledgers, portable import, evidence aging, and distribution handoff. All source contracts are implemented. Eight deterministic lifecycle controls pass locally; externally verified package coverage is `0/14`, and no controlled authority, immutable archive, independent observer, or distribution approval is configured. See the [`implementation plan`](./v4.6.0-v4.7.4-evidence-acceptance-plan-2026-09-08.md) and [`source-gate record`](./release-evidence/v4.6.0-v4.7.4-evidence-acceptance-source-gate-2026-09-08.md). Distribution remains `HOLD`; production remains `BLOCKED`.

## 2026-09-07 v4.4.0-v4.5.4 evidence adjudication and retention train

The next 15 source versions add the decision boundary after collection: reviewer attestation/issuer/separation/quorum, immutable artifact read-back and retention, domain metric policy and threshold binding, re-observation, acceptance packages, portable exports, revocation, and a final adjudication gate. All source contracts are implemented. Seven deterministic policy controls pass locally; accepted workload-package coverage is `0/14`, and no external identity, immutable archive, or independent-observer receipt is configured. See the [`implementation plan`](./v4.4.0-v4.5.4-evidence-adjudication-plan-2026-09-07.md) and [`source-gate record`](./release-evidence/v4.4.0-v4.5.4-evidence-adjudication-source-gate-2026-09-07.md). Distribution remains `HOLD`; production remains `BLOCKED`.

## 2026-09-05 v4.2.0-v4.3.4 evidence collection control train

The next 15 versions are source-complete (all fifteen source milestones implemented).
Four control
milestones add strict collection jobs, an atomic idempotent queue, bounded
lease/heartbeat/fencing, and a complete feature-owned collector registry. Ten
domain plans cover all fourteen v4.0.0-v4.1.3 evidence operations exactly once:
Provider catalogs and routing, Agent harness/workers/cache billing, licensed
multimodal evaluation, model transfer/runtime, managed RAG, federated training,
and sandbox/team assets. Provider catalog and routing quality/shadow execution
are wired, and the other eight domain adapters are feature-owned dispatchers
that reject reference, fixture, and derived read models before receipt submission.
The final v4.3.4 bundle requires distinct-ID
review and cannot bypass the upstream evidence-operations gate. See the
[`implementation plan`](./v4.2.0-v4.3.4-evidence-collection-plan-2026-09-05.md)
and [`source gate`](./release-evidence/v4.2.0-v4.3.4-evidence-collection-source-gate-2026-09-07.md).

Validated state is `15/15` source, `4/15` local control passes, zero jobs, zero
accepted receipts, and zero external verification. Distribution remains `HOLD`
and production remains `BLOCKED`.

## 2026-09-03 v4.0.0-v4.1.4 evidence operations train

The next 15 versions are now source-complete and evidence-needed. They convert
the remaining provider, workload-quality, Agent, sandbox, multimodal, model
transfer, Local Server, managed RAG, federated training, and team-governance
gaps into strict observed-receipt operations. The shared candidate contract is
schema-, identity-, digest-, metric-, and time-bound; accepted candidates can
close only local evidence. The aggregate `v4.1.4` gate cannot pass until all 14
domain operations pass, and no local candidate grants external, distribution,
or production authority. See the
[`implementation plan`](./v4.0.0-v4.1.4-evidence-operations-plan-2026-09-03.md).
The validated source gate records `15/15` source contracts, `3/15` observed
local passes, zero candidate receipts and zero independent external receipts:
[`source evidence`](./release-evidence/v4.0.0-v4.1.4-evidence-operations-source-gate-2026-09-04.md).

Real workload receipts, independent signatures, immutable archive read-back,
distribution approval, and production authorization remain `HOLD` or
`BLOCKED` as applicable.

## 2026-09-02 v3.8.0-v3.9.4 competitive product source train

The 15 approved versions are now source-complete and evidence-needed.
`v3.8.0-v3.8.4` covers official competitive-source
provenance, provider capability discovery, explainable model routing, Agent
harness conformance, and stateful/cache-aware interactions. `v3.8.5-v3.8.9`
covers isolated Agent teams, secure sandboxing, multimodal evaluator gating,
Model Hub operations v3, and Local Server diagnostics v3. `v3.9.0-v3.9.4`
covers governed RAG lifecycle/quality, Fine-tune backend federation, Team
Studio, and a <=14-day competitive promotion gate. The product train is visible
under `/experiments` with source, local, external and production status kept
separate. See
[`docs/competitive-landscape.md`](./competitive-landscape.md) and the
[`implementation plan`](./v3.8.0-v3.9.4-competitive-product-plan-2026-09-02.md).
Real provider accounts, workload evidence, runtime/model transfers, licensed
multimodal assets, managed RAG/training, organization identity, distribution,
and production truth remain unchanged and fail closed.

Previous approved source train: `v3.6.0-v3.7.4` adds authenticated,
revision-protected candidate receipt intake, quarantine/compensation, SLA
acknowledgement, bounded waiver expiry, and deterministic decision packages.
The detailed source/external boundary is recorded in
[`v3.6.0-v3.7.4-owner-receipt-exception-lifecycle-plan-2026-08-30.md`](./v3.6.0-v3.7.4-owner-receipt-exception-lifecycle-plan-2026-08-30.md).

## 2026-08-30 v3.4.0-v3.5.4 owner workload and decision governance

The latest approved 15-version source train gives the seven owner workloads a
strict request/receipt protocol and then governs freshness, drift, dependency
impact, owner SLA, bounded waivers, and independent decision closure. Candidate
receipts are schema-, digest-, identity-, and time-bound but never grant local
release or production authority. Current source projection is `5 pass`, `8
attention`, `0 unavailable`, and `2 external-only`; external evidence is
`0/15`, distribution is `HOLD`, and production is `BLOCKED`. Plan:
[`v3.4.0-v3.5.4-owner-workload-operational-decision-plan-2026-08-30.md`](./v3.4.0-v3.5.4-owner-workload-operational-decision-plan-2026-08-30.md).
Source gate:
[`v3.4.0-v3.5.4-owner-workload-operational-decision-source-gate-2026-08-30.md`](./release-evidence/v3.4.0-v3.5.4-owner-workload-operational-decision-source-gate-2026-08-30.md).

## 2026-08-30 v3.2.0-v3.3.4 remediation execution and operational acceptance

The latest approved 15-version source train converts the seven owner gaps into
deterministic execution plans with idempotency, bounded leases, fencing,
rollback, and evidence packaging. v3.3 then adds SLO policy, incident/change
rehearsal, accountable sign-off, release decision, and independent operational
acceptance. Current execution state is 0 satisfied, 3 ready, and 4 blocked;
independent evidence is `0/15`, distribution is `HOLD`, and production is
`BLOCKED`. Plan:
[`v3.2.0-v3.3.4-remediation-execution-operational-acceptance-plan-2026-08-30.md`](./v3.2.0-v3.3.4-remediation-execution-operational-acceptance-plan-2026-08-30.md).
Source gate:
[`v3.2.0-v3.3.4-remediation-execution-operational-acceptance-source-gate-2026-08-30.md`](./release-evidence/v3.2.0-v3.3.4-remediation-execution-operational-acceptance-source-gate-2026-08-30.md).

# 2026-08-30 v3.0.0-v3.1.4 remediation control and service readiness

The newly approved 15-version scope converts seven unresolved owner signals
into an accountable remediation control plane and keeps customer-facing service
readiness fail-closed. `v3.0.0-v3.0.9` adds owners, priorities, dependencies,
acceptance checks, next actions, evidence fingerprints, a deterministic package,
and independent remediation acceptance. `v3.1.0-v3.1.4` covers readiness
disclosure, support diagnostics, upgrade/change continuity, operational
transition, and independent closure. The initial source read is `5 pass`,
`8 attention`, `0 unavailable`, and `2 external-only`; external evidence is
`0/15`, distribution is `HOLD`, and production is `BLOCKED`. Plan:
[`v3.0.0-v3.1.4-remediation-service-readiness-plan-2026-08-30.md`](./v3.0.0-v3.1.4-remediation-service-readiness-plan-2026-08-30.md).
Source gate: [`v3.0.0-v3.1.4-remediation-service-readiness-source-gate-2026-08-30.md`](./release-evidence/v3.0.0-v3.1.4-remediation-service-readiness-source-gate-2026-08-30.md).

## 2026-08-30 v2.8.0-v2.9.4 operational remediation and sustainability

The latest 15 source slices convert real module-owned gaps into a prioritized,
fail-closed remediation queue. `v2.8.0-v2.8.9` covers Provider traffic,
Retrieval freshness/ACL, model supply-chain reconciliation, workspace audit,
runtime recovery/capacity, Agent recovery, Workflow failover, Benchmark
cost-quality, Fine-tune quality/export, and independent review.
`v2.9.0-v2.9.4` covers telemetry/resource transparency, incident diagnostics,
Admin compatibility sunset, desktop upgrade/data lifecycle, and independent
closure. The initial source read is `6 pass`, `7 attention`, `0 unavailable`,
and `2 external-only`; external evidence remains `0/15`, distribution stays
`HOLD`, and production stays `BLOCKED`. Plan:
[`v2.8.0-v2.9.4-operational-sustainability-plan-2026-08-30.md`](./v2.8.0-v2.9.4-operational-sustainability-plan-2026-08-30.md).
Source gate: [`v2.8.0-v2.9.4-operational-sustainability-source-gate-2026-08-30.md`](./release-evidence/v2.8.0-v2.9.4-operational-sustainability-source-gate-2026-08-30.md).

## 2026-08-29 v2.6.0-v2.7.4 governed autonomy and interoperability

The latest 15 source slices project existing feature-owned controls into two
new fail-closed chains. `v2.6.0-v2.6.9` covers model selection, provider
routing, grounded context, extension permissions, protected actions, Workflow
replay, Benchmark quality, adapter rollback, audit provenance, and independent
review. `v2.7.0-v2.7.4` covers OpenAI-compatible clients, MCP extensions,
artifact/model portability, workspace/identity portability, and independent
closure. Local source signals may be `pass`, `attention`, or `unavailable`;
external evidence stays `HOLD` and production stays `BLOCKED`. Plan:
[`v2.6.0-v2.7.4-governed-interoperability-plan-2026-08-29.md`](./v2.6.0-v2.7.4-governed-interoperability-plan-2026-08-29.md).
Source gate: [`v2.6.0-v2.7.4-governed-interoperability-source-gate-2026-08-29.md`](./release-evidence/v2.6.0-v2.7.4-governed-interoperability-source-gate-2026-08-29.md).

## 2026-08-29 v2.4.0-v2.5.4 operational lifecycle

The latest 15 source slices add real, read-only module signals to the external
assurance model. `v2.4.0-v2.4.9` covers runtime, provider reliability, SLO,
token/cost, benchmark, retrieval, Agent safety, Workflow recovery, Fine-tune
ROI, and independent AI operations review. `v2.5.0-v2.5.4` covers deployment
portability, data sovereignty, customer-controlled keys, continuity/exit, and
independent lifecycle closure. Local signals can be `pass`, `attention`, or
`unavailable`; external evidence remains `HOLD`, and production remains
`BLOCKED`. Plan: [`v2.4.0-v2.5.4-operational-lifecycle-plan-2026-08-29.md`](./v2.4.0-v2.5.4-operational-lifecycle-plan-2026-08-29.md). Source-gate evidence: [`v2.4.0-v2.5.4-operational-lifecycle-source-gate-2026-08-29.md`](./release-evidence/v2.4.0-v2.5.4-operational-lifecycle-source-gate-2026-08-29.md).

## 2026-08-28 v2.2.0-v2.3.4 assurance continuation

The next 15 source slices are implemented as two read-only, fail-closed chains.
`v2.2.0-v2.2.9` covers compliance scope, privacy, model risk, third parties,
regulatory mapping, customer transparency, accessibility/responsible UX,
resource efficiency, remediation, and an independent compliance review.
`v2.3.0-v2.3.4` covers evidence portability, trust-center publication,
continuous assurance automation, independent audit remediation, and an
immutable closure archive. The shared verifier enforces strict schemas,
SHA-256 digests, detached RSA signatures, pinned keys, freshness, exact
predecessor lineage, semantic coverage, and independent final review. Source is
`PASS`; absent external records remain `HOLD`, and production remains
`BLOCKED`. Plan: [`v2.2.0-v2.3.4-assurance-continuation-plan-2026-08-28.md`](./v2.2.0-v2.3.4-assurance-continuation-plan-2026-08-28.md).
Evidence: [`release-evidence/v2.2.0-v2.3.4-assurance-source-gate-2026-08-28.md`](./release-evidence/v2.2.0-v2.3.4-assurance-source-gate-2026-08-28.md).

## 2026-08-22 v2.1.0–v2.1.9 post-GA operations train

The current ten-version continuation is the read-only post-GA operations evidence
train, not an automatic production-promotion plan. Its source contracts are
implemented at `/api/experiments/post-ga-operations-train`: a pinned external
continuity → SLO → change/incident → data → identity → supply chain → quality →
capacity/cost → disaster-recovery → independent-review chain. The exact task
breakdown, schema, configuration, and external boundaries are in
[`v2.1.0-v2.1.9-post-ga-operations-plan-2026-08-22.md`](./v2.1.0-v2.1.9-post-ga-operations-plan-2026-08-22.md).
All ten are source-complete, while external evidence remains `HOLD` and local
production remains `BLOCKED`.

## 2026-08-13 v1.6.6 benchmark decision-intelligence batch

The next 15 repository-owned slices convert the completed MATH-500 run into a release-decision contract. All 500 samples receive one mutually exclusive error class; the real run contains 160 correct answers and 340 extracted-but-mathematically-incorrect answers, with no extraction, runtime, or evaluator gaps. Confidence-aware cohort policy identifies Intermediate Algebra, Precalculus, and Level 5 as critical. The read model adds p95 latency/token outlier accounting, a bounded 24-item review queue, conservative 95%/80% power planning, manual baseline/candidate selection, paired delta confidence, exact McNemar significance, and explicit -2pp non-inferiority plus +20% p95-latency limits. Local contract acceptance can pass while candidate promotion remains `EVIDENCE NEEDED`: duplicate snapshots from the same run id are deduplicated, and only a second distinct complete 500-item run may enter the paired gate. Independent-host, official multimodal, leaderboard, organization, distribution, and production gates remain `HOLD`. Evidence: [`docs/release-evidence/v1.6.6-benchmark-decision-intelligence-2026-08-13.md`](./release-evidence/v1.6.6-benchmark-decision-intelligence-2026-08-13.md).

## 2026-08-10 v1.6.5 benchmark reproducibility batch

The completed MATH-500 run now has immutable dataset/evaluator/run fingerprints, seven subject and five difficulty scorecards, Wilson 95% confidence, latency/token/checkpoint accounting, and a zero-count runtime/evaluator/manual-review failure taxonomy. A fresh isolated Math-Verify worker replayed all 500 stored predictions in under four seconds with 500/500 decisions matching and no unavailable samples. Fifteen local checks pass. The multimodal readiness plan names verified targets, required assets, judge/submission modes, licensed media, and fail-closed blockers for MMMU, MathVista, MMBench, and Video-MME v2. Same-host replay is not independent-host reproduction; official multimodal execution and production remain `HOLD`. Evidence: [`docs/release-evidence/v1.6.5-benchmark-reproducibility-2026-08-10.md`](./release-evidence/v1.6.5-benchmark-reproducibility-2026-08-10.md).

## 2026-08-10 v1.6.4 official evaluator and full-run batch

The qualified MATH-500 asset now has a real scoring and execution chain. Math-Verify `0.9.0` is isolated and pinned to revision `ba3d3aaff23b3f4cac7a14672b4f6e293d97c98b`; per-sample durable checkpoints, unavailable-sample re-evaluation, a timeout-safe detached runner, and domain-validated progress recovery make the 500-item path resumable. Real run `math500-full-20260810112454-2b58c961` on `local-qwen3-0.6b` completed 500/500 with 500 scored, 160 correct, zero runtime failures, 497 checkpoint resumes, and 32.00% local accuracy. The combined read model passes 15/15 local slices. MMMU, MathVista, MMBench, and Video-MME v2 protocol adapters are revision-pinned and fixture-tested; full licensed assets, judge-backed extraction, compatible vision/video runtimes, external submission, and independent reproduction remain `HOLD`. Evidence: [`docs/release-evidence/v1.6.4-official-evaluators-2026-08-10.md`](./release-evidence/v1.6.4-official-evaluators-2026-08-10.md).

## 2026-08-10 v1.6.3 official benchmark qualification batch

One real official benchmark asset passes a 15-slice provenance and reproducibility gate. `HuggingFaceH4/MATH-500` is pinned to full commit `6e4ed1a2a79af7d8630a6b768ec859cb5af4d3be`; its 446,564-byte test JSONL payload is persisted with SHA-256 `35dc41080a3680858b27fa7e0533d2d547825316fc5dafe5d316f4ccc5a06132`, and all 500 rows, unique identifiers, seven subjects, five levels, prompt digest, sample manifest, and durable read-back pass. Benchmark Studio exposes the verified snapshot as `math-500-qualified`. This historical batch held official scoring until the mathematical-equivalence evaluator was integrated; the local evaluator/full-run gate is closed by v1.6.4. Evidence: [`docs/release-evidence/v1.6.3-benchmark-qualification-2026-08-10.md`](./release-evidence/v1.6.3-benchmark-qualification-2026-08-10.md).

## 2026-08-10 v1.5.1 local completion

The active source milestone is `v1.5.1`. The repository now retains a real release-candidate receipt for an attached adapter: exact checkpoint and base revision, immutable local package read-back, three paired Benchmark batches with 36 samples, deterministic Quality CI, a reproducible artifact quality claim, durable token/usage reconciliation, retry-safe settlement, local audit/signing, old-primary fencing, standby promotion, and measured local RPO/RTO. All repository-owned v1.4.0 through v1.5.1 local acceptance contracts are closed. Distribution remains `HOLD` and production remains `BLOCKED`; independent-worker repetition, real OIDC/SCIM and deployed PostgreSQL, organization-controlled remote registry, managed billing/cross-region failover, cloud KMS/Object Lock, and organization sign-off are still external gates. Evidence: [`docs/release-evidence/v1.5.1-local-completion-2026-08-10.md`](./release-evidence/v1.5.1-local-completion-2026-08-10.md).

## 2026-08-10 runtime-truth closure

The repository-owned runtime gaps are now closed without promoting absent infrastructure: DeepSeek probes the account catalog and routes `deepseek-v4-pro` with `deepseek-v4-flash` fallback; public `/v1/chat/completions` delegates to the real provider/runtime port; Fine-tune evaluation, adapter chat, and distillation execute actual adapter/teacher inference; Workflow model nodes use the same provider port; a real LangGraph interrupt/checkpoint/resume shadow receipt proves protected-tool idempotency; strict enterprise Retrieval now exposes pgvector, embedding, cross-encoder, citation, and ACL boundaries; and shared batched OTLP/Langfuse telemetry wraps the main inference paths. The verified local/API evidence is recorded in [`docs/release-evidence/v1.3.1-runtime-truth-closure-2026-08-10.md`](./release-evidence/v1.3.1-runtime-truth-closure-2026-08-10.md). The active source has since advanced to `1.5.1`; distribution remains `HOLD`, and production remains `BLOCKED` until real OIDC/SCIM, deployed PostgreSQL RLS/RAG, external telemetry acceptance, cloud KMS/Object Lock, and independent organization evidence exist. The reconciled remaining train is maintained in [`docs/remaining-roadmap-2026-08-10.md`](./remaining-roadmap-2026-08-10.md).

## 2026-08-07 v1.6.2 benchmark standards and native multimodal batch

Benchmark Studio now separates lightweight built-in compatibility checks from internationally recognized benchmark protocols. A feature-owned registry tracks 11 official sources, evaluator rules, modalities, pinned upstream revisions, six-hour automatic refresh, manual refresh, proxy-aware Hugging Face checks, GitHub Atom fallback, and stale-revision retention. Custom prompt runs can carry native image or video assets; MiniMax M3 is verified for text/image/video against its official OpenAI-compatible contract, while local text runtimes and unverified remote model ids fail closed with an official documentation link. Unsupported targets produce zero-latency skipped samples without local prewarm, mixed target batches continue, and all-skip batches complete with an explicit warning instead of appearing crashed. Local evidence passes 37 tests, the affected TypeScript partitions, 35/35 cross-surface routes, 11/11 upstream revision checks, and a 2x DPR visual smoke. Official full-dataset adapters, paid native M3 output-quality evidence, and all external production gates remain `HOLD`. Evidence: [`docs/release-evidence/v1.6.2-benchmark-standards-2026-08-07.md`](./release-evidence/v1.6.2-benchmark-standards-2026-08-07.md).

## 2026-08-06 v1.6.1 application contract closure batch

The next 15 local slices remove the remaining product dependence on historical Admin and Agent API namespaces. Benchmark baseline, progress/control, prompt sets, reports, pinned release evidence, and exports now have canonical `/api/benchmarks/*` routes backed by feature applications; Benchmark Studio and runner-generated evidence URIs use those routes. Compare recipe persistence now uses `/api/compare/recipes`, while the historical `/api/agent/recipes` route is a thin re-export. Seven legacy routes remain callable for compatibility but contain no validation, persistence, or response-assembly logic. The durable `experiments.v161-application-contracts.v1` gate passes 15/15; the full test suite passes 29/29, all 11 changed TypeScript partitions pass, source hygiene covers 763 files, and route smoke passes 149/149. Production remains `HOLD` for external identity, remote worker failover, cloud signing/archive, and organization acceptance. Evidence: [`docs/release-evidence/v1.6.1-application-contracts-2026-08-06.md`](./release-evidence/v1.6.1-application-contracts-2026-08-06.md).

## 2026-08-05 v1.6 foreground feature ownership batch

The next 15 local slices close a long-running ownership gap without weakening the production gate. Fine-tune now owns its route shell, composition panel, and setup/run/evidence composers physically under `features/finetune`; Fine-tune, Compare, and the Benchmark Studio use the canonical `/api/benchmarks` run route; Compare progress uses `/api/compare/progress`, while the historical Agent path is a three-line compatibility re-export. The foreground Compare route no longer creates `AgentWorkbenchMode` state. A durable `experiments.v16-feature-ownership.v1` contract guards all 15 boundaries and is surfaced in `/experiments`. Local acceptance passes 15/15, the full test suite passes 28/28, all 11 changed TypeScript partitions pass, and route smoke passes 141/141. A legacy Agent session snapshot was also recovered through an explicit `0.2.1` to `0.3.0` migration instead of being discarded as corrupt. Cloud KMS/archive, external IdP/SCIM, separate worker failover, and organization sign-off remain `HOLD`. Evidence: [`docs/release-evidence/v1.6-feature-ownership-2026-08-05.md`](./release-evidence/v1.6-feature-ownership-2026-08-05.md).

## 2026-08-02 v1.5 trusted artifact and durable accounting batch

The v1.5 continuation now has one executable 15-slice local acceptance contract. Fourteen v1.5.0 checks cover canonical package digests, traversal-safe payloads, publisher trust rotation and revocation, dependency policy, Studio compatibility, license/SBOM/security policy, isolated atomic install, immutable registry query, signed staging read-back, and a quality claim that fails closed while real paired artifacts are missing. The v1.5.1 slice exercises a real PostgreSQL usage outbox with idempotent enqueue, exclusive claims, retry retention, fencing, delivery acknowledgement, and preserved token accounting. Local acceptance passes 15/15; production remains `HOLD` for provider-owned staging receipts, real paired adapter quality evidence, managed PostgreSQL and billing delivery, cloud KMS/archive, regional failover, and organization sign-off. Evidence: [`docs/release-evidence/v1.5-local-acceptance-2026-08-02.md`](./release-evidence/v1.5-local-acceptance-2026-08-02.md).

## 2026-08-01 v1.4 fifteen-slice acceptance batch

The next 15 implementation slices are now executable as one local promotion contract rather than separate roadmap promises. Five Governance checks cover pinned OIDC issuers, overlap-safe JWKS rotation, signed identity delivery, replay denial, and SCIM deprovision plus immutable audit. Five Workflow checks cover exclusive leases, expired-lease recovery, stale-worker fencing, heartbeat extension, and complete recovery receipts; the production worker now carries monotonic fence tokens and exposes a heartbeat action. Five Evaluation checks cover frozen artifact manifests, three-seed paired samples, a 95% confidence lower bound, judge calibration, and a reproducible decision digest. The isolated evidence run passes 15/15, the refreshed Postgres 16 RLS rehearsal passes 7/7, Workflow Studio passes 16/16, and the post-v1 gate reports `v1.3.1`, `v1.4.0`, and `v1.4.1` locally ready but externally blocked. Real IdP/SCIM, separate worker nodes, remote lease storage, frozen release-candidate quality data, and organization sign-off remain `HOLD`. Evidence: [`docs/release-evidence/v1.4-fifteen-slice-acceptance-2026-08-01.md`](./release-evidence/v1.4-fifteen-slice-acceptance-2026-08-01.md).

## 2026-08-01 local gate reliability closure

The local promotion path now fails safely under the repository's cloud-backed filesystem constraints. Changed-file typecheck discovery has a bounded Git timeout and selects every partition when discovery cannot finish, source hygiene covers the feature-owned code tree and reports unreadable source files with a bounded read timeout, and the real Runtime Fabric runner records every acceptance attempt while retrying only backend failures explicitly marked retryable. The refreshed local run passes all 11 TypeScript partitions, source hygiene for 705 files, 19/19 tests, 22/22 cross-surface CI route checks, architecture and durable-state validation, zero production dependency vulnerabilities, and real MLX/Ollama/llama.cpp acceptance with 3/3 backends and 42/42 normalized operation checks. Production Runtime Fabric remains `HOLD` for LocalAI, Linux/NVIDIA vLLM and SGLang, and separate-node failover receipts. Evidence: [`docs/release-evidence/v1.3.1-local-gate-reliability-2026-08-01.md`](./release-evidence/v1.3.1-local-gate-reliability-2026-08-01.md).

## 2026-07-26 trust and mutable-state closure

The remaining repository-closable adversarial findings are now handled as release gates rather than prose promises. Production dependencies re-audit at zero known vulnerabilities; high-risk Fine-tune, Agent, Model Hub, deployment, extension, governance, runtime and evaluation JSON state uses shared locked atomic adapters with backup recovery, corruption quarantine and schema validation; CI rejects unclassified read-modify-write JSON state; all tracked UI shells meet the 1,200-line ownership target; and the three oversized Agent API routes remain seven-line wrappers. LoRA workflow evidence remains `PASS` while task-quality promotion remains an explicit `HOLD` until frozen-baseline, blind-eval and multi-seed evidence exists. External Apple, clean-machine, non-loopback, distributed-worker, real IdP/SCIM, deployed-Postgres and cloud gates remain blocked rather than being represented by local fixtures. Evidence: [`docs/release-evidence/v1.3.1-hard-issue-closure-2026-07-26.md`](./release-evidence/v1.3.1-hard-issue-closure-2026-07-26.md).

## 2026-07-23 v1.4.0 workspace governance foundation

The v1.4 implementation slice now has a signed workspace request context, SQL-bound organization/workspace/membership authorization, immutable SQLite and Postgres audit records, explicit SCIM group-to-workspace role mapping, OIDC subject/group resolution, and revision-checked multi-user writes. Local identity mapping and stale-write conflict rehearsals pass 10/10, while the real Postgres 16 RLS rehearsal remains 7/7. Agent, Admin, Fine-tune, and the three oversized Agent API routes all meet their architecture targets with zero remaining debt. Real IdP/SCIM lifecycle, deployed-Postgres concurrent acceptance, and external immutable archive evidence remain `HOLD`. Evidence: [`docs/release-evidence/v1.4.0-workspace-governance-foundation-2026-07-23.md`](./release-evidence/v1.4.0-workspace-governance-foundation-2026-07-23.md).

## 2026-07-23 v1.3.1 trust and durability hardening

The adversarial audit now has an executable P0 response: one release-truth manifest, zero audited dependency vulnerabilities, conventional contract tests, durable Workflow stores with lock/backup/quarantine recovery, strict deployment-key invocation, standard OpenAI-compatible sync/SSE responses, portable LoRA evidence with an explicit quality `HOLD`, expanded route smoke, and no-growth architecture budgets for the remaining oversized shells and routes. External Apple, clean-machine, distributed-worker, multi-user and cross-platform evidence remains blocked. Evidence: [`docs/release-evidence/v1.3.1-trust-durability-hardening-2026-07-23.md`](./release-evidence/v1.3.1-trust-durability-hardening-2026-07-23.md).

## 2026-07-23 v1.3.1 visual Workflow Studio

`/workflows` now provides route-owned typed graph authoring instead of a read-only node grid: draggable persisted layout, node/transition mutation, guard and approval policies, runtime-profile and immutable-artifact pins, strict reachability and side-effect validation, optimistic draft revisions, immutable publish, breakpoints, safe-worker execution, replay/state diff, version diff, and generated OpenAI-compatible deployment examples. A repeatable local acceptance runner verifies graph publication, stale-write rejection, approval boundaries, duplicate side-effect suppression, replay isolation, deployment-version authorization, and the API contract. Local acceptance passes 16/16 with a stable report digest; production remains blocked on authenticated non-loopback invocation, distributed worker restart/failover, and multi-user conflict evidence. Evidence: [`docs/release-evidence/v1.3.1-workflow-studio-acceptance-2026-07-23.md`](./release-evidence/v1.3.1-workflow-studio-acceptance-2026-07-23.md).

## 2026-07-18 v1.2.0 real Local Server acceptance

The live Ollama `0.31.1` runtime and installed `qwen3:0.6b` now pass 15/15 local acceptance slices covering process health, discovery, registration, prewarm, residency, OpenAI-compatible non-stream and SSE chat, bounded concurrency, request accounting, caller-key attribution, LAN policy, log retention, drain/rollback policy, idle-eviction dry-run, and unload/reload recovery. The official `reasoning_effort: none` field reduced completion tokens from 143 to 24 and average recorded latency from 546 ms to 179 ms. Local promotion is PASS; production remains HOLD for separate-device authenticated LAN and a sustained daemon window. Evidence: [`docs/release-evidence/v1.2.0-local-server-acceptance-2026-07-18.md`](./release-evidence/v1.2.0-local-server-acceptance-2026-07-18.md).

## 2026-07-16 ten-version local productization gate

The `v1.1.0` through `v1.5.1` roadmap is now scored from one runtime contract instead of ten stale planned cards. All ten milestones satisfy their current local foundation, hardening, product-acceptance, and lifecycle checks; `v1.3.1` is complete, six milestones are local-ready with external evidence still required, and `v1.1.0`, `v1.4.0`, and `v1.5.1` remain explicitly externally blocked. This batch also adds a worker-ready MLX-LM training plan, a fail-closed LLaMA-Factory preview plan, and non-mutating staging plans for GitHub Releases, ModelScope, Hugging Face, and private OCI registries. Local readiness is not a shipped production release. Evidence: [`docs/release-evidence/post-v1-promotion-gate-2026-07-16.md`](./release-evidence/post-v1-promotion-gate-2026-07-16.md).

## 2026-07-16 third post-v1 operational lifecycle batch

The next 15 local acceptance slices are now executable as explicit lifecycle state machines: desktop service recovery and permission repair; authenticated model source manifests, bounded transfer scheduling, and ownership-safe removal; drain-aware server switching, redacted log retention, and remote heartbeat fencing; reversible extension grants and quarantine review; version-pinned workflow deployment access; four-eyes governance review; reproducible evaluation baseline promotion; artifact install rollback; and retry-safe usage settlement. `/experiments` reports 15 ready, 0 partial, and 0 blocked at 92% average local completion. Real launchd, hub network transfers, live traffic, multi-machine failover, public registry, external billing, and cloud/identity gates remain planned or fail-closed. Evidence: [`docs/release-evidence/post-v1-operational-lifecycle-15-slice-2026-07-16.md`](./release-evidence/post-v1-operational-lifecycle-15-slice-2026-07-16.md).

## 2026-07-14 second post-v1 product acceptance batch

The next 15 local acceptance slices are now executable and cross-linked: desktop data lifecycle, external-storage migration, model compatibility and Benchmark handoff, caller-key attribution, LAN/CORS/rate policy, backend-neutral runtime actions, remote-node capability routing, reversible extension updates and secret scope, workflow state diff plus Retrieval deployment, shared-asset ACL/audit, budgeted sweep calibration, and evidence-backed artifact quality/billing linkage. `/experiments` reports 15 ready, 0 partial, and 0 blocked at 90% average local acceptance completion. Complete post-v1 releases and all external production gates remain planned or fail-closed. Evidence: [`docs/release-evidence/post-v1-product-acceptance-15-slice-2026-07-14.md`](./release-evidence/post-v1-product-acceptance-15-slice-2026-07-14.md).

## 2026-07-14 post-v1 executable hardening batch

The next 15 local acceptance slices now have repeatable runtime evidence: desktop update/rollback, model dedup planning and isolated hardlink rehearsal, Hub transfer reconciliation, Ollama lifecycle and fleet conformance, idle-unload decisions, signed extension install/rollback, leased workflow execution and side-effect-safe replay, RBAC simulation, multi-metric evaluation gates, artifact registry round-trip, and request-ledger usage reconciliation. `/experiments` reports 15 ready, 0 partial, and 0 blocked at 91% average slice completion. This does not mark the full post-v1 releases as shipped or satisfy Apple/cloud/organization production gates. Evidence: [`docs/release-evidence/post-v1-hardening-15-slice-2026-07-14.md`](./release-evidence/post-v1-hardening-15-slice-2026-07-14.md).

## 2026-07-14 post-v1 15-slice closure batch

The current continuation turns the planned desktop, hub, runtime, extension, workflow, governance, evaluation, and package foundations into 15 independently evidenced slices. It adds bounded Hub retry state, a non-destructive content-address index, Local Server safety and request accounting, live Ollama OpenAI-compatible conformance, dependency-first extension install plans, permission sandbox policy, immutable workflow versions and deploy ingress, OIDC/JWKS verification, SCIM lifecycle routes, transaction-local Postgres RLS context, paired confidence gates, and signed artifact provenance. The aggregate projection is 12 ready, 0 partial, and 3 externally blocked at 84% average completion. Evidence: [`docs/release-evidence/post-v1-15-slice-2026-07-14.md`](./release-evidence/post-v1-15-slice-2026-07-14.md).

## 2026-07-12 competitive landscape checkpoint (superseded by 2026-08-31)

The roadmap now incorporates a first-party documentation review of LM Studio, Ollama, Open WebUI, Jan, AnythingLLM, LLaMA-Factory, and LocalAI. The existing v0.5-v1.0 evidence train is preserved unchanged, while ten post-v1 milestones are appended as planned work. The product direction is to keep First LLM Studio evidence-driven and lifecycle-oriented while borrowing stronger desktop onboarding, runtime breadth, extension, workflow, team, and production patterns. See [`docs/competitive-landscape.md`](./competitive-landscape.md).

## 2026-07-12 post-v1 ten-slice foundation batch

One testable foundation slice now exists for every planned version from `v1.1.0` through `v1.5.1`: desktop diagnostics, model acquisition jobs, server instances, runtime conformance, extension trust, workflow graphs, workspace identity, training capabilities, artifact packages, and HA/FinOps readiness. `/experiments` shows these separately as foundation evidence, currently 3 foundation-ready, 6 partial, and 1 blocked at 14% average completion. Planned release statuses are unchanged. Evidence: [`docs/release-evidence/post-v1-foundation-2026-07-12.md`](./release-evidence/post-v1-foundation-2026-07-12.md).

## 2026-07-12 executable foundation continuation

The next mainline slice makes six foundations executable: local desktop package signature/install rehearsal, bounded resumable HTTP Range model transfer, the live Ollama API bridge, extension signature verification plus quarantine, a persisted workflow execution reducer, and SQLite-enforced workspace isolation. A real local rehearsal passes transfer, signature/tamper, workflow, and ACL checks while leaving Apple Developer ID and live Ollama evidence unresolved. The separate foundation projection rises from 14% to 22% average without changing planned release statuses. Evidence: [`docs/release-evidence/post-v1-executable-foundations-2026-07-12.md`](./release-evidence/post-v1-executable-foundations-2026-07-12.md).

## 2026-07-10 GA hardening batch

The latest implementation batch added Provider snapshot and GA bundle SHA-256 integrity, bundle history/export/retention, route-smoke trends, compatibility deletion operator sign-off, candidate-worktree secret scanning, production dependency audit evidence, Provider target-card feature ownership, and a combined Agent runtime/connection shell port. The non-cloud and production gates remain fail-closed where remote Provider, sunset, and real cloud evidence are absent.

## 2026-07-10 GA auditability and boundary batch

The follow-up batch adds checksummed security and route-smoke history, live-versus-persisted GA state drift, source-level evidence drilldowns, smoke and compatibility sign-off exports, a feature-owned Provider Ops Admin shell, thin Provider/GA/compatibility API wrappers, and one Agent runtime/connection action composition port. Local evidence remains separate from remote Provider freshness and cloud production sign-off.

## 2026-07-10 Admin and Agent application-boundary batch

This 15-item continuation moves Admin benchmark evidence/history and provider comparison rendering into their owning features; moves Agent target/profile, sidebar/tool registry, and runtime-rail prop assembly behind feature composition ports; and turns workspace-file, check-history, protected-tool decision, and runtime-status routes into thin wrappers over `features/agent` application services. Route ownership now matches the physical code boundary. Remote Provider freshness, the 2026-09-30 compatibility sunset, and real cloud production evidence remain intentionally unresolved external gates.

## 2026-07-11 Shell, analysis, and transport-boundary batch

This 15-item continuation retires the unused Agent-side Compare compatibility exports, physically moves Get Code into `features/agent`, extracts conversation/session projections plus header/status/prompt composition, groups session/transcript/composer/secondary/get-code props behind feature adapters, moves Admin telemetry/runtime and Benchmark analysis helpers into their owning modules, and removes `NextResponse` from the runtime application layer. External Provider freshness, sunset timing, and cloud production evidence remain fail-closed.

## 2026-07-11 Workspace and runtime-card batch

This 10-item continuation moves Agent sidebar/main/layout and Chat/Compare mode rendering into feature-owned composition, adds target/profile/header/status/prompt input adapters, moves Admin runtime target derivation plus hardware metric and log panels out of the dashboard, and separates remote runtime status construction from local gateway health orchestration. External Provider, sunset, and cloud evidence remain unchanged.

## 2026-07-11 Session, runtime-state, and benchmark-detail batch

This continuation moves Agent session command creation, session export, and turn-lifecycle input assembly behind feature-owned adapters; moves Admin runtime trace and model-state/action rendering plus Benchmark history identity/run-note detail into owning feature panels; and separates local recovering/ready/unavailable status construction from gateway probing. External Provider freshness, the 2026-09-30 compatibility sunset, and real cloud workload-identity evidence remain fail-closed.

## 2026-07-11 v1.0 local GA closure batch

This closure moves Agent base chat/session state, Benchmark result cards, Admin recent operations breakdowns, and local runtime probe/ensure policy into feature ownership; adds a five-route pre-sunset compatibility deletion rehearsal; refreshes nine product/evidence screenshots at 1920x1200 with 2x DPR and per-flow viewport/full-page policy; and records a successful real DeepSeek release probe. The only remaining gates are time-bound compatibility deletion and explicitly deferred real-cloud production evidence.

Last updated: 2026-08-01

This release train and post-v1 roadmap form the active product contract after `v0.4.2`. They are mirrored in code by:

- `features/experiments/release-train.ts`
- `app/api/experiments/release-train/route.ts`
- `features/experiments/ReleaseTrainPanel.tsx`

## Version Train

| Version | Track | Status | Target | Core outcome |
| --- | --- | --- | --- | --- |
| `v0.5.0` | Ops | Complete | 2026-07 | Provider Health Desk v2, retry/timeout visibility, release evidence grouping, Adapter Export closure. |
| `v0.5.1` | Release | Complete | 2026-07 | Public docs route, demo capture automation, contributor flow, Distillation v1. |
| `v0.6.0` | Models | Complete | 2026-08 | Unified Model Hub for install, verify, runtime state, hardware fit, and local server controls. |
| `v0.6.1` | Models | Complete | 2026-08 | Durable Runtime Profile Registry, profile apply contract, Developer API panel, token and latency accounting. |
| `v0.7.0` | RAG | Complete | 2026-08 | Enterprise RAG Starter with vector adapter, hybrid recall, reranker, citations, ACL, and eval sets. |
| `v0.7.1` | RAG | Complete | 2026-09 | RAG-first playground with replay, citation inspection, permission preview, and benchmark handoff. |
| `v0.8.0` | Fine-tune | Evidence complete | 2026-09 | Professional LoRA loop: durable recipe, eval, best checkpoint, chart markers, export, and adapter attach. |
| `v0.8.1` | Fine-tune | Evidence complete | 2026-09 | Adapter lifecycle registry, merge/quantized export plans, attach rollback, and lineage evidence. |
| `v0.9.0` | Deployment | Cloud evidence needed | 2026-10 | Production control plane for registry, audit, quota, telemetry, KMS signing, and failover rehearsal. |
| `v1.0.0` | Release | Complete | 2026-10 | GA release with coherent Agent, Model Hub, RAG, Fine-tune, Benchmark, Compare, Ops, and evidence contracts. |

## Post-v1 Version Train

These versions are not all shipped. Their implementation, local readiness, and external production evidence are scored separately by `features/experiments/post-v1-promotion-gate.ts` and surfaced in `/experiments`.

| Version | Track | Target | Borrowed strength | Core outcome |
| --- | --- | --- | --- | --- |
| `v1.1.0` | Desktop | 2026-11 | LM Studio / Jan onboarding | Signed desktop package, first-run diagnosis, upgrades, permissions, background services, rollback and uninstall evidence. |
| `v1.1.1` | Models + DX | 2026-11 | Desktop model hubs and maintainable OSS workflows | Resumable downloads, checksums, external-disk migration, deduplication, compatibility checks, install-to-benchmark handoff, issue-ready runtime/tool/benchmark evidence, CI route smoke, bilingual contributor onboarding, and reproducible demo capture. |
| `v1.2.0` | Runtime | 2026-12 | LM Studio / Jan local server | Server-instance registry, hot-switch, idle eviction, request logs, auth, trusted hosts, accounting, and LAN safety. |
| `v1.2.1` | Runtime | 2026-12 | Ollama / LocalAI runtime breadth | Backend-neutral adapters for MLX, llama.cpp, Ollama, LocalAI, vLLM, SGLang, cross-platform hardware, and remote nodes. |
| `v1.3.0` | Ecosystem | 2027-01 | Open WebUI / Jan extensibility | Permissioned MCP and signed extension registry with secret scope, audit, update, rollback, and quarantine. |
| `v1.3.1` | Workflow | 2027-01 | AnythingLLM flows | Typed visual Agent/RAG/eval graphs with versioning, breakpoint replay, protected-tool resume, and deploy-as-API. |
| `v1.4.0` | Governance | 2027-02 | Open WebUI team controls | Organizations, workspaces, RBAC, OIDC/SSO, SCIM, shared assets, policy simulation, and immutable audit. |
| `v1.4.1` | Evaluation | 2027-02 | LLaMA-Factory training depth | Training backend compatibility, sweeps, judge calibration, confidence intervals, and reproducible CI regression gates. |
| `v1.5.0` | Ecosystem | 2027-03 | Community hubs and registries | Signed model/adapter/dataset/RAG/eval/profile/workflow packages with provenance and evidence-backed quality claims. |
| `v1.5.1` | Platform | 2027-03 | Production AI control planes | Multi-node HA, fencing, regional failover, durable usage/billing, OTel/Langfuse, real KMS/HSM, immutable archive, and organization sign-off. |

## Post-v1.6 Source Train: One Complete Plus Fifteen Remaining

The next fifteen source-development versions after `v1.6.7` are intentionally separate from the
existing production promotion gates. `VERSION` and `release-state.json` remain
at `1.5.1` until a release is actually promoted; the typed release train marks
`v1.7.0` as the active development slice after the local v1.6.7-v1.6.9
source gates completed; this does not change the `1.5.1` release truth.

| Version | Track | Core outcome |
| --- | --- | --- |
| `v1.6.7` | Workflow | Complete locally: real executor registry for retrieval, read-only tools, guards, evaluators, Provider context, and protected side-effect boundaries. |
| `v1.6.8` | Fine-tune | Complete locally: backend-truthful scheduler/warmup/packing controls, capability rejection, checkpoint-specific inference, and metric plugins. |
| `v1.6.9` | Fine-tune | Complete locally: frozen base/adapter quality evidence and local adapter-bundle export pass, while quality promotion and remote Hub/4B gates remain HOLD. |
| `v1.7.0` | Benchmark | Active: candidate admission rejects duplicate model/adapter bindings; second complete candidate run, official multimodal assets/native execution, and MiniMax M3 quality evidence remain required. |
| `v1.7.1` | Platform | Deployed enterprise Retrieval, OTel/Langfuse, and managed public API identity/quota/audit controls. |
| `v1.7.2` | Release | Architecture sunset, channel reconciliation, desktop distribution, production HA/security, and organization promotion receipts. |
| `v1.7.3` | Runtime | OpenAI-compatible SDK parity, streaming cancellation, retry safety, backpressure, and request attribution. |
| `v1.7.4` | Models | Signed model supply chain across download, conversion, storage, migration, verification, and runtime promotion. |
| `v1.7.5` | RAG | Governed ingestion, corpus revisions, deletion proof, leakage tests, quality gates, and freshness SLOs. |
| `v1.8.0` | Workflow | Move Agent turn, retrieval, tool, verification, and recovery lifecycles onto the proven graph runtime. |
| `v1.8.1` | Governance | Multi-user experiment revisions, review, approval, conflict, retention, restore, and lineage. |
| `v1.8.2` | Evaluation | Enforceable Quality CI across quality, safety, latency, cost, waivers, and rollback. |
| `v1.8.3` | Platform | Correlated OTel/Langfuse evidence, FinOps allocation, SLOs, alerts, privacy, and retention. |
| `v1.9.0` | Desktop | Signed/notarized Desktop GA with clean-machine install, upgrade, rollback, and uninstall evidence. |
| `v1.9.1` | Ecosystem | Federated artifact registries with organization trust, revocation, dependency policy, and immutable read-back. |
| `v1.9.2` | Desktop | Project-first local/remote provenance, persistent cancel/resume runtime lifecycle, and reproducible Apple Silicon performance evidence. |
| `v1.9.3` | Agent | Streaming tool cards, risk-tier approvals, branching/replay, cancellation/idempotency, and user-visible execution/cost truth. |
| `v1.10.0` | Workflow | Log-to-node locator, checkpoint/replay, safe deployment revisions, rollback, and SSRF-aware connector policy. |
| `v1.10.1` | Quality | Fine-tune backend/recipe lineage with governed corpus revisions, deletion proof, retrieval quality, and promotion review. |
| `v1.10.2` | Desktop | Runtime provenance, restart-safe cancellation/recovery, and reproducible Apple Silicon performance evidence. |
| `v1.10.3` | Governance | Workspace/operator provenance, signed request context, expiry, and cross-workspace denial. |
| `v1.10.4` | Agent | Protected action cards, approval, cancellation, idempotent recovery, and safe replay. |
| `v1.10.5` | Workflow | Node locator, redacted state, breakpoint/checkpoint, immutable replay, and controlled resume. |
| `v1.11.0` | Ecosystem | Artifact federation trust, immutable coordinates, remote read-back, revocation, and quarantine. |
| `v1.11.1` | Models | Verified Hub transfer, conversion/placement provenance, migration, repair, deduplication, and retirement. |
| `v1.11.2` | RAG | Versioned corpus operations, queue recovery, ACL/deletion propagation, citation/leakage/freshness evaluation. |
| `v1.11.3` | Quality | Reproducible Fine-tune recipes, capability preflight, checkpoint/model-card lineage, and cost/quality comparison. |
| `v1.11.4` | Evaluation | Quality/safety policy, paired regression, judge calibration, expiring waivers, and rollback. |
| `v1.12.0` | Release | Enterprise control-plane reconciliation for deployment, identity, usage, audit, HA, security, and approval. |
| `v2.0.0` | Release | Enterprise Production GA after independent identity, HA, billing, security, distribution, and organization evidence. |
| `v2.0.1` | Release | Read-only verification of independently signed production evidence, with pinned trust anchors and no repository-owned GA authorization. |
| `v2.0.2` | Release | Read-only projection of an independently signed release approval or rejection, bound to verified evidence and rollback. |
| `v2.0.3` | Release | Read-only verification of an independent production-transition witness bound to a release decision. |
| `v2.0.4` | Release | Read-only verification of an independent rollback witness with plan and RPO/RTO evidence. |
| `v2.0.5` | Release | Read-only closure archive binding the decision, transition, and rollback chain; terminal 2.0.x source slice. |

## Current Slice

The latest tagged release remains `v1.1.0-rc.2`. The active source milestone is now `v1.5.1`; the Desktop package still requires real Developer ID notarization and a separately trusted clean-machine organization receipt before GA promotion.

The earlier `v1.1.1` Community/DX batch absorbed the remaining GitHub issues: latest runtime recovery visibility, line-level `read_file` evidence, compact benchmark issue exports, production route-smoke artifacts, Chinese contributor onboarding, a repository setup checklist, local/remote lane guidance, and a reproducible MP4 workflow. The real multi-file transfer and physical external-disk receipt pass; only refreshed ModelScope identity evidence remains required for authenticated promotion.

Evidence: [`docs/release-evidence/v1.1.1-community-dx-2026-07-16.md`](./release-evidence/v1.1.1-community-dx-2026-07-16.md).

The real Model Hub continuation now resolves ModelScope manifests to immutable commits, verifies provider SHA-256 for every selected file, emits a final transfer receipt, and performs operator-approved physical-volume migration with per-file re-hashing and a volume-bound ownership manifest. The public 9-file workload and `HP ZHAN SSD` migration pass; the combined gate remains `7/8 PASS` because the previous ModelScope token returned `401` from the official identity endpoint. Evidence: [`docs/release-evidence/v1.1.1-model-hub-promotion-2026-07-16.md`](./release-evidence/v1.1.1-model-hub-promotion-2026-07-16.md).

The `v1.2.1` local Runtime Fabric is complete. Six adapters share one normalized operation contract, and real MLX, Ollama, and llama.cpp processes pass health, discovery, chat, SSE, and usage normalization on Apple Silicon. Production promotion remains HOLD for real LocalAI, Linux/NVIDIA vLLM and SGLang, and heterogeneous remote-node failover receipts. Evidence: [`docs/release-evidence/v1.2.1-runtime-fabric-acceptance-2026-07-18.md`](./release-evidence/v1.2.1-runtime-fabric-acceptance-2026-07-18.md).

The `v1.3.0` local MCP and secure extension ecosystem is complete. A pinned official filesystem server passes real MCP stdio initialization, tool discovery, and read execution under macOS Seatbelt; signed install/update/rollback, permission/secret boundaries, quarantine, malicious bundle rejection, and dependency blocking pass 11/11 checks. Production promotion remains HOLD for an independently managed publisher trust root, Linux and Windows isolation receipts, and a remote Streamable HTTP OAuth lifecycle. Evidence: [`docs/release-evidence/v1.3.0-mcp-extension-acceptance-2026-07-19.md`](./release-evidence/v1.3.0-mcp-extension-acceptance-2026-07-19.md).

The `v1.3.1` Workflow Studio implementation is now active. Its local promotion state is derived from a fresh durable acceptance receipt rather than a hardcoded complete flag. The shared governance layer now has local collaborative conflict evidence; production remains fail-closed until authenticated non-loopback invocation and distributed worker recovery are exercised in the deployed environment.

The `v1.4` local acceptance continuation is also complete: 15/15 identity, worker-recovery, and quality-CI slices pass from one aggregate receipt. This does not advance the source version or public release channel. It establishes the local contract required before real IdP/SCIM, separate-node worker, immutable audit, frozen task baseline, blind multi-seed, and calibrated human-label evidence can promote `v1.4.0` or `v1.4.1`.

The next production-bridge slice now implements configurable OIDC discovery/JWKS verification, an outbound paginated SCIM provider adapter, PostgreSQL durable leases, and process-isolated worker recovery. A real artifact binder reads 122 existing Benchmark runs plus the completed Qwen 4B LoRA release manifest. Local PostgreSQL failover passes, while real Quality CI correctly remains `HOLD` because the public archive excludes adapter weights and the existing adapter comparison runs contain zero paired scored samples. Evidence: [`docs/release-evidence/v1.4-production-bridge-local-evidence-2026-08-01.md`](./release-evidence/v1.4-production-bridge-local-evidence-2026-08-01.md).

## 2026-07-16 v1.1.0-rc.2 Desktop Distribution Gate

The app now uses a compiled arm64 Mach-O launcher. The Apple pipeline signs nested code and the app before notarizing/stapling both the app archive and final DMG, retains Apple logs, and separates preflight from completed evidence. A portable external-Mac runner and RSA-signed organization receipt importer require package/request binding, a different host fingerprint, complete lifecycle checks, and an out-of-band pinned public-key digest. Local contract and tamper-denial rehearsals pass, while the missing Developer ID identity, notary profile, and independent organization receipt keep GA on HOLD. Evidence: [`docs/releases/v1.1.0-rc.2_2026-07-16.md`](./releases/v1.1.0-rc.2_2026-07-16.md).

## 2026-07-16 v1.1.0-rc.1 Desktop Onboarding

The Desktop milestone now has a self-contained Apple Silicon app bundle with bundled Node, ZIP/DMG outputs, terminal-free startup, first-run and lifecycle orchestration, a real local Ollama chat proof, and a read-only DMG clean-profile boot rehearsal. `/experiments` reports 8 pass, 1 Apple-distribution watch, and 0 blocked local steps through `desktop.onboarding-release.v1`. The package is intentionally RC-only until Developer ID notarization and external clean-machine acceptance exist. Evidence: [`docs/releases/v1.1.0-rc.1_2026-07-16.md`](./releases/v1.1.0-rc.1_2026-07-16.md).

## 2026-07-12 v1.0.1 non-cloud hardening batch

This 15-slice batch extracts Agent target/locale/session/export effects, Admin filter/query/report/progress/runtime-history glue, and Benchmark coverage/heatmap composition into owning features. It adds compatibility rehearsal exports, a dedicated local-GA bundle source, and a screenshot integrity report that verifies nine flow ids, PNG dimensions, file digests, and manifest synchronization. The runtime release-train contract now reflects the actual active v1.0 phase instead of the stale v0.5 marker.

Completed in this development slice:

- Added a typed release train contract and `/api/experiments/release-train`.
- Added a release train panel to `/experiments`.
- Promoted Model Hub runtime operations to `models.runtime-operations.v2`.
- Added runtime operation capabilities and Developer API guide fields.
- Added endpoint/key status, chat/models URLs, curl snippet, token accounting fields, and latency fields to the Model Hub runtime panel.
- Added Provider Health retry/timeout policy read-models with provider kind, suggested policy template, first-token timeout, total timeout, stream idle timeout, retry budget, and fallback profile.
- Added Provider Health policy cards to Admin and extended route smoke to guard the policy contract.
- Added `benchmark.release-evidence-summary.v1` so pinned benchmark evidence now groups stored runs, missing runs, target coverage, failed/skipped samples, success rate, and release-note draft lines.
- Surfaced the benchmark release-note summary in both `/benchmarks` and Admin, and added route smoke coverage for `/api/admin/benchmark/evidence`.
- Added Model Hub runtime target cards from the backend runtime-operations read-model, covering endpoint, key status, profile counts, recent requests, token totals, latency, and idle-unload policy.
- Added `provider.ops-evidence-summary.v1` so Provider Health Desk can be consumed as a release-gate evidence source with provider status counts, action/watch counts, failure classes, cost/token totals, retry template summaries, and release-note draft lines.
- Added `experiments.promotion-gate.v1`, combining Benchmark release evidence, Provider Ops evidence, and Fine-tune LoRA evidence into a visible `/experiments` promotion gate with honest PASS/WATCH/HOLD state.
- Extended route smoke to guard both the release train API and runtime operations v2 contract.
- Added Adapter Export package completeness checks to the promotion gate, including manifest, model card, publish checklist, optional dataset card, file size, and Git LFS pointer detection.
- Added docs/screenshots freshness checks to the promotion gate for v0.4.2 release notes, roadmap, fine-tune screenshots, LoRA chart, benchmark evidence, and Model Hub screenshots.
- Added Model Hub local server actions to runtime target cards so local model cards expose hot-switch, unload, restart, and logs through existing runtime APIs.
- Ran a complete Adapter Export wizard rehearsal for `qwen3.5`, producing a ModelScope-targeted adapter package with `publishChecklistStatus: PASS`.
- Added `experiments.release-evidence-matrix.v1`, a release evidence and roadmap tracker that scores every milestone from current contracts, artifacts, blockers, and next actions.
- Added `/release` as the public release evidence route for launch notes, demo capture status, and distillation evidence.
- Added `experiments.public-release-evidence.v1` so public docs, release docs, demo capture screenshots, and distillation artifacts are scored from one contract.
- Added `docs/demo-capture-manifest.json` and `npm run screenshots:release` for repeatable high-resolution release screenshot capture.
- Added `retrieval.query-replay.v1` so `/retrieval` queries now produce durable replay entries, citation diagnostic labels, and release-matrix evidence for the RAG Playground slice.
- Refreshed v0.5.0/v0.5.1 evidence on 2026-07-07 with a matched 638/638 benchmark pin, a real DeepSeek provider request in the 24h Provider Ops window, a new Distillation operation, and refreshed public release screenshots.
- Added Fine-tune best-checkpoint backfill for historical ready adapters, including `/api/finetune` action `backfill-best-checkpoints`, Assets panel coverage UI, Evaluate checkpoint preference, and release evidence for v0.8.0.
- Verified v0.8.0 Fine-tune Pro as `complete` in the release evidence matrix: 8 recipes, 6 completed jobs, 7 ready adapters, 6 best-checkpoint adapters, 1 completed export, and no blockers.
- Added Adapter Lifecycle registry for v0.8.1 with variant diff evidence, merge/q8 export planning, rollback proof lifecycle actions, Fine-tune Assets UI totals, and release matrix scoring from real lifecycle totals.
- Verified v0.8.1 Adapter Lifecycle as `complete` in the release evidence matrix: 16 variants, 9 variant diffs, 21 export plans, 1 rollback proof, and 2 lifecycle actions.
- Added Adapter Lifecycle polish for v0.8.1: registry filters by status/diff/export format plus a variant detail drawer for lineage, best-checkpoint, export, and rollback evidence.
- Added `deployment.control-plane.v1` with a durable usage outbox, external audit archive evidence directory, local Ed25519 KMS-style receipt signing, and failover rehearsal records.
- Ran a live production-control rehearsal through `/api/deployment`, producing 1 delivered usage record, 1 archived audit event, 1 verified KMS receipt, and 1 completed failover rehearsal.
- Added the cloud production adapter boundary for v0.9.0: AWS KMS `sign/verify`, S3 Object Lock archive writes, `requireCloud=true` fail-closed POST behavior, and separate `localReadiness` versus `productionReadiness`.
- Re-scored v0.9.0 from production cloud evidence only. Local rehearsal evidence no longer counts as cloud production sign-off.
- Added non-cloud v1.0 GA closeout evidence: Admin compatibility sunset read-model, route-smoke JSON artifact, v1.0 release-matrix GA blockers, and a dedicated Admin compatibility sunset panel.
- Migrated remaining Fine-tune report/bundle UI links from `/api/admin/finetune` to canonical `/api/finetune`, and split compatibility usage evidence into runtime, route-smoke, and historical-unclassified buckets.
- Added historical Admin compatibility archive/clear flow: `POST /api/admin/compatibility-usage` writes an archive, clears only legacy-unclassified hits, preserves route-smoke proof, and surfaces archive counts in `/admin` plus the v1.0 matrix.
- Verified the archive/clear flow on 2026-07-09: 116 historical hits archived, live legacy hits cleared to 0, route smoke remained 34/34 passing, and the v1.0 matrix now carries archive metrics instead of a historical-hit blocker.
- Added Provider Ops release probes: an Admin-owned minimal remote models plus chat check is labeled as `release-probe`, stored separately from user chat traffic, and can satisfy the fresh remote-evidence gate only after an actual successful probe.
- Added durable Provider Ops evidence snapshots with pin/delete/retention/export controls. Pinned snapshots remain valid only while the underlying success event is inside the 24-hour promotion window.
- Added a per-route Admin compatibility deletion manifest covering wrapper/canonical files, smoke coverage, runtime and historical hits, sunset timing, and delete readiness.
- Added route-smoke history archives and consecutive-pass metrics instead of retaining only the latest JSON report.
- Added `experiments.ga-release-evidence-bundle.v1`, a writable GA manifest that separates non-cloud readiness from production cloud readiness and is visible in `/experiments`.
- Moved Agent connection state/action assembly into `features/agent/connection-composition.ts`, leaving the workbench with one feature-owned connection input.

Next implementation slice:

- Run the implemented OIDC/JWKS and outbound SCIM adapter against the organization tenant, then archive login, rotation, deprovision, RLS, and immutable audit receipts under one organization-signed manifest.
- Publish immutable adapter weights for the completed Qwen 4B LoRA run, then execute at least 30 paired baseline/adapter samples over three blind seeds with approved human judge labels.
- Move the implemented PostgreSQL lease rehearsal from two local processes to independently managed worker hosts, then add network-partition, database-failover, clock-skew, and protected-side-effect duplicate-denial receipts.
- Keep Desktop Developer ID/notarization, real cloud KMS/Object Lock, LocalAI/Linux/NVIDIA Runtime Fabric, independent clean-machine, and organization sign-off gates fail-closed until their external receipts exist.
- Refresh public screenshots, docs, compatibility sunset evidence, and the GA bundle only from a final entity worktree close to release time.

## 中文说明

这份版本列车是 `v0.4.2` 之后的主线契约，并已同步到代码：

- `features/experiments/release-train.ts`
- `app/api/experiments/release-train/route.ts`
- `features/experiments/ReleaseTrainPanel.tsx`

当前正式标签仍是 `v1.1.0-rc.2`，源码里程碑已按 release truth 推进到 `v1.5.1`。v1.4.0-v1.5.1 的仓库内本地 contracts、真实 adapter 配对评测、artifact binding、usage settlement 与本地 failover evidence 已闭环；认证非回环调用、分布式 worker、真实 IdP/SCIM、部署后 Postgres、组织远端 registry、跨区 failover、云 KMS/Object Lock 与组织签收继续保持生产阻塞。原生 launcher 的 Developer ID notarization 和独立可信 clean-machine签收同样保持 fail-closed。
## 2026-08-30 v3.6.0-v3.7.4 owner receipt and exception lifecycle

This approved 15-version train is source-complete. v3.6 adds authenticated
candidate receipt intake for Provider, Retrieval, Models, Workspace, Runtime,
Benchmark, and Telemetry plus a revision-protected quarantine ledger,
compensation reconciliation, and independent receipt closure. v3.7 adds SLA
breach detection, durable acknowledgement, protected-scope waiver expiry,
deterministic decision packages, and independent exception closure. Raw receipt
payloads are not persisted; detached signature verification, immutable external
archive, organization incident reconciliation, distribution, and production
remain external `HOLD` / `BLOCKED` gates. See
[`docs/v3.6.0-v3.7.4-owner-receipt-exception-lifecycle-plan-2026-08-30.md`](./v3.6.0-v3.7.4-owner-receipt-exception-lifecycle-plan-2026-08-30.md).
