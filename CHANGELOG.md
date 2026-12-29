# 重要更新 / Changelog

<a id="downloads"></a>
## 选哪个版本 / Which version should I use?

| 目标 / Goal | 入口 / Get it | 包含内容 / What you get |
|---|---|---|
| 试最新功能 / Try the current features | [运行源码 / Quick start](./README.md#quick-start) | 开发预览 `9.29.0-dev.4`，请同时记录提交号。Current source, including the changes below. Record the Git revision for a retest. |
| 固定正式版本 / Pin the public release | [v0.4.0](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v0.4.0) · 2026-06-12 | 源码归档，未附安装包。Source archives only. |
| 查看早期 Mac 预览 / Inspect the older Mac preview | [v1.1.0-rc.2](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v1.1.0-rc.2) · 2026-07-16 | Apple Silicon 预发布包，未经 Apple 公证。Does not contain the current retest workflow. |

[全部公开发布 / All releases](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases) · [分发状态 / Distribution status](./release-state.json) · [发布规则 / Version policy](./docs/release-process.md)

## 源码更新，尚未发布 / Unreleased

### [9.29.0-dev.4](./docs/stock-recovery.md) · 中断后只补测需要的题 / Rerun selected tasks

- [随库实测与中英文回放 / Replay a real run](./examples/stock-replay/README.md) · 查看中断、补测和独立完整运行，无需再推理。Inspect the original records without a model.
- 先看缺答、格式错误与剩余题号。补测前可调整预算，两侧重跑同一组题，原始文件保留。
- 逐题复查货号、数量及关键题。可保存不含答案的清单，下次换模时手动载入。旧版初测格式仍是默认选项。
- Review paired retries against the original, keep failed attempts visible, and reuse a checklist without answers. Load timing is opt-in for initial runs.

### [9.19.0-dev.5](./docs/continuation-1350.md) · 复查关键题与反向复测 / Check critical cases and repeat a pair

- [双答卷](./docs/dual-decision.md)允许指定关键题，并查看移除某道题后结论是否改变。缺答或样本不足单列。
- [工具核对](./docs/tool-expectation.md)检查调用计划和参数，不执行工具。[库存复测](./docs/stock-repeat.md)对照两份本机报告，区分持续错误、恢复、反转和缺证。
- Inspect critical cases and tool arguments locally. Compare two inventory runs by slot, with missing evidence kept separate.

### [9.9.0-dev.5](./docs/next-local-inventory.md) · 复用判分条件与本机样例 / Reuse rules and run a local pair

- **格式变更**　[单答卷摘要](./docs/batch-history.md)默认下载 v2。期望未核对、额外答卷和规则变更分开统计，历史文件可读，也能显式下载 v1。旧工具请选择 v1。
- [库存对照](./docs/inventory.md)在两个本机配置上串行执行同组固定题。支持预览、反向运行、查看单题状态和填入双答卷。
- Single-output summary downloads now default to v2. Select v1 for older readers. The optional stock check runs six fixed tasks on two loopback services.

### [8.29.0-dev.5](./docs/reply-workflow.md) · 找出等分时丢掉的题 / Find regressions behind a tie

- 导入一份期望和两份答卷，查看新增失败、恢复和缺证。两份可按同一规则试算，支持回到原行。
- 单条非流式 Chat Completion 可离线检查终止原因、正文和工具参数。只核对内容，绝不执行工具。
- Compare two JSONL outputs on shared tasks. Inspect a saved response locally, including blank content, incomplete responses and tool arguments.

### [8.19.0-dev.5](./docs/continuation-1200.md) · 只复核出过错的字段 / Revisit individual fields

- **离线批查**　导入两份 JSONL，按编号配对。重复编号、缺答、截断单独列出，可回到原行检查。
- **下次复查**　按题、请求方式和字段保存票据错项，下次导入两份报告看哪些仍错、恢复或缺证。换模结论另可导出仅含计数和方向的摘要。
- **等待预算**　首次加载慢时可选 120 秒上限。终端加 `--progress` 查看进度及剩余预算，第一份中断会取消第二份。
- Review JSONL outputs offline, save a field checklist and compare count-only decision summaries. Track slow requests with optional CLI progress.

### [8.9.0-dev.5](./docs/structured-observations.md) · 两次选择按同一标准复核 / Revisit a model decision

- **命令行兼容性**　加法与票据 CLI 默认输出 v2。旧读取器请在单次运行时加 `--format v1`。原有 v1 文件可直接导入。v2 记录服务协议及上下文信息。
- [同一标准下复查两次选型](./docs/decision-return.md)，核对结论改变与评分标准、入选题目或运行条件的关系。Replay both runs against both policies. Older CLI readers need `--format v1` for single runs.

### [7.39.0-dev.5](./docs/receipt-comparison.md) · 看清字段错误 / Inspect individual fields

- 对照两次票据抽取，查看哪些字段反复出错。可用自己的 JSON 在本页逐项核对，切换规则不会覆盖原始判断。
- Review a [local JSON example](./docs/personal-json-check.md), compare strict and relaxed rules and inspect nested differences without contacting a model. Select `--format v2` to try paired reports.

### [7.29.0-dev.5](./docs/continuation-1050.md) · 跨报告复查与多字段抽取 / Repeated runs and structured extraction

- 两次复测可按题、轮次和请求方式对照。区分持续失败、新增失败、恢复与未答完，按实际配对数量解释约束效果，生成可带到下次的复查清单。
- Compare response times and rerun budgets. Check JSON structure and business values separately on four synthetic receipts. Field order is diagnostic by default.

### [7.19.0-dev.5](./docs/continuation-1000.md) · 解释换模结果与响应失败 / Review decisions and response failures

- 找到会改变选型的任务，先试判私题规则，再用可承受的等待时间和正确率选择并发档。可保存复查进度与延迟目标。固定算术题支持普通提示和 JSON Schema 同题对照。
- **命令行兼容性变化**　`measure-local-load.ts` 默认输出 v3。旧工具可指定 `--format v2`，或从响应诊断导出 v2 副本。旧 v1、v2 文件仍可直接打开。[迁移与测试](./docs/cycle-response-diagnostics.md)
- Review pivotal tasks, challenge personal scoring rules, save review progress and reuse latency goals. Compare plain prompts and JSON Schema on the same four sums. **Breaking CLI change** — the default local load report now uses v3. Use `--format v2` with older tools. Readers still accept v1 and v2.

### [6.34.0-dev.5](./docs/continuation-900.md) · 复跑与逐题对照 / Retry and compare

- 本机短测中断后可先看重跑成本，或改用单路四题诊断。两份报告能逐题核对错因和等待，分享时可只导出匿名计数。增加本机服务探测和独立复访核对。
- Preview retry costs or run four tasks at concurrency one. Compare errors and waits by task, share counts separately, check local service readiness and review follow-ups.

### [6.25.0-dev.5](./docs/next-load-recovery.md) · 停测恢复 / Interrupted runs

- 预热超时不再被之前的答错遮住。中断后可预览整档重跑。不同批量不计入时限改善，LoRA 两次复查可识别仅一次丢失合规以及固定检查题漂移。
- Find the failed warm-up or interrupted level and preview a fresh run. Deadline changes exclude unequal group sizes. LoRA review flags one-off compliance losses and changed control outputs.

### [6.24.0-dev.5](./docs/continuation-850.md) · 同题复跑 / Repeated tasks

- 查看同题的正误、等待时间与输入缓存变化，定位 vLLM 请求失败。核对 LoRA 两次复测是否改善了相同的题。旧报告缺失的上下文仍标为未知。
- Inspect changes in correctness, timing and cache observations, review vLLM failures and verify which LoRA improvements repeat across runs. Missing context stays unknown.

### [6.14.0-dev.5](./docs/continuation-800.md) · 换模复核与并发实测 / Repeat decisions and local load

- 修正首用计时，复查未复用和缺失反馈，按人、设备和题目核对差异。支持双人盲评及多语 LoRA 留出复测。
- **兼容性变更**　`scripts/measure-local-load.ts` 默认输出 v2，区分完成、答对、按时答对。旧脚本请加 `--format v1`。[迁移说明](./docs/cycle-capacity.md)
- Review first-use and repeat feedback, compare device and per-task changes, run two-person reviews and inspect multilingual LoRA results. The load CLI now writes v2 by default. Use `--format v1` with existing readers.

### [5.24.0-dev.6](./docs/maturity-524.md) · 首次启动与可信复测 / Startup and repeat comparisons

- 启动时容忍短暂未就绪，失败后留存脱敏诊断。私题发送前复核模型文件，模型推理直连本机。
- 逐份确认真实换模机会，排除重复设备观测，按语言方向与判据分开校准。修复小学习率导致的训练配方校验失败。
- Recover from transient startup failures, verify private model files and isolate local dispatch. Review each switch opportunity, deduplicate device observations and keep judge calibration separate by language direction. Small learning rates now survive recipe verification.


### 5.24.0-dev.5 · 私题比较前的检查 / Private task checks

- 聊天追问须先补足前提。两侧共用题面与材料，按段号核对引用。
- 聊天题默认锁定本机。恢复旧计划要重新确认，通用代理和无法核实的服务不能接收受限批次。
- 可选用兼容的本地渲染服务核对输入长度。先试评少量开发题，再按冻结判据复测，单列无法判定的回答。

[Review the source preview](./docs/continuation-700.md) for shared premises, citation checks, local-only dispatch, context budgets and private grading trials. Existing chat plans require a new local confirmation.

### 5.14.0-dev.5 · 从常用提问开始选模型 / Compare models on your own questions

- 从本地聊天导出中挑选问题。先遮盖正文，单独检查追问和重复项，再将所选题目交给已有题单编辑器。历史答复不参与判分。
- 复测结果不稳时，可直接回到翻转题核对原答和生成参数。设备自测把预热等待与正式任务分开，也能核对并发对照是否成立。
- 修复混合收据对照中止后仍显示答对比例的问题。已取消和未派发的题现在单独列出。
- **不兼容变更**　网页试跑需要先选本机 Ollama 模型，再确认小规模测试。自建客户端请按[协议迁移](./docs/trial-profile.md)升级。命令行和旧收据继续可用。

Select questions locally from exported chats, revisit inconsistent answers and separate startup delays from measured work. **Breaking change for web clients.** Choose a local model before preparing a run with device protocol 2. The CLI and prior receipts remain compatible. [Source preview and evaluation limits](./docs/continuation-650.md).

### 4.19.0-dev.5 · 这次复测能和上次比吗？ / Can you compare these runs?

- 设备测试中止后，可先查看已完成、未发出和未收尾的请求，再决定是否重试。复访核对会合并同一次换模的重复尝试。
- 在换模页检查空答、仅思考、截断和工具请求。逐题回查答复缺失的位置，原评分不变。
- 在模型页比较前后两份目录。归档记录可复核实际型号、版本、量化及证据缺口。
- **CLI migration** · Local device checks now write v2 receipts by default. Use `--receipt-version 1` for older readers. Existing receipts still open. [Migration](./docs/receipt-migration.md)
- Check unfinished requests before retrying. Inspect reply delivery and model changes separately from scores. [Scope and checks / 范围与复核](./docs/continuation-150.md)

### 3.39.0-dev.5 · 换模型后，哪些问题又出现了？ / Regressions across model changes

- 沿着同一项目的复测记录，查看最近 2 至 8 次评测中反复出错、刚恢复或经常超时的题，估算下一轮最少调用次数。Compare repeat failures, recoveries and wait times across linked runs.
- 运行前核对上下文余量。用已有答复检查 JSON 和工具请求，区分解析失败、参数错误与没有调用。Check prompt budgets and replay saved responses locally without executing tools.
- **性能复查**　区分缓存命中、明确未命中和未报告。按同一输入长度对照两组的首字、总等待和按时答对数。Compare cache hits and misses at equal input lengths.
- **导出格式变更 / Breaking change**　设备观测默认导出 v2。现在只有测试窗口跑完且达到目标并发，`complete` 才为真。只看窗口完成情况请读 `windowsComplete`，旧程序可选 v1。The default v2 report separates requested concurrency from the observed peak. [迁移与复核 / Migration and checks](./docs/continuation-300.md)

### 2.19.0-dev.5 · 从第一道题到下次换模 / From the first task to a retest

- **第一次用**。从首页打开示例题包，用五种语言试判会议通知或订单字段。检查导入问题和预计调用次数，再决定是否启动推理。
- **第二次用**。在首页筛出可沿用或待恢复的方案，固定常用项目。核对旧错、比较运行条件，再用已有原答试算一项判定条件的影响。
- **复访统计口径变化**。只有真实换模且明确回答是否复用的参与者计入分母。仅有运行凭据的记录单列。旧文件可重新导入，旧百分比需要重新汇总，无需重跑模型。汇总文件不能代替原始反馈。

Try a starter task, pin a comparison and test a different decision threshold without another inference call. **Migration** · Reimport original feedback files to recalculate voluntary reuse. Unanswered linked runs no longer enter the denominator. Historical rates are not directly comparable. No new desktop binary is included.

[开发版明细与迁移 / Development notes](./docs/next-200.md)


### 2026-12-27 · 上次答错的题，这次修好了吗？ / Did the fix stick?

- **检查旧报告。** 上次和本次的候选结果可逐题核对。重复行、派发不明和失效判定不再算通过。判分规则或生成条件发生变化时，多轮结果标记为待核。依赖旧报告做过决定的用户，请先用新版打开原记录，检查缺口后再决定是否补跑。
- **匿名比较。** 人评提交后隐藏可能暴露模型归属的结论，处理完待评题目后主动揭盲。提交过程中暂停保存判定版本。已经见过的题与独立材料分开统计。
- **调整时限和选题。** 已保存逐题耗时的报告可离线试算时限。公开题按语言、学科和独立来源预览，抽样条件改变后需要重新确认。

**Who should recheck?** If a decision depended on duplicate rows, uncertain dispatch or mixed grading settings, reopen the saved report first. Inspect the individual rounds before paying for another run. Blind comparisons now keep verdicts hidden until you reveal them. Try a different deadline on saved timings or preview a multilingual draw without running a model.

[复测实录 / Worked example](./docs/model-switch-walkthrough.md) · [四题样例 / Try four tasks](./examples/model-switch/README.md) · [开发记录 / Engineering notes](./docs/continuation-50-r31-r80-2026-12-27.md)

### 2026-12-26 · 换模复测 / Model retesting

- 从模型管理或并排对比回到上次评测。先复测旧错，再用新材料确认。跨环境恢复时，先核对配置差异与私题范围。
- 可用中英等多语种题包做同题对照。公开题、历史错例和新留出题分列，避免把同一份材料的多种变体当作多份独立证据。
- 将上下文窗口、按时答对数和 LoRA 卸载复原放回具体样本中核对。历史索引写入遇到锁冲突时，仍可读取原始记录。

Resume a comparison, retest saved failures and check fresh examples separately. Compare context settings, correct answers within a deadline and LoRA results before and after unloading.

[模型与 API 实测 / Runtime checks](./docs/benchmark-lane-comparison.md) · [实机图解 / 10 screenshots](./docs/local-evaluation-2026-12-26.md) · [续测与恢复 / Resume and restore](./docs/continuation-w06-2026-12-20.md) · [W07–W14 开发与验证 / Development notes](./docs/continuation-w07-w14-2026-12-26.md)

### 2026-12-13 · 逐题核对 / Per-task diagnostics

**曾因超时或 LoRA 调用失败而放弃一个模型？** 先打开原报告，检查哪些题实际答错、哪些根本没拿到回答，再决定是否重跑。

- **修复 MLX 预热后第一题偶发失败。** 加载、生成和释放模型现在使用同一工作线程。遇到过 `There is no Stream` 的用户，请重启更新后的本机网关，再用原设置重测。历史失败记录会保留。
- **评测报告、导出和自动检查统一计数。** 严格通过数以全部计划规则题为分母。成功、失败、未派发与复用分列，失败等待计入请求耗时。老记录缺少派发或计时信息时会显示未知。新版仍能读取旧摘要。使用旧版导入新摘要时，严格校验可能拒绝新增字段，请先更新接收端。
- **逐题比较 MATH-500。** 用题号对齐两次答卷，筛选改对、退步和缺答，查看两次原答。已判分数量决定正确率和统计功效的分母。题面或评分条件无法核实时，保留回看并暂停自动判断。
- **核对 LoRA 的实际收益。** 在相同基座上分开检查 JSON 格式和字段值。原答被截断、配置不一致或只有格式要求时，明确提示哪些结论仍缺证据。

[实测和截图](./docs/decision-report-2026-12-13.md) · [怎样在自己的设备复测](./docs/device-feedback.md)

## 桌面预览

### [v1.1.0-rc.2](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v1.1.0-rc.2) · 2026-07-16

Apple Silicon 用户可以用原生启动器启动内置 Node，无需打开终端。Apple 公证和独立设备安装验证仍待完成，详见[分发状态](./release-state.json)。

## 正式发布精选

| 版本和发布日期 | 对日常使用的影响 |
| --- | --- |
| [v0.4.0](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v0.4.0) · 2026-06-12 | 常用的微调、模型管理与评测迁到前台，管理员可集中查看运行情况和配置。此标签提供源码。 |
| [v0.3.0](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v0.3.0) · 2026-04-11 | 启用 First LLM Studio 品牌，改进多模型对比工作区，方便并排复查回答。 |
| [v0.2.3](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v0.2.3) · 2026-04-04 | 修复评测进度偶发误报失败和 Qwen3.5 4B 直答问题。 |

[版本规则](./docs/release-process.md) · [历次说明](./docs/releases/README.md) · [开发档案 12 月 3 日](./docs/development-updates-2026-12-03.md) · [12 月 13 日](./docs/development-updates-2026-12-13.md) · [设备与负载复测](./docs/development-updates-2026-12-13-followup.md)
