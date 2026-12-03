# 逐版开发记录 / Development changelog

截至 2026 年 12 月 3 日。W01–W16 是个人换模评测的开发迭代，基于 Apple Silicon 本机验收。v6.0.0–v6.6.19 是上一版 README 记到 v5.9.4 之后的 70 个源码里程碑。这两组编号各自独立。公开源码标识为 1.5.1，GitHub 可下载的 Release 为 v0.4.0。本页记录开发进度和已有测量，具体设备或外部服务的验证条件列在相关条目中。

As of 3 December 2026. W01–W16 track local development of personal model evaluation on Apple Silicon. The 70 numbered source milestones continue the engineering history after v5.9.4. The published source identifies itself as 1.5.1 and the downloadable GitHub release is v0.4.0. Measurements below describe their stated workloads and devices.

## 个人换模评测 / Personal model evaluation

| 迭代 | 新增功能、优化和验证 | Changes and measurements |
| --- | --- | --- |
| W01 | 个人题包可以从一题开始，增删、重排和修订时保留来源与版本。用 1、5、12 题三版在两款本机模型上生成的 36 份原答均可按题回读。 | Versioned personal packs start with a single task. Editing and reordering preserve source identity and the previous answers. All 36 answers from two local models on 1-, 5- and 12-task versions were recovered by task. |
| W02 | 给中文抽取题定义整段 JSON、字段类型、值和金额容差。完整旧答可按新规则复判，历史片段标为待复核。实测定位到币种正确、金额把 79,000 写成 7,900 的错误。 | Chinese extraction tasks gained whole-response JSON, type, value and amount-tolerance checks. Complete saved answers can be rescored; partial records are flagged for review. The checks caught 7,900 in place of 79,000 despite a correct currency field. |
| W03 | Models、Compare 与 Benchmarks 贯通动态模型选择，并记录请求和返回的制品身份。目录刷新保留已选模型。8 次并发读取在本机合并为 1 次 MLX 目录探测。 | Models, Compare and Benchmarks now share discovered targets and retain the requested and returned model identities. Refreshing preserves the selected target. Eight concurrent catalog reads produced a single local MLX discovery request. |
| W04 | 接入用户自管的 Ollama 流式端点，与本机 MLX 运行同一题包，刷新可跟踪原作业。3 题、2 模型、768 输出 token 的单机自动化从选模到打开历史用时 28.17 秒。1280 × 900 桌面视口下，评测首屏 API 请求由 9 个降至 3 个。 | A user-managed Ollama streaming endpoint can run the same pack as project-managed MLX. Reloading the page tracks the original job. In one automated three-task, two-model run with a 768-token output budget, selection through opening history took 28.17 s. At a 1280 × 900 viewport, initial Benchmarks API requests fell from nine to three. |
| W05 | 可按调用次数或时间预算选择题目，冻结来源分组、分层、关键题、顺序及留出。24 题、12 组来源的例子留出 3 组，预览显示两配置各两轮需 96 次调用。 | Plan a run by call or time budget, then freeze source groups, strata, must-pass cases, order and holdouts. A 24-task example held out three of twelve source groups and projected 96 calls for two configurations and two rounds. |
| W06 | 先以单题校准机时，再串行运行，并区分冷加载、首个可见字、整题时间、原生解码与内存。独立本机 MLX 0.6B 冷加载 2.86 秒，预热后的两次短答分别为 226 和 201 毫秒。 | Calibrate on one short task, then run serially and distinguish cold loading, first visible output, total latency, native decoding and memory. In a local Qwen3 0.6B MLX run, cold loading took 2.86 s; the two warm replies took 226 and 201 ms end to end. |
| W07 | 同一用例和轮次可匿名盲评，支持左右互换、理由、双方均可或均不可、跳过及重开续评。已核对选票归属和缺答处理；这批实机答卷尚无用户偏好票。 | Blind review pairs answers by case and round. Swap sides, record a reason, choose both or neither, skip and reopen a saved review. Browser tests checked vote attribution. The real answer set had no personal preference votes. |
| W08 | 各场景可预设硬门槛与质量、速度权重，回看决定行，并用同一批原答重新加权。采购和熟人回复实测的 4 次推理均完成，采购两份原答均未通过格式规则，两场景均报告证据不足。 | Scenario reports apply declared hard limits and quality/speed weights, show which answers informed a decision and save new weights against existing answers. All four real calls completed; both receipt answers failed the format check. The procurement and personal-message scenarios both reported insufficient evidence. |
| W09 | 从历史答卷或 Compare 收录错例并去重。候选变更时自动加入同场景旧题，可只补缺少的分层。已保存原答可零推理复判，报告分别列出旧错例和新留出材料的分母。 | Collect an error from history or Compare once. A new candidate automatically picks up relevant old cases. Add only missing strata, rescore existing answers without inference, and track regressions separately from fresh holdouts. |
| W10 | 续跑前核对权重、适配器、模板、规则、运行时、卷身份和可用空间。六项任务的 HTTP 模拟中，中断前完成一项，恢复只派发余下五项；其中一项暂时失败，再次重试只派发这一项。两张挂载的测试盘镜像验证了缺盘、换卷和空间不足。 | Resume checks model and adapter content, templates, rules, runtime identity and storage. In a six-call HTTP simulation, recovery dispatched only the five outstanding calls. A later transient failure required one retry. Mounted disk images exercised missing, replaced and low-space volumes. |
| W11 | 新增长文逐字引用和无据留空规则，记录提交与生成器实际接收的输入 token，用于辨别答错、输入截短和输出触顶。四组材料分别测 12 段、160 段两档，每档 0.6B 通过 0/4，4B 通过 4/4。最长实收 3,177 token，生效窗口 8,192。 | Added exact quotation and abstention checks plus receipts for submitted and received input. On the same four sources at 12 and 160 paragraphs, 0.6B passed 0/4 and 4B passed 4/4 at each length. The longest measured input was 3,177 tokens with an 8,192-token effective window. |
| W12 | 新增汇总摘要、脱敏逐项记录和须明确选择的私有复跑包。私有包在空目录还原了四组八份原答，原文、代表题和复判结论一致，新增推理 0 次。 | Export an aggregate summary, a de-identified itemized record or a private archive containing original text. A fresh directory recovered eight answers from four pairs and reproduced the verdict and deciding rows with no inference. |
| W13 | 提供六份中文材料及用户自管端点的回传流程，记录制品、量化和可核对的运行设置。30B-A3B 同基座 Q4/Q5 及 dense/MoE 对照已走通协议模拟。20–39B 的真实质量、内存与速度仍待相应设备测量。 | Added a six-case Chinese task pack and a device-result import path. Protocol fixtures covered same-base 30B-A3B Q4/Q5 and dense/MoE comparisons. Quality, memory and speed on actual 20–39B hardware remain unmeasured. |
| W14 | 增加可复跑的 Promptfoo 对照。两端用相同四份采购原答得到相同判分，均无需重新推理。两端预先配置好时，Lab 自动带入旧题，省去一次选题清单编辑。 | Added a repeatable Promptfoo comparison. Both tools produced the same four judgments on identical saved answers without generating again. In this configured workflow, automatically including the old case saved one case-list edit. |
| W15 | 同一题单可比较基座和 LoRA，运行回执带实际装载的适配器摘要。三张新票据上，同一 0.6B 基座加 LoRA 后三条输出均能解析，但金额全变为字符串，其中 110 元被写成了 10。严格通过率两侧均为 0/3。 | Compare the base model and a LoRA on one frozen pack and record the loaded adapter digest. All three adapter outputs parsed, but each returned a string amount and one changed 110 to 10. Base and adapter both passed 0/3 strict checks. |
| W16 | 实机验证第二次换候选时自动带回 79 元旧错例。4B 答对旧题和新加的 36 元收据，但新留出仅一份、当次模式回执不足，整体仍判「证据不足」。三份报告共 18 份原答在新解压目录重判一致，零次新增推理。 | Verified reuse across candidate changes. The 4B candidate passed the old 79-yuan case and the new 36-yuan receipt. With one fresh holdout and incomplete mode evidence, the report retained its insufficient-evidence verdict. Three archived reports with 18 answers reproduced their judgments without inference. |

