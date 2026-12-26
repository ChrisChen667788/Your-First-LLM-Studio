# First LLM Studio · W07–W14 开发与验收

2026-12-26　[原排期](./iteration-plan-after-50-2026-12-18.md) · [上一轮 W06](./continuation-w06-2026-12-20.md) · [复核同一候选](./preview-candidate-verification.md)

**当前判断**　可以在本机继续试用。判断小模型是否值得换，先看自己的必过题，再查清失败原因和证据缺口。本轮没有充分理由仅因窗口更大、装上 LoRA 或吞吐量更高就换配置。

原排期从 W07 到 W14 共列 16 个开发版本，含 1 个有条件的小训练版本。为对应本次的 50 项开发需求，下表按功能和验收条件拆开，编号为本轮工作项。相同开发版本共享实现和构建。只封存了一个本地网页候选，未发布 50 个独立版本。保留公开版本 1.5.1、原桌面包和发行限制。

**English summary**　This local web candidate covers 50 changes under the 16 development milestones remaining after W06. It includes a real MLX window comparison, two LoRA round trips and an Ollama tool trace. One Mac and synthetic tasks cannot establish cross-device performance, independent acceptance or repeat use. Distribution remains on hold.

## 逐项交付

### W07 · 断线、重启与换盘

| # | 原开发版本 | 可以做什么 | 核验入口 |
|---|---|---|---|
| 01 | v1.11.1-dev.4 | 只允许迁移已选的公开题库，区分模型、历史和私题目录 | [迁移界面](../features/benchmark/PublicCachePanel.tsx) |
| 02 | v1.11.1-dev.4 | 确认前核对目标目录身份、空间、重复目标和替换目录 | [目录预检](../features/benchmark/public-cache.ts) |
| 03 | v1.11.1-dev.4 | 分片复制到暂存位置，逐片回读摘要，失败时沿用原件 | [迁移回归](../tests/public-cache.test.ts) |
| 04 | v1.11.1-dev.4 | 识别目的盘离线与损坏，重连后重验，可主动切回原件 | [回退路径](../features/benchmark/public-cache.ts) |
| 05 | v1.7.3-dev.5 | 派发前持久化请求位置，强制中断后防止重复派发 | [进程中断测试](../tests/upgrade-checkpoints.test.ts) |
| 06 | v1.7.3-dev.5 | 区分已确认、需重判、失败、待派发和状态未知，展示恢复成本 | [恢复核对](../features/benchmark/UpgradeRecoveryReview.tsx) |
| 07 | v1.7.3-dev.5 | 拒绝已结束运行的晚到结果，重复停止和恢复保留原调用 | [运行存储](../features/benchmark/upgrade-store.ts) |
| 08 | v1.10.5-dev.4 | 单列题库下载、校验、解析进度和实际耗时 | [进度记录](../features/benchmark/public-cache-progress.ts) |
| 09 | v1.10.5-dev.4 | 保存推理与判分的完成点，完整答卷仅重判，不把未确认计成功 | [逐题检查](../features/benchmark/upgrade-checkpoints.ts) |
| 10 | v1.10.5-dev.4 | 分页查看未完成任务和近期项目，核对大题单、目录检索和热索引 | [历史回归](../tests/upgrade-history.test.ts) |

### W08 · 多语种私题与开放任务

| # | 原开发版本 | 可以做什么 | 核验入口 |
|---|---|---|---|
| 11 | v1.8.2-dev.7 | 输入语种、回答语种独立于界面，校验语言标签 | [语言约定](../features/benchmark/task-language.ts) |
| 12 | v1.8.2-dev.7 | 保存日期和小数格式依据，地区不清时交人工核对 | [题单输入](../features/benchmark/UpgradePlanner.tsx) |
| 13 | v1.8.2-dev.7 | 原作与译本按同组处理，禁止跨组虚增留出来源 | [同源检验](../tests/language-decision.test.ts) |
| 14 | v1.8.2-dev.7 | 冻结语言权重，必过项逐语言核对，缺一组不重新分配权重 | [报告](../features/benchmark/upgrade-report.ts) |
| 15 | v1.11.4-dev.2 | 纪要与翻译使用不同核对项，先查事实、必保字段再看表达 | [盲评界面](../features/benchmark/LanguageReview.tsx) |
| 16 | v1.11.4-dev.2 | 润色与据文问答增加各自量表，记录评审语言、证据摘录、弃权原因 | [评审记录](../features/benchmark/review-calibration.ts) |
| 17 | v1.11.4-dev.2 | 切换中英界面和匿名左右顺序后仍按原答核对 | [浏览器测试](../tests/language-review.browser.ts) |

