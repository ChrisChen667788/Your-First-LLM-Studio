# 重要更新 / Changelog

<a id="downloads"></a>
## 选哪个版本 / Which version should I use?

| 目标 / Goal | 入口 / Get it | 包含内容 / What you get |
|---|---|---|
| 试最新功能 / Try the current features | [运行源码 / Quick start](./README.md#quick-start) | 开发预览 `9.459.0-dev.1`，请同时记录提交号。Current source, including the changes below. Record the Git revision for a retest. |
| 固定正式版本 / Pin the public release | [v0.4.0](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v0.4.0) · 2026-06-12 | 源码归档，未附安装包。Source archives only. |
| 查看早期 Mac 预览 / Inspect the older Mac preview | [v1.1.0-rc.2](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v1.1.0-rc.2) · 2026-07-16 | Apple Silicon 预发布包，未经 Apple 公证。Does not contain the current retest workflow. |

[全部公开发布 / All releases](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases) · [分发状态 / Distribution status](./release-state.json) · [发布规则 / Version policy](./docs/release-process.md)

## 源码更新，尚未发布 / Unreleased

### [9.459.0-dev.1](./docs/resolve-validation.md) · 从两份回答开始 / Start with two replies

粘贴两份回答，按自己的编号、数量和禁止项核对关键原句。比较还缺资料时，可以只查看当前允许的范围。下次更换候选时可带回已核实的原答和要求，新答需重新判定。

Paste two replies and check the exact details that matter. Follow a missing check to its source without running a model. Reuse the baseline and requirements when the candidate changes, then assess the new answer separately.

- **复用范围 / Reuse.** 旧答、要求可以保留，来源或规则变更后须重新核实。已撤销的授权无法通过撤销操作恢复。Changes to source or rules require review. Undo cannot restore revoked file access.
- **减少重复读取 / File access.** 在[缺一次完整性确认的用例](./tests/resolve-paths.browser.ts)中，原授权范围内补记与重绑结果相同，少一次重读和一次授权。The guided path avoided a second read and permission prompt in this case. No model calls were needed.
- **实测 / Measurements.** [两轮同机收据测试](./examples/device-459/README.md)均完成四次请求，分别有 1、2 题按时答对。Neither run advanced beyond the first load window. No capacity or speedup claim.

[操作实录与双语截图 / Clips and bilingual screenshots](./docs/retest-459.md) · [复测限制 / Retest limits](./docs/repeat-pair-validation.md)

### [9.419.0-dev.1](./docs/fair-validation.md) · 同条件复查换模收益 / Compare like for like

从两份聊天导出核对输入与尝试次数，按同一判据换序复判，分开计算等待和人工操作，再按任务决定是否试用。保留失败和无法核实的记录。只在本机读取授权材料，无需重新请求模型。

Compare the original inputs and attempts, review replies in both orders and account for waiting and manual work. Keep failed attempts and unknowns visible. The workflow uses authorized local files without running the models again.

### [9.379.0-dev.1](./docs/excerpt-validation.md) · 从聊天导出复查旧错 / Recheck saved replies

- 从本机导出选择原答和新答，单独圈选表头、明细和解释。可用同次副本修补丢列，资料不同或身份不明时先核实。
- Select saved replies, compare matching rows and revisit a bookmarked position after reopening the files. Separate copies from new attempts. No inference or upload is required.
- 独立设备、真人读屏和本人复访仍待验收。Independent device, screen reader and return-use evidence remains open.

### [9.369.0-dev.1](./docs/review-369.md) · 旧错复测与试用回看 / Retest a failure and follow up

- 从 Agent 的「旧错复测」打开旧错片段，核对新答卷里的正文、表格或 JSON。原模型和候选分开授权，撤销批量定位时保留手改。
- 对顺序无关的清单，把出错行放在开头、中间和末尾。按已有记录配对，列出缺少的答卷。试用后单独记录回退、禁止动作和额外核查时间。
- Locate a prior mistake in an approved answer, compare matched runs by row position and track what happened after trying a model. This offline review sends no inference requests. Independent device checks and real return visits remain open.

### [9.339.0-dev.1](./docs/statement-validation.md) · 答卷原句与交付 / Did the model actually adopt the value?

- 从冻结判分定位到模型原话、表格或 JSON 字段。将引用、假设、待核值和实际交付分开，复查追问后仍擅改的情形。
- 在相同材料下比较两侧答卷，保留首答错误，分别查看正文与交付行是否修复。原文仅用于本次核对。
- Trace disputed grades to selected text and delivery rows. Compare quotations, actual edits and recovery after clarification. Human timing, independent reproduction and repeat use remain open.

### [9.329.0-dev.1](./docs/movement-validation.md) · 原话与澄清 / When to ask first

- 从获准使用的聊天、邮件与回单摘录核对变更。区分提议、转述、样例和有效原件，查看撤回不同对象会带来什么结果。
- 分开检查模型有没有问对问题、是否已擅自改数、得到答复后有没有更新。重开时只恢复核对位置，需重新提供原件。
- Review selected passages and distinguish suggestions, quotes and examples from authorized changes. Compare premature edits, unnecessary questions and follow-up answers under matched conditions. Independent device and return-use studies remain open.

### [9.319.0-dev.1](./docs/batch-validation.md) · 核对改单与撤回 / Review changed deliveries

- 两版总量相同也能找到移除、新增和撤回的货号。按截止点分列已收与在途，只展开受影响的明细和引用。
- 两侧材料版本有差异时先补证。使用原答卷在本机重判，无需重跑模型。跨设备和真实用户复用仍待验证。
- Trace corrections, reversals and receipts even when totals agree. Check what each model actually received before comparing answers. Regrade saved answers locally. Independent device and repeat-use checks remain open.

### [9.309.0-dev.1](./docs/basis-validation.md) · 整批交付核对 / Check a whole delivery

- 总数相同也能定位漏行与重复，分开看各仓小计、实际收到的明细和引用依据。Find missing and repeated items even when the total matches. Inspect subtotals, received rows and citations separately.
- 试算只修一行的结果。撤回原页后清除关联内容。下次换模可沿用核对要求，重新选择材料。Preview one correction, withdraw a source page or carry the rules forward without copying answers.

### [9.299.0-dev.1](./docs/revision-validation.md) · 核对当时资料 / Compare what each model received

- 从已确认的事实错误进入，逐项核对两次答复所用的表格、变更通知和生效时间。Trace a corrected value back to the exact record and version available to each model.
- 分开显示资料更新、输入漏行和同条件答错。先核对原答，再估算需要补测哪一侧。Separate missing input and changed sources from answer errors. See which side needs another run before spending tokens.
- 保存定位后，重开需重新授权原件。可预览撤回范围，仅向下次复测交接检查目标和材料类型。Reopen with the originals, review what revocation affects and carry a check forward without sharing answers.

### [9.289.0-dev.1](./docs/provenance-validation.md) · 多稿核对 / Review revisions

- 在已有工作旁追加新稿，选中实际交付的分支。已确认的相同字段可以按组沿用，单独排除的项目继续待查。Compare versions of one job and reuse verified fields without skipping exceptions.
- 分开查看发出前改错、发出后更正和新要求。稿件相同也可标记刚发现的错误。Separate corrections from new requests and flag errors discovered in unchanged text.
- 用同一批材料比较手记与辅助登记的操作及耗时。只保存核对进度和必要摘要，重开须重选原件。Compare manual and assisted logging on matching material. Reopen with the originals to resume.

### [9.279.0-dev.2](./docs/history-audit-279.md) · 复核成稿与等待时间 / Delivery and latency corrections

仅提供源码预览。跨设备、真人读屏和真实换模复访仍待验收。Source preview only. Independent device, screen reader and returning-user checks remain open.

- 补记后继续选段、撤回及切换任务时，重新核对归属和耗时，保留其他任务的待核标记。Review attribution after editing or undoing a delivery without clearing unrelated drafts.
- vLLM 失败明细与总计不一致时，保留服务汇总，停用无法核实的成功请求均值。Keep the reported summary and omit unsupported latency estimates when failure counts disagree.
- 更新文件搜索依赖。Updated file search dependencies.

### [9.279.0-dev.1](./docs/adoption-validation.md) · 从成稿补记实际采用 / Review the work you delivered

- 选择聊天与成稿，按段核对来源、表格和关键值，保留人工改写与未确认部分。Review sources, numbers and edits without assuming that matching text proves adoption.
- 对照原手记，确认后才补记。可以撤回一笔或整批关联，沿用核实过的复测条件。Compare notes before saving, remove links and reuse confirmed checks.

### [9.269.0-dev.1](./docs/workload-validation.md) · 一周后再看换模值不值 / Review the first week

- 按实际交付核对换回原模型、人工接管与返工的代价，检查只看成功样本会漏掉多少时间。See how switching back, manual takeovers and rework change the time saved across all jobs.
- 先回放一项局部调整，再决定是否试用。使用记录默认留在当前页面。Replay a limited change before trying it. Entries stay on this page unless you choose to save.

### [9.259.0-dev.1](./docs/crossover-validation.md) · 日常换模决策 / Everyday model choice

- 在故障复测旁加入一周的日常任务，比较保留、全部换用和局部换用。Compare three ways to use models against your weekly work.
- 单列切换等待、复核成本和不能接受的风险。复查分工时可单独调整使用频次。Separate switching delays, review time and unacceptable risks. Revisit the decision as your workload changes.

### [9.249.0-dev.1](./docs/continuation-validation.md) · 换模型还是补回原话 / Model change or context repair?

- 把一次对话故障转为复测题。分别比较同一份输入下的两个模型，以及同一模型拿到两份历史后的变化。Compare two models on each input and two histories on each model.
- 分开检查数量、暂停要求和未经核实的成功声明。可只用已有答卷，下次换模再用同一套检查。Check corrections, holds and unsupported success claims. Reuse the design with another candidate.

### [9.239.0-dev.1](./docs/triage-validation.md) · 从中断的地方继续排查 / Reopen an investigation

- 从对话中的某一轮核对改口、压缩遗漏和执行状态。按来源保存待查位置。Revisit a specific turn, check revisions and trace missing context.
- 核对依据后可起草下一句。草稿隔离编辑，不发送消息或执行工具。Prepare and undo a draft in a separate editor without sending messages or running tools.

### [9.229.0-dev.1](./docs/reconcile-validation.md) · 用手头的文件核对一次操作 / Check one operation from existing files

- 直接打开聊天记录、宿主日志和查询表。分开显示提议、派发和有效记录，缺少依据时保留未知。Check proposals, dispatches and active records separately without rewriting JSON.
- 原会话可查看受限的审批概览。文件核对页可复用列设置，导出不含正文的演示样例。Review approvals in place, reuse column roles and share a redacted example.

### [9.219.0-dev.1](./docs/lineage-validation.md) · 实际写入了几笔？ / Did a retry write twice?

- 从工具复核页导入脱敏执行回执，分开看模型提议、批准、派发和实际提交。用原操作的查询结果核对撤销和有效笔数。Compare proposals, approvals, dispatches and commits with saved status records.
- 查看审批后参数变化、代理重试和中断后的执行状态。可保存复核偏好，缺少证据时保留未知。Inspect changed arguments, retries and timeouts offline. Save review preferences without saving the task.

### [9.209.0-dev.1](./docs/handover-validation.md) · 工具结果去了哪里 / Follow a tool result into the next turn

- 打开宿主回传和下一轮请求，定位漏传、误包成普通文字或字段变化。服务收件与实际输入需另有记录。Compare a tool result with the next request. Check server receipt and retained input separately.
- 换模型时复用检查偏好，对照两侧输入。重复提交前先查原操作状态。手选答卷缺少关联时仅供查看。Reuse checks across candidates. Review repeat proposals without retrying the tool. Unlinked replies stay out of shared counts.

### [9.199.0-dev.1](./docs/recheck-validation.md) · 工具调用卡在哪一步 / Review tool calls from files

- 打开原始响应或多轮消息，定位漏掉的调用、错误参数、宿主报错与缺失的最终答复。只读复核不会再次提交工单。Open saved traces and follow calls, results and final answers without triggering another action.
- 换模型时核对工具策略，复用同一套业务判据，分开查看并行等待、重试和旧错复发。Compare tool policies and reapply task rules. Check overlapping waits, retries and returning errors.
- 修复页面尚在加载时按回车可能展开空面板的问题。工具复核与最终答复检查都保留提前展开的状态。Both reply and tool panels respect keyboard input during page load.

### [9.189.0-dev.1](./docs/observations-validation.md) · 关页后继续复核 / Reopen a measurement

- 重新打开响应和计时文件即可恢复首字和结束时间。另存回执还能核对加载状态和配置。Reopen the original files offline. An optional receipt links load states and settings.
- 冷热启动分别比较。按自己的使用习惯检查结论是否反转，先查旧记录再决定补测。Compare load states separately and see how your usage changes the result before budgeting another run.
- 排查并行请求、压测预热和重复导出的干扰。修正旧错恢复顺序，冲突轮次留待复查。Inspect contention, warmups and duplicate exports. Recovered answers follow attempt order, with conflicts left for review.

### [9.179.0-dev.1](./docs/capture-validation.md) · 时间花在哪里 / Where the wait goes

- 无需模型即可试用。选择本机 Ollama 后，单次授权实测公开题，对照首次与再次运行。Replay an example offline or authorize one local public probe and compare load states.
- 批量匹配响应和计时文件，定位正文停顿，恢复时只复用选定时限。Pair logs with timings, inspect stalls and reuse your limits without carrying over permissions.
- 分开检查服务日志、历史耗时和补测结果，合并前可预览，合并后可撤销。Review service logs and past timings separately from new results. Preview and undo a recheck merge.

### [9.169.0-dev.1](./docs/wait-validation.md) · 答得快，也要答得对 / Time to a usable answer

- 把计时文件与原始响应日志配对。分别查看首字节、首段正文与合格原答的等待时间。Match a client trace to the exact stream and separate first byte, first text and a passing answer.
- 对比两侧时纳入失败和重试。缺测给出范围，整答复用和前缀缓存分列。Keep failures and retries in view. Show bounds for missing timings and separate response reuse from prefix caching.
- 可独立清空计时或分享计数，保留已有分数。Discard timings or export counts without changing grades.

### [9.159.0-dev.1](./docs/recovery-validation.md) · 中断后接着测，换模型前再核对 / Resume and compare

- 先找回本地回执，再按原题号导出确认未发的请求。Review late replies before exporting confirmed unsent tasks.
- 从 LM Studio、Ollama 和 Chat Completions 的单次流式记录中核对可见答案。Inspect one stream at a time and keep partial output out of scoring.
- 保存上次判分基准，检查关键题和重复运行的分歧，再决定补测哪些题。Compare against a private baseline and select tasks that could change the decision.

### [9.129.0-dev.1](./docs/reuse-validation.md) · 换模型时少整理一次文件 / Reuse your previous matches

- 自动辨认手头材料，定位缺编号的行。只换出错的文件，核对哪些答案受影响。Identify likely formats and replace a single source without reselecting the rest.
- 换候选时可选用相同输入的题号。旧成绩、身份和授权不随映射迁移。Review unchanged inputs across batches. Scores, model identities and approvals stay separate.
- 按请求分批，核对输出约束和判分冲突。恢复清单可找回复查位置。Split logs by request, compare output constraints and revisit unresolved checks using a local checklist.

### [9.119.0-dev.1](./docs/intake-validation.md) · 用已有答卷复查旧错 / Review existing answers

- 拖入请求和答卷，按编号核对乱序结果，单独列出缺答、冲突和重复。Pair unordered files by request ID and review gaps, conflicts and duplicates before import.
- 从聊天片段或 Promptfoo v3 文本结果中选择答案，分别核对输入和个人规则。Inspect conversation inputs or compare selected Promptfoo results with your own rules.
- 保存本机配对关系，换文件后重新核对。仅分享汇总时排除原文与题号。Recheck local mappings after a file change. The shareable summary omits text and task IDs.

### [9.109.0-dev.1](./docs/scope-validation.md) · 只补测需要重跑的题 / Retest selected tasks

- 按应用实际允许的处理步骤预览剩余错题，勾选侧别、请求上限和每份题数。原始成绩保持不变。Choose retest tasks, sides and a request limit without changing original scores.
- 按清单核对回传题面和轮次，分开显示模型身份、约束变化及已知耗时。Check returned prompts, model identity and recorded time before comparing constraints.
- 在私人清单保留必答题，记录暂缓、解决、复发和归档。Keep critical tasks and revisit previous failures in a private checklist.

### [9.99.0-dev.1](./docs/repair-validation.md) · 区分格式错误与答错 / Diagnose a failed answer

- 在本机试去代码围栏、调整键序或忽略额外字段，查看仍需复核的值。试算保留原始成绩。Preview formatting fixes without changing the original score.
- 导入 Responses 和 SSE 答卷，检查终态、历史差异与可比较的等待时间。Check completion, prior messages and timing before comparing answers.
- 按题数和字节分批复测，撤销最近一次导入，保存下次换模要看的原因。Split retests, undo an import and reopen a private checklist with a new candidate.

### [9.89.0-dev.1](./docs/portable-validation.md) · 带着自己的题核对外部答卷 / Review answers from other tools

- 选择个人抽取题，将送测题面和本地答案分开保存。两份文件均为明文。Export selected prompts separately from the local answer key. Both files contain plaintext.
- 导入 Chat Completions、Ollama 或逐行批次答卷。分别查看个人规则与严格格式的结果，定位字段差异。Review chat and batch outputs against your original rules and inspect formatting differences separately.
- 保留旧答，核对重复、缓存和配置变动。先看需要补几次，再把待查题带回题单。Estimate missing requests, revisit unresolved tasks and share counts without prompts or answers.

### [9.79.0-dev.1](./docs/next-continuity-100.md) · 继续上次的选型 / Pick up a comparison

- 备份未完成的抽取题单，预览冲突后合并或恢复。文件含私题明文，请自行保管。Back up and merge drafts locally. The files contain plaintext tasks.
- 用两款模型各自的冷暖启动记录，按日常请求量估算等待差距。Estimate daily wait from comparable cold and resident runs.
- 只补测选中的题，按原编号查看哪些错误再现、哪些判定不稳定。Match targeted reruns to the original questions and separate baseline drift.
- 离线复查旧报告中的数字判分差异。原报告与原结论保持不变。Review numeric grading changes without rewriting archived results.

### [9.59.0-dev.1](./docs/next-selection-100.md) · 用自己的任务复查换模收益 / Recheck a model switch

- 无需手写题包。用表单录入任务、期望字段和必过题，离线试判后再核对请求预算。Build and dry-run personal extraction tasks before spending model calls.
- 新旧两轮使用同一套题，分别查看基准波动、旧错恢复和再次退步。按题保存复测清单。Compare two rounds and select specific cases to rerun.
- 个人 JSON 判分器升级至 `1.2`，保留原始数值精度。旧记录请用原答重判后再与新分数比较。Regrade saved answers with the new numeric checks before comparing scores.
- 同一模型的冷暖启动分开计时。复访资料可定位重复、冲突与缺失证据，原有统计门槛不变。Inspect cold and resident runs separately and resolve conflicting follow-up records.

### [9.39.0-dev.5](./docs/stock-identity.md) · 换模后哪些题需要重跑？ / Which tasks need a rerun?

- 核对同名实例、有效窗口、服务版本和请求参数。配置冲突时重跑双方全部题目。只调整总预算可保留补测范围。旧错清单可单独预览，缩选可以撤销。
- [本机复查](./docs/stock-cycle-validation.md)用两次完整运行区分稳定通过、同分异答和缺答。两份独立初测的分数始终分开。五种语言均提供键盘操作。
- Compare actual instances, loaded context and generation settings. A configuration conflict requires a fresh paired run. Preview a checklist without answers, undo filters and review repeated results. Existing report and attachment formats remain readable.

### [9.30.0-dev.5](./docs/stock-identity.md) · 补测前核对模型配置 / Check a retry against the original

- [直达库存报告](http://127.0.0.1:3011/benchmarks/device-check#inventory)，保留当前草稿。初测和补测可选用 `--identity` 单独保存配置。核对发现冲突时，只显示初测成绩。旧报告仍可打开。
- [Jump to inventory reports](http://127.0.0.1:3011/benchmarks/device-check#inventory) without losing your draft. Save separate model details with `--identity` for both runs. A mismatch blocks the combined score. Existing reports still work.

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