### 前四次迭代的性能复核 / Performance checks after W04

| 项目 | 复核结果 | Measurement |
| --- | --- | --- |
| 答卷历史缓存 | 在 180 次运行、每次 12 题的合成日志上，重复读取同一条历史的中位耗时由 73.76 毫秒降至 0.0068 毫秒。首次读取约 79.04 毫秒，文件变更后缓存失效。 | Median repeated storage read on synthetic history (180 runs × 12 tasks) fell from 73.76 to 0.0068 ms. The first read took about 79.04 ms. File changes invalidate the cache. |
| 流式显示 | 对 16,384 个单字符片段做可见文本提取，五次中位耗时由 339.22 毫秒降至 8.69 毫秒。测量范围是文本处理函数。 | Median visible-text extraction time for 16,384 single-character fragments fell from 339.22 to 8.69 ms across five trials. This measures the text-processing function. |

## 编号源码里程碑 / Numbered source milestones

下表逐版列出工作区已经实现的变化。预检、模拟端点和本机验证的范围以每项描述为准。阈值表示执行上限，真实推理速度只在有计时的条目中给出。

These entries describe changes implemented in the development checkout. Limits are execution bounds. Measured timings and tests with simulated services are identified where applicable.

### v6.0.0–v6.1.4 · 验收资料审阅与恢复 / Evidence review and restore