### W09 · 人评校准与原生调用

| # | 原开发版本 | 可以做什么 | 核验入口 |
|---|---|---|---|
| 18 | v1.11.4-dev.3 | 先锁人票，再绑定手录裁判的模型修订、提示版本和双答摘要 | [服务端绑定](../features/benchmark/review-binding-server.ts) |
| 19 | v1.11.4-dev.3 | 按语言和数据分组呈现误放、分歧、弃权、换边反转及修订漂移 | [校准计算](../features/benchmark/review-calibration.ts) |
| 20 | v1.11.4-dev.3 | 私包保留评审信息供离线核对，匿名摘要省略原答和摘录 | [移交回归](../tests/language-decision.test.ts) |
| 21 | v1.8.0-dev.2 | 区别内置示例、手贴结构化文本、协议回放和本机原生事件 | [工单页](../features/agent/ticket-replay-panel.tsx) |
| 22 | v1.8.0-dev.2 | 核对回执与调用 ID，拒绝串单、重复键、多调用和提前提交 | [协议测试](../tests/ticket-protocol.test.ts) |
| 23 | v1.8.0-dev.2 | 用户确认后才调用本机 Ollama，模拟丢回执后查重，单次最多四轮 | [工单执行](../features/agent/ticket-lab.ts) |

### W10 · 只换量化或上下文

| # | 原开发版本 | 可以做什么 | 核验入口 |
|---|---|---|---|
| 24 | v1.7.0-dev.4 | 选择同基座双量化模板，复用输出限制、思考模式和上下文 | [参数模板](../features/benchmark/ControlledComparison.tsx) |
| 25 | v1.7.0-dev.4 | 从原报告沿用题单，只改窗口，按同一个模型匹配两轮 | [对照计算](../features/benchmark/controlled-comparison.ts) |
| 26 | v1.7.0-dev.4 | 校验制品、模板、适配器、精度、运行时与输入，缺失或混变逐项提示 | [反例测试](../tests/controlled-comparison.test.ts) |
| 27 | v1.7.0-dev.4 | 并列严格通过、可比较等待、峰值差和首个退步或改善，跳转原答 | [结果核对](../features/benchmark/ControlledComparison.tsx) |
| 28 | v1.10.2-dev.2 | 对已加载权重分片取内容摘要，同名替换文件时重新计算 | [网关测试](../tests/test_local_gateway_evidence.py) |
| 29 | v1.10.2-dev.2 | 记录实际分词器、提交序列摘要、输入长度、截断与请求时驻留状态 | [运行时证据](../features/benchmark/UpgradePairEvidence.tsx) |
| 30 | v1.10.2-dev.2 | 按语言、任务、长度及驻留情况分组，对独立来源逐份留出估时，样本不足只报实测 | [耗时校准](../features/benchmark/controlled-comparison.ts) |

### W11 · 长文与本机负载

| # | 原开发版本 | 可以做什么 | 核验入口 |
|---|---|---|---|
| 31 | v1.10.2-dev.3 | 12、160 段分别构造开头、中间、末尾和同长度无答案题，变体只计一个来源 | [材料](../features/benchmark/long-context.ts) |
| 32 | v1.10.2-dev.3 | 区分输入截短、输出耗尽、遗漏、字段格式、有答案但无依据和无法观测 | [边界测试](../tests/controlled-comparison.test.ts) |
| 33 | v3.8.9-dev.5 | 在同语言和目标下按窗核对首字、按时正确数和每分钟有效任务数 | [设备回执](../features/benchmark/device-receipt.ts) |
| 34 | v3.8.9-dev.5 | 负载升级前检查目标和内存压力，保留失败窗口与未派发请求 | [本机测试命令](../scripts/local-device-check.mjs) |
| 35 | v3.8.9-dev.5 | 连接混合失败样本和同金额的短长文本、编号与作废标价四种对照 | [干扰核对](../features/benchmark/device-interference.ts) |
| 36 | v3.8.9-dev.5 | 本机显式开启固定试跑，检查同源与一次性确认，支持取消和回读 | [受控入口](../features/benchmark/device-launch.ts) |