| 源码里程碑 | 新增或优化 | English |
| --- | --- | --- |
| v6.0.0 | 验收记录支持组合筛选、稳定排序和有上限的分页查询。 | Evidence searches support strict filters, stable ordering and bounded pagination. |
| v6.0.1 | 可选定一份验收清单，按其内容摘要限定搜索和详情的范围。 | Scope search and detail views to one manifest digest. |
| v6.0.2 | 可沿证据历史区分当前、过期、撤销和被替代的记录。 | Trace current, expired, revoked and superseded evidence. |
| v6.0.3 | 覆盖矩阵显示六个全局阶段以及十四个领域的观察与复核配对。 | Inspect six stages and fourteen domain-level observer/verifier pairs. |
| v6.0.4 | 明细页列出所选清单内相互冲突的摘要及条数。 | Inspect conflicting digests and counts within a manifest. |
| v6.0.5 | 隔离队列可按待处理、已领取、已解决筛选，并显示领取租期。 | Filter quarantined cases by state and check claim leases. |
| v6.0.6 | 已授权的操作者可领取或释放案件，写入时校验记录版本。 | Authenticated operators can claim or release a case against its expected revision. |
| v6.0.7 | 轮换申请预览与正式接收使用同一套校验，并识别同一清单的重复申请。 | Apply the same rotation and replay checks during preview and admission. |
| v6.0.8 | 提交决策前核对签名、有效期、撤销状态、复核人数和申请是否已使用。 | Preflight a decision against signatures, validity, revocation, quorum and request consumption. |
| v6.0.9 | 预览后若信任配置、策略、接收记录或操作状态变化，提交时要求重新核对。 | Reject stale admissions when the underlying review snapshot changes. |
| v6.1.0 | 恢复操作必须对应已签名的账本记录，无法凭单独一条“已解决”状态补造历史。 | Require signed ledger evidence for restored operations and resolutions. |
| v6.1.1 | 恢复前先看合并差异与冲突，确认后执行有界合并。 | Preview the restore diff and conflicts before a bounded merge. |
| v6.1.2 | 导出审计材料可只读执行，需记录导出回执时单独提交，并限制保留数量。 | Read-only audit export and explicit receipt creation have separate entry points and bounded retention. |
| v6.1.3 | 命令行可完成查询、查看、预检、按快照提交，以及预览和恢复。 | Run the review and restore sequence from the CLI with snapshot-bound admission. |
| v6.1.4 | 中英文工作台串起搜索、详情、处理、下载和恢复，已做浏览器流程验证。 | Bilingual workbench connects search, detail, case actions, downloads and recovery. |