### W12 · LoRA 净收益

| # | 原开发版本 | 可以做什么 | 核验入口 |
|---|---|---|---|
| 37 | v1.11.3-dev.2 | 合并原文、译本与训练及验证来源，排除重叠材料 | [来源测试](../tests/test_lora_retest.py) |
| 38 | v1.11.3-dev.2 | 给基座、挂载和卸载阶段提供相同输入 token，记录种子与实际解码参数 | [复测脚本](../scripts/lora_retest.py) |
| 39 | v1.11.3-dev.2 | 卸载后逐题复测，核对基座张量、残留层、分项复原和逐字一致性 | [判定](../features/finetune/lora-retest.ts) |
| 40 | v1.11.3-dev.3 | 将小训练选出的检查点及训练种子与复测记录关联，保留缺项 | [回读测试](../tests/lora-retest.test.ts) |
| 41 | v1.11.3-dev.3 | 分开语法、类型、业务值、严格通过和时间开销，按种子列实际配对数 | [结果页](../features/finetune/LoraRetestPanel.tsx) |
| 42 | v1.11.3-dev.3 | 离线导入新旧记录，双语三栏查看原答，导出再读 | [浏览器回归](../tests/lora-retest.browser.ts) |

### W13–W14 · 同候选验收

| # | 原开发版本 | 可以做什么 | 核验入口 |
|---|---|---|---|
| 43 | v1.7.2-dev.4 | 冻结构建输入、依赖锁、环境与版本，阻止混入本地配置 | [候选工具](../scripts/verify-preview-candidate.mjs) |
| 44 | v1.7.2-dev.4 | 校验静态资源完整、构建先后与输入漂移，绑定 standalone 产物摘要 | [封存反例](../tests/preview-candidate.test.ts) |
| 45 | v1.7.2-dev.4 | 从同一封存包解压并按给定摘要复核，拒绝被替换的文件 | [复测指引](./preview-candidate-verification.md) |
| 46 | v1.7.2-dev.4 | 在独立目录回放旧档和新报告，重启后比对题单和原答 | [历史存储](../features/benchmark/upgrade-history.ts) |
| 47 | v1.7.2-dev.5 | 为 11 项操作单列通过、失败、未验，拒绝空记录与混候选 | [验收测试](../tests/preview-candidate.test.ts) |
| 48 | v1.7.2-dev.5 | 每次验收只保存脱敏信息和材料摘要，拒绝重复凭据与越界字段 | [记录命令](../scripts/verify-preview-candidate.mjs) |
| 49 | v1.9.0-dev.7 | 按系统、原生或容器、入口、后端及实际执行位置分开出表 | [矩阵指引](./preview-candidate-verification.md) |
| 50 | v1.9.0-dev.7 | 对独立复现核对签名、候选、配方、模型及判分器，区分换设备与换操作者 | [验签测试](../tests/preview-candidate.test.ts) |

## 在界面里复核