### v6.2.0–v6.3.4 · 模型调用、知识索引与训练恢复 / Model dispatch, indexing and training recovery

| 源码里程碑 | 新增或优化 | English |
| --- | --- | --- |
| v6.2.0 | 模型生命周期记录区分精确型号、别名、协议和带日期的状态。 | Track exact models, aliases, protocols and dated lifecycle status. |
| v6.2.1 | 模型发现按账号隔离目录缓存并设上限。刷新目录会保留显式选择的型号。 | Bound catalog caches per account and preserve explicitly selected models on refresh. |
| v6.2.2 | 推理前检查型号退役和协议兼容性，只允许使用已声明的兼容回退项。 | Check retirement and protocol compatibility before dispatch or explicit fallback. |
| v6.2.3 | API 与评测页区分厂商声明的模态与当前账号、传输链路已证实的能力。 | Show catalog modality separately from executable account and transport evidence. |
| v6.2.4 | 流式与非流式响应都保留供应商报告的缓存读写 token 计数。 | Preserve native cache-read and cache-creation counts in streaming and non-streaming usage. |
| v6.2.5 | 持久化统计分别记录供应商缓存用量与本地命中，金额节省需有单独依据。 | Persist native usage separately from local hits and any claimed monetary savings. |
| v6.2.6 | 有界历史回放保留工具请求与结果的配对，并检查协议中的思考块结构。 | Preserve tool/result pairs and validate thinking blocks across bounded replay. |
| v6.2.7 | 取消后或重新载入时，先识别缺失及重复的工具结果，再决定能否继续调用。 | Detect incomplete or duplicate tool results after interruption or reload. |
| v6.2.8 | CSV 导入保留前导零、空单元格、转义引号和多行文本。 | Preserve leading zeros, empty cells, escaped quotes and multiline CSV fields during ingestion. |
| v6.2.9 | 知识库读写需要明确指定数据集，隔离不同数据集的操作。 | Scope reads and mutations to an explicit dataset. |
| v6.3.0 | 重建索引时可先预览，提交会再校验来源和索引修订版。 | Bind re-index previews and writes to the same source and index revisions. |
| v6.3.1 | 索引更新失败时保留当前可用语料，回滚前检查版本和范围。 | Preserve the active corpus on failure and fence bounded rollbacks. |
| v6.3.2 | 训练恢复清单记录后端、基座、数据和执行配置，用于核对后续恢复条件。 | Bind the recovery manifest to the backend, model, data and execution recipe. |
| v6.3.3 | 恢复训练前核验检查点依赖，缺失或已变化时停止启动。 | Validate actual checkpoint prerequisites before resuming training. |
| v6.3.4 | 恢复和导出均回读实际制品内容，并保留仅限预览的训练后端限制。 | Verify artifact bytes during recovery and export, respecting preview-only backend limits. |

### v6.4.0–v6.5.4 · 请求兼容、技能授权与 MLX 启动 / Request compatibility, grants and MLX startup