1. 打开「评测 → 换模评测」，选择两份可用配置。选「同材料位置对照 · 12 段 / 篇」，确认发送范围和预算，运行一次。查看「核对运行条件与耗时」。这些题是示例，不进入真实复用分母。
2. 在原报告点「沿用题包换模型」。保留原题与两份模型，展开「推理参数与评分规则」，点「沿用上次参数，仅调整窗口」。复核后运行，在新报告选择「与原报告逐模型对照窗口」。出现配置变化时先查原答和运行凭据。此功能只做观察，不改变原判。
3. 若要验证量化，先选相同基座修订的两份不同量化文件，再选「同基座双量化」。没有可核对的基座、权重或模板时不要作单变量归因。其他后端无法回传输入序列时沿用未知状态。
4. 对话页在工具列表展开「工单回放 · 模拟」。原生调用需自行读取本地列表，再点「发送模拟工单」。四个调用均使用虚构参数，工具端只写内存。手贴内容保留独立来源标签。
5. 设备测试默认保留 CLI。仅当服务绑定本机，且显式设置 `FIRST_LLM_WEB_HOST=127.0.0.1` 和 `FIRST_LLM_DEVICE_CHECK=1`，才向同源浏览器开放一份固定配方。确认实际执行位置后运行。题库迁移另需由本机操作者预先指定 `FIRST_LLM_PUBLIC_PACKS_TARGET` 为已存在、专用的目标目录。先保留原件。
6. 微调页可离线导入 LoRA 复测 JSON。旧档缺少逐次解码证据时只按旧范围回看。私包含答卷、材料与评语，只在受信任的本地环境打开。

## 实测与限制

**开发机**　Apple M1 Max，32 GiB，macOS arm64，Node 22.22.2，Next 15.5.29。只将同机运行记录标为 L2。界面模拟、协议故障与合成目录记为 L1。原始输出保存在本机隔离目录，文档和匿名回执不附私题、密钥或机器路径。

| 验证 | 实际结果 | 能说明什么 |
|---|---|---|
| 网页候选复用 | Qwen3.5 0.8B 与 4B 的 MLX 4-bit 配置，4 个位置 × 2 个模型 × 2 档窗口，共 16 次。输出上限 96。两轮实际输入均为 267 tokens，逐模型 4/4 同题可比 | 4096 → 8192，0.8B 严格通过 0 → 0，4B 为 1 → 1。仅 1 份来源，不能据此推荐换模型。旧报告与原答保持不变 |
| 独立网关探针 | 0.8B，12 段 254 tokens、160 段 2722 tokens，各 4 种位置、两档窗口。原生请求的模板输入与网页不同，分开计 | 短材料中把器材室当成档案室。长材料 8 次均缺 answer 键。窗口放大没有修复。完整送达仍可能答错 |
| 等待估计 | 0.8B，窗口 8192，输出上限 24。合成中文提取，9 份不同记录各自重复填充，另有 1 次冷加载。驻留短、中、长三组各 3 份，实测中位 473、670、1556 ms，逐来源留出 MAE 分别 143、8、165 ms | 冷加载 6579 ms 单列，不参与估时。初试有两条仅 1754 tokens，按实际长度调整材料后重跑。样本很少且机器另有负载，不作延迟承诺 |
| 工单 | 本机 Ollama 的 qwen3.5:0.8b 经网页依次发出 clarify_date、request_approval、create_ticket、find_ticket，最终 1 行 | 单次通过模拟丢回执后的查重，日期按美国场景确认为 3 月 4 日。不能估算生产工具可靠率 |
| 设备与干扰 | 警告即停的两轮在预热前后停止。另以默认保护单请求复测，混合三窗 6/12 按时正确，7.76 项/分，短题 6/6、长题 0/6。四条件对照 4/8 答对，3/8 按时正确，5.58 项/分。压力正常时网页固定配方另跑 2/4 | 长题的两笔金额 117 与 131 均能找到对照，其中 117 有迟到。长材料值得排查。未确认稳定档位，未据此向上加压 |
| LoRA | 先测已有适配器，再以项目 12 条样例作隔离小训练，11 条训练、1 条验证、训练种子 42，按 eval_loss 选第 11 步。两份适配器分别做 A/B/A，各 3 来源 × 3 种子，生成种子 17、43、91，温度 0.3，上限 80 | 每份均 9/9 有效配对，基座与挂载均严格通过 1/9，8 组业务值因格式问题未知。两次卸载的张量及 9 份答案均复原。未观察到收益。合成留出样本不能代替用户历史错例或完整训练 |
| 缓存与历史 | 两个公开题库共 2,121,981 字节，复核 20 条样本；复制、模拟断开、重连和回退一致。500 份合成旧档返回 5 条摘要共 598 字节，冷首绘 144 ms，摘要就绪 550 ms，暖读就绪 111 ms | 同盘隔离目录。未真实拔出外置盘。强制中断测试采用独立子进程 |
| 完整页面 | Chromium 中 1,000 个合成目录条目，9 组搜索各 30 次，P95 为 16.8–20.0 ms；256 题折叠后编辑器 256 → 0。日语 MMMLU 14,042 行，抽取 10 条，点击到显示冷 565、暖 267 ms；采样峰值浏览器 JS 31.4 MiB、服务 RSS 301.0 MiB | 无目录搜索失败。整片解析并抽样，模型调用 0 次。单机单次负载下的页面表现 |
| 旧档与恢复 | W06 两份旧报告各 6 和 8 条样本，逐条比对通过标志、判分状态、原先记录的输出片段和延迟。空目录解包启动，复制两轮新记录后恢复，强制结束自测服务，再启动核对全部 16 份原答和计划，切回空目录 | 已验网页启动与数据目录回切。没有执行旧桌面应用到新桌面应用的升级或降级 |