| 源码里程碑 | 新增或优化 | English |
| --- | --- | --- |
| v6.4.0 | 对只在观察目录中出现的新型号，须先核准请求协议和账号条件才可调用。 | Gate watchlist models on reviewed request and account contracts. |
| v6.4.1 | 回退型号须满足当次请求的工具、思考或视觉能力要求。 | Match fallback candidates against the capabilities required by the current request. |
| v6.4.2 | 发出远程 HTTP 请求前，检查本次实际选择的工具策略。 | Validate the selected tool-choice policy before sending remote HTTP. |
| v6.4.3 | 原生工具历史回放检查签名思考块所需的签名及相关载荷。 | Validate required signed and redacted thinking payloads before native replay. |
| v6.4.4 | 历史裁剪保留系统提示，工具请求和相邻结果作为整体保留或移除。 | Trim tool exchanges atomically while preserving the system prompt. |
| v6.4.5 | 缓存诊断能区分供应商未报告、明确报告零，以及工作台本地响应缓存。 | Distinguish missing native cache fields, reported zero and local response-cache hits. |
| v6.4.6 | 停止信号传入委托工具循环，阻止后续工具操作和重试。 | Propagate cancellation to delegated loops and stop subsequent tool actions or retries. |
| v6.4.7 | OpenAI 兼容运行时的基础连通性测试采用标准请求，避免额外思考参数干扰结果。 | Run the baseline compatibility probe without injecting a reasoning parameter. |
| v6.4.8 | 结构化 JSON 与思考请求能力可分别选择测试，分别记录是否获端点接受。 | Run separate opt-in probes for structured JSON and thinking requests. |
| v6.4.9 | 工作区技能权限绑定具体工作区和技能清单摘要，变更后重新核验。 | Bind a workspace skill grant to its scope and manifest digest. |
| v6.5.0 | 技能授权最多 24 小时有效，支持撤销，后续操作会重新核验授权。 | Expire skill grants within 24 hours and enforce revocation on control actions. |
| v6.5.1 | 连接器修订历史检查重复标识、环路、跨连接器修改和多个活跃版本。 | Validate connector history for duplicate IDs, cycles, connector changes and competing active heads. |
| v6.5.2 | 对账时识别重复或过期的索引条目，以及同时标记为活跃和已删除的文档。 | Reconcile document deletion state with the active reference index. |
| v6.5.3 | 本地 MLX 启动须先记录来源凭据，无法记录时保留失败原因。 | Require launch provenance before the local MLX job starts. |
| v6.5.4 | 执行 MLX 前核对 worker、Python 文件内容及后端、模型、数据与训练配置。 | Recheck worker and Python bytes, backend, model, dataset and recipe before invocation. |

### v6.5.5–v6.5.9 · 运行时探测 / Runtime probes

| 源码里程碑 | 新增或优化 | English |
| --- | --- | --- |
| v6.5.5 | 先在合法模型目录中找到精确型号，再发起聊天探测。 | Require an exact model catalog match before issuing a chat probe. |
| v6.5.6 | 目录和能力探测设置超时、1 MiB 响应上限及重定向限制。 | Bound probe reads to 1 MiB and enforce deadlines and redirect restrictions. |
| v6.5.7 | 对外记录只展示端点来源，丢弃上游错误正文，避免在报告中保留敏感内容。 | Report endpoint origins and omit upstream error bodies from stored probe evidence. |
| v6.5.8 | 型号标记、响应结构和用量均通过基础检查后，才执行可选能力探测。 | Gate optional capability probes on baseline marker, shape and usage checks. |
| v6.5.9 | 服务的新基线覆盖旧结果，基线与服务组快照七天后过期，组合时复核型号和端点。 | Use the latest matching baseline per server and expire readiness evidence after seven days. |

### v6.6.0–v6.6.9 · 流式响应与模型制品 / Response handling and model artifacts