**回归**　Node 测试 963 通过，1 项因仓库缺少可选的 .dockerignore 而跳过。43 项浏览器测试和 33 项 Python 测试通过。11 个 TypeScript 分区、改动文件类型检查与 ESLint、仓库 lint、生产构建通过。浏览器回归曾因两个旧定位、空题提交和新增来源标签失败，修正用例后完整复跑。未跳过未知派发、跨语言缺组、同名异文件、重复凭据等失败分支。

**候选**　冻结 1,439 个输入，standalone 3,384 个文件，共 86,003,453 字节。构建 ID 为 `vJKbNBuTl_eCkEBOMvcR9`。候选身份、解包后目录内容和压缩文件使用不同摘要。运行副本出现 Next 的 route-cache，其他目录逐项一致。封存件及重新解压件按原始摘要核对通过。五份回执包括一份模拟性能测试，均不得计为外部用户。

| 核对对象 | SHA-256 |
|---|---|
| 候选身份 | `02774aa3f58cd9660932bea4234fc0495d08e293cc5fb0f08be37da7b2c72e12` |
| 封存目录 | `9411778537275f0f2e70d77d4b5caf7db20dca9e935bdfb269dd5a464638bc40` |
| 本地网页压缩包 | `bce39a136b5653b13025f1fdb0cf9951e00ae8402d7114fdde121fbd36304035` |

## 下一次验证

- 先等真实换模机会。仅统计确认发生的换模，保留未复用和原因。本轮新增外部机会 0 次。达到至少 5 次才报告比例，始终显示分子和分母。按 [设备反馈指引](./device-feedback.md) 收集脱敏信息。
- 优先在另一台内存不同的 Mac 验证网页与目录恢复。[同机补测](./benchmark-lane-comparison.md)已验证 LM Studio 下的 Gemma 原答，完整换模流程和独立复现仍待验证。Windows、Linux、20B–35B MoE 和受控多并发继续单独验收。当前未验证相同基座、同修订的两份真实量化权重。不能将同机模型差异换算成异机差异。
- 补充多语母语人评、独立裁判与未见材料，记录分歧和弃权。已有校准面板使用手录裁判结果。待外部签收和桌面安装、升级、回退完成再评估发布。发行保持 HOLD，生产保持 BLOCKED。

## 设计依据

vLLM 的服务压测允许按时延目标计算 goodput。这里额外要求任务严格答对，二者数值不能横比。[vLLM bench serve](https://docs.vllm.ai/en/stable/cli/bench/serve/)

Ollama 的工具接口返回结构化事件。这里另外核验调用与回执的配对关系，并对纯文本降级标注来源。[Ollama tool calling](https://docs.ollama.com/capabilities/tool-calling)

lm-evaluation-harness 支持保存逐题输入输出供事后分析。这里将含原答的本地档与可分享的匿名摘要分开保存。[LM Evaluation Harness](https://github.com/EleutherAI/lm-evaluation-harness/blob/main/docs/interface.md)