| 源码里程碑 | 新增或优化 | English |
| --- | --- | --- |
| v6.6.0 | 委托请求及直连模型流限制重定向，将凭据留在原请求来源。 | Refuse redirects on delegated requests and direct streams so credentials stay on their original request. |
| v6.6.1 | 请求时限覆盖响应头和正文读取，取消会中止流读取并丢弃迟到结果。 | Apply deadlines through the entire response and discard late output after cancellation. |
| v6.6.2 | 按实际接收字节限制响应：JSON 4 MiB、流式响应 8 MiB，单事件或单行 256 KiB。 | Enforce actual-byte limits of 4 MiB for JSON, 8 MiB for streams and 256 KiB per event or line. |
| v6.6.3 | 检查流中分片、结束标记、工具标识和工具参数，提前识别损坏或不完整的回答。 | Validate stream frames, completion markers, tool IDs and accumulated arguments. |
| v6.6.4 | 错误记录使用固定公开信息。工具已执行后发生传输故障时，避免整轮重跑导致重复动作。 | Redact upstream transport errors and prevent whole-loop retries after a tool attempt. |
| v6.6.5 | Claude 官方端点统一使用原生 Messages 路径和配置的 API 版本，并预检版本兼容参数。 | Use one native Messages API version and canonical path for official Claude requests. |
| v6.6.6 | Kimi K2.6/K2.7 的调用条件增加账号目录核对，更新观察型号及其协议能力标记。 | Gate Kimi K2.6/K2.7 on account catalog evidence and correct watchlist protocol labels. |
| v6.6.7 | 工作台停止操作传入委托工具及所属 POSIX 进程组。审批等待期间暂停模型继续执行。 | Stop owned process groups and suspend model continuation while tool approval is pending. |
| v6.6.8 | 远程制品下载逐跳核对目标地址和 TLS 身份，阻止私网、混合解析和 HTTPS 降级。 | Validate each artifact download hop and retain TLS identity when connecting to the vetted address. |
| v6.6.9 | 分段续传前检查状态、范围、总量和 ETag；跨来源跳转后停止沿用原凭据。 | Check status, ranges, total size and ETag before appending a download; scope credentials to trusted origins. |

### v6.6.10–v6.6.19 · 缓存、推理端点与工作流 / Caching, inference and workflow execution

| 源码里程碑 | 新增或优化 | English |
| --- | --- | --- |
| v6.6.10 | 仅当账号凭据摘要、端点、精确型号、完整提示前缀和设置一致时复用缓存。 | Reuse cached responses only when account, endpoint, model, full prompt prefix and settings match. |
| v6.6.11 | 进程内工具审批绑定操作者、工作区、请求、负载和策略版本，取消与过期使授权失效。 | Bind in-process tool approvals to actor, workspace, trace, payload and policy revision. |
| v6.6.12 | 本地按完整轮次裁剪旧历史，保留当前请求并记录估算 token 数，裁剪过程无模型调用。 | Trim old exchanges locally, keep the current prompt and record estimated token counts without a model call. |
| v6.6.13 | 入站修改请求核对来源并限制正文大小，检索网络调用、工作区读取和评测导出各有限额。 | Bound inbound mutations, retrieval calls, benchmark exports and workspace file reads. |
| v6.6.14 | 文本决策入口在推理前执行输出预算，交互模式最多 4,096 token，显式长解码最多 16,384。 | Cap interactive text output at 4,096 tokens and opt-in long decode at 16,384. |
| v6.6.15 | 单独解析 Responses 协议结果；缺失完成状态、失败结果及空模型目录无法被判为通过。 | Parse Responses independently and distinguish a completed response from incomplete or failed runs. |
| v6.6.16 | 配置的 DeepSeek 目标可按需启用托管搜索和网页读取，分别记录引用、token 用量及工具次数。 | Add opt-in DeepSeek hosted search and URL reading with separate citations, usage and operation counts. |
| v6.6.17 | 向量空间绑定端点、型号、维度和任务版本。检索发现混用的新旧空间时，须显式重新嵌入或清理。 | Identify embedding spaces by endpoint, model, dimensions and task; block retrieval across mixed revisions. |
| v6.6.18 | SWIFT 恢复预检核对插件授权、媒体路径、控制消息和 worker 依赖。该后端仍限预览。 | Preflight SWIFT plugin authority, media paths, control messages and worker dependencies in preview. |
| v6.6.19 | 工作流包解析固定版本的传递依赖和目标映射。临时授权限定一次调用，清理范围限定该次创建的资源。 | Resolve immutable transitive workflow dependencies and scope grants and cleanup to one invocation. |
