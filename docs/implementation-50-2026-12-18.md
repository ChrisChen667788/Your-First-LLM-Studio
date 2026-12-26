# First LLM Studio · 50 个开发子版本与验收记录

2026-12-18　[原迭代计划](./iteration-design-2026-12-18.md) · [题库文件清单](../features/benchmark/public-shards.json) · [设备反馈](./device-feedback.md)

本轮把 17 个已启动方向拆为 50 项可核对的源码增量。表中 `-dev.N` 是按研发归属补记的内部顺序号。代码合并在同一工作区验证，未逐项打包、打标签或公开发行。源码版本仍为 1.5.1。旧桌面预览不含这些改动。其余 9 项按实际需求触发，4 项依赖外部环境。

## 先试最重要的三个动作

1. **找到能回答你问题的测试。** 使用 Node 22.13 及以上的 22.x 版本，运行 `npm ci`、`npm run doctor:local`、`npm run dev:local`。打开[本机换模评测](http://127.0.0.1:3011/benchmarks/upgrade)。选择已有服务的两款模型。在「查找公开题库」搜索 `日本語`，选择 Belebele 和简体中文，每种语言 3 题。核对来源、许可和体积，点击「下载并选用」。只需一次语言时留空对照项。下载不会启动模型。
2. **找出结论究竟适用于哪些任务。** 先预览原题，保存方案，再启动评测。展开分语言结果，核对同一题在两个语言版本上的差异。三道题的译文仍来自三道题。公开题可能已被训练使用。要判断是否值得换，另选自己的未见任务，指定必过项和权重，依次看退步、失败、耗时及其对结论的影响。两款均不达标时也能保留这一结果。
3. **下次不从头开始。** 把已确认的私题错例加入复测。对公开题可另存不含题文的题单，接收端先安装同一修订的文件，再导入题单。题单只还原题目与顺序，模型、量化、上下文及运行设置需另行核对。若仅更改判定规则，可在本机用保留原答的私有档案重判。私有文件不要上传到公开反馈区。

**能力范围**　目录在本机检索，显式下载及核对来源会访问 Hugging Face。仅提供登记过、能校验并能判分的文件。Belebele 含英、简中、繁中、日、韩、西、阿、法、德、葡、印地、印尼、意、孟加拉、斯瓦希里及约鲁巴 16 份。MMMLU 含日、拉美西语、阿、孟加拉、德、法、印地、印尼、意、韩、巴西葡语、斯瓦希里、约鲁巴及中国大陆中文 14 份。语种有重叠。题面语言不能证明地域知识或界面本地化已通过审校。现有 5 个界面选项覆盖程度不同。

## 为什么先修这些问题

| 用户会遇到的困难 | 参考的上游或同类设计 | 本轮选择与保留边界 |
|---|---|---|
| 同名模型可能换了量化或文件 | [Ollama 模型清单](https://docs.ollama.com/api/tags)提供摘要与量化信息。[LM Studio 模型 API](https://lmstudio.ai/docs/developer/rest/list)区分模型、变体与加载状态。 | 先核对已有本机服务，区分目录上限和实际配置。缺少可靠标识时降低可比性，不猜测模型身份。 |
| 找到一个仓库仍不知道哪份文件能测 | [LM Studio 搜索](https://lmstudio.ai/docs/app/basics/download-model)支持关键词及链接。[Promptfoo](https://www.promptfoo.dev/docs/configuration/huggingface-datasets/)支持指定数据子集和范围。[Hugging Face](https://huggingface.co/docs/huggingface_hub/en/guides/download)支持指定修订。 | 搜索语言名或来源，固定修订、字节和摘要。只下载需要的文件，不执行数据仓库的脚本。暂未接入任意目录搜索。 |
| 换了语言，题目和答案未必仍一一对应 | [Belebele](https://github.com/facebookresearch/belebele)提供平行阅读材料，[MMMLU](https://huggingface.co/datasets/openai/MMMLU)提供多语言学科题。[EvalScope](https://evalscope.readthedocs.io/en/latest/benchmarks/mmmlu.html)展示了按子集评测的做法。 | 用题键和材料组对齐，冲突单列，优先抽不同材料。留出同语种人工核对入口。此处小样本不能替代指定框架的官方成绩。 |
| 明显退步被总分盖住，重跑昂贵 | [LangSmith 实验对照](https://docs.langchain.com/langsmith/compare-experiment-results)区分改善与退步。[Inspect](https://inspect.aisi.org.uk/eval-sets.html)支持失败任务重试。 | 先看哪条关键任务失败，保留当时原答和版本。严格区分重新推理、旧答重判、另一台机器复测。 |
| 接口很快，交付却无法直接使用 | [vLLM bench serve](https://docs.vllm.ai/en/stable/cli/bench/serve/)支持按时延目标统计 goodput。[llama-bench](https://github.com/ggml-org/llama.cpp/blob/master/tools/llama-bench/README.md)区分预填充和生成测试。 | 另看在时限内满足业务规则的请求数，逐条解释错因。保留硬件和引擎专用工具来测峰值。未做竞品同机跑分。 |

## 子版本索引

每行链接到实现入口及相关回归文件。一个测试文件可覆盖多行。表中另列的真机检查、人工核对和模拟条件不等同于各自新增一个自动化测试。

### 安装与模型识别

| 顺序 | 研发编号 | 用户能做什么 | 实现与测试 | 检查范围 |
|---|---|---|---|---|
| 01 | `v1.7.2-dev.1` | 首次运行检查 Node、SQLite、依赖、可写目录和端口，中英双语提示 | [实现](../scripts/doctor-local.mjs) · [测试](../tests/doctor-local.test.ts) | 缺依赖、端口占用、路径含空格及中文 |
| 02 | `v1.7.2-dev.2` | 自检按需探测已有服务或 MLX，默认不联系模型服务 | [实现](../scripts/doctor-local.mjs) · [测试](../tests/doctor-local.test.ts) | 拒绝远程地址、带凭据地址和重定向，区分模型清单为空与不可达 |
| 03 | `v1.9.0-dev.1` | 纯 Node 启动网页，已有服务无需安装 MLX | [实现](../scripts/start-web-local.mjs) · [测试](../tests/start-web-local.test.ts) | 隔离安装 537 个依赖，本机回环启动与退出，检查端口释放 |
| 04 | `v1.9.0-dev.2` | 保留用户代理例外，补齐本机 IPv4、IPv6 与 localhost | [实现](../scripts/run-next.sh) · [测试](../tests/start-web-local.test.ts) | 检查两种启动路径的本机访问，未验 Windows 原生 shell |
| 05 | `v1.9.0-dev.3` | 从 Ollama 原生目录读取摘要和量化，筛除已识别的云端及嵌入项 | [实现](../features/runtime/user-managed-catalog.ts) · [测试](../tests/user-endpoint-native.test.ts) | 本机 Ollama 与模拟目录，重复别名不能覆盖上一次有效选择 |
| 06 | `v1.9.0-dev.4` | LM Studio 可选择明确变体，已加载上下文与上限分列 | [实现](../features/runtime/user-managed-catalog.ts) · [测试](../tests/user-endpoint-native.test.ts) | 模拟原生模型清单与歧义，待真实 LM Studio 验收 |
| 07 | `v1.10.4-dev.1` | 核对目录、派发与回包的制品信息 | [实现](../features/runtime/user-managed-chat.ts) · [测试](../tests/user-endpoint-native.test.ts) | 已声明的模型摘要变化或返回身份冲突时拒绝沿用 |

### 历史、进度与丢失恢复

| 顺序 | 研发编号 | 用户能做什么 | 实现与测试 | 检查范围 |
|---|---|---|---|---|
| 08 | `v1.11.1-dev.1` | 换模历史迁至 SQLite v2，保留旧 JSON | [实现](../features/benchmark/upgrade-history.ts) · [测试](../tests/upgrade-history.test.ts) | 旧数据损坏或导入中断不写半条记录，不覆盖旧库 |
| 09 | `v1.7.3-dev.1` | 历史每页 5 条，按项目检索并用游标翻页 | [实现](../features/benchmark/UpgradeHistory.tsx) · [测试](../tests/upgrade-history.browser.ts) | 切项目、双击、分页出错与新增记录不会让过期响应覆盖新页 |
| 10 | `v1.7.3-dev.2` | 进度只读摘要，详情单独核对 | [实现](../features/benchmark/upgrade-history.ts) · [测试](../tests/upgrade-history.test.ts) | 500 条模拟历史下单条详情损坏，其余进度仍可读 |
| 11 | `v1.7.3-dev.3` | 按日志字节位置读取历史答卷，索引不复制原答 | [实现](../lib/agent/benchmark-log-index.ts) · [测试](../tests/upgrade-history-answers.test.ts) | 中文跨块、残行、同名替换及索引损坏可重建 |
| 12 | `v1.10.5-dev.1` | 加入历史镜像和停机恢复命令 | [实现](../scripts/recover-upgrade-history.mjs) · [测试](../tests/upgrade-history.test.ts) | 写入进程被终止后无半条记录，主库丢失时拒绝静默退回旧版 |

### 查找、下载与离线管理

| 顺序 | 研发编号 | 用户能做什么 | 实现与测试 | 检查范围 |
|---|---|---|---|---|
| 13 | `v1.9.2-dev.1` | 离线目录登记两个题库的 30 份文件及固定修订 | [实现](../features/benchmark/public-shards.json) · [测试](../tests/public-store.test.ts) | 首次浏览零写入，逐文件核对字节、摘要和行数 |
| 14 | `v1.9.2-dev.2` | 按本族语名、英文、中文、代码、仓库名及来源链接搜索 | [实现](../features/benchmark/public-catalog.ts) · [测试](../tests/public-assessment.test.ts) | 验证日本語、重音、脚本、地区变体及短代码精确匹配 |
| 15 | `v1.9.2-dev.3` | 筛选题型、语言、已安装状态，学科题支持选科目 | [实现](../features/benchmark/PublicPackPicker.tsx) · [测试](../tests/public-packs.browser.ts) | 离线筛选保留原私题草稿，缺少第二语言时不自动联网 |
| 16 | `v1.9.3-dev.1` | 下载前显示来源、许可、修订与所需流量，按需核对远端 | [实现](../features/benchmark/public-store-http.ts) · [测试](../tests/public-store.test.ts) | 核对元数据不发送本地任务，拒绝错误修订和未登记来源 |
| 17 | `v1.7.4-dev.1` | 按字节续传，识别不匹配的 Range 与忽略分段的响应 | [实现](../features/benchmark/public-store-http.ts) · [测试](../tests/public-store.test.ts) | 中断后从已存字节恢复，错误分段不能重复拼接 |
| 18 | `v1.7.4-dev.2` | 并发安装合并，同一临时故障限制重试 | [实现](../features/benchmark/public-store.ts) · [测试](../tests/public-store.test.ts) | 多方等待只取一份，重试一次后仍失败则释放锁 |
| 19 | `v1.7.4-dev.3` | 校验后再替换文件，支持按分片校验、修复及移除 | [实现](../features/benchmark/public-store.ts) · [测试](../tests/public-store.test.ts) | 长度或哈希异常保留原文件，删除单片不影响其他语言 |
| 20 | `v1.11.1-dev.2` | 支持指定外盘目录，挂载点丢失时停止写入 | [实现](../features/benchmark/public-store.ts) · [测试](../tests/public-store.test.ts) | 模拟目录消失、磁盘不足、硬链接与符号链接，未做物理断电 |
| 21 | `v1.9.3-dev.2` | 可导入已获授权的原始文件，单独限制同源、长度和内容 | [实现](../app/api/benchmarks/public-packs/route.ts) · [测试](../tests/public-store.test.ts) | 本机 HTTP 导入 16286391 字节孟加拉语文件，其他接口不继承上传例外 |
| 22 | `v1.10.5-dev.2` | 区分限流、断网、空间不足及损坏，防止旧请求改写新选择 | [实现](../features/benchmark/PublicPackPicker.tsx) · [测试](../tests/public-packs.browser.ts) | 切换选择或保留私题，失败后允许重新选择本地文件 |

### 多语言同题、判分与可靠性

| 顺序 | 研发编号 | 用户能做什么 | 实现与测试 | 检查范围 |
|---|---|---|---|---|
| 23 | `v1.9.2-dev.4` | 按材料链接与题号读取 Belebele，行顺序无关 | [实现](../features/benchmark/public-adapter.ts) · [测试](../tests/public-assessment.test.ts) | 16 份文件每份 900 题，共 488 个不同材料组 |
| 24 | `v1.9.2-dev.5` | 流式读取 MMMLU CSV，处理 BOM、引号、跨行字段 | [实现](../features/benchmark/public-adapter.ts) · [测试](../tests/public-assessment.test.ts) | 14 份文件每份 14042 行，字段数漂移时拒绝 |
| 25 | `v1.10.0-dev.1` | 限定已知学科名异常修正范围，缺失字段独立报告 | [实现](../features/benchmark/public-adapter.ts) · [测试](../tests/public-assessment.test.ts) | 仅对对应 SW、YO 文件处理已知后缀，保留其他原值 |
| 26 | `v1.8.2-dev.1` | 同题对齐时排除缺字段与答案标签冲突，单语保留本语言标注 | [实现](../features/benchmark/public-adapter.ts) · [测试](../tests/public-assessment.test.ts) | 日语与拉美西语排除 2 键，剩 14040 个可用键 |
| 27 | `v1.9.2-dev.6` | 固定抽样顺序，优先选择不同材料，避免同篇反复计数 | [实现](../features/benchmark/public-adapter.ts) · [测试](../tests/public-assessment.test.ts) | 打乱文件顺序仍按题键对齐，先取独立材料 |
| 28 | `v1.7.3-dev.4` | 限制每种语言 1 至 100 题，同系列一次选一或两份 | [实现](../features/benchmark/public-adapter.ts) · [测试](../tests/public-store.test.ts) | 越界、跨库、重复选择在解析前拦截，预览后另行启动 |
| 29 | `v1.10.2-dev.1` | 按任务语言生成作答指令与独立速度试题 | [实现](../features/benchmark/public-instructions.ts) · [测试](../tests/public-assessment.test.ts) | 按 Unicode 字符中位长度近似，未宣称等 token 或准确预测耗时 |
| 30 | `v1.8.2-dev.2` | 统一 choice-v1 单选评分，处理全角字母、大小写与截断 | [实现](../lib/agent/benchmark-choice.ts) · [测试](../tests/public-assessment.test.ts) | 多选、长句和截断拒判为正确，不从解释中猜答案 |
| 31 | `v1.10.4-dev.2` | 保存方案前按固定文件重新验证原题、答案和顺序 | [实现](../features/benchmark/public-restore.ts) · [测试](../tests/public-assessment.test.ts) | 篡改题面返回 409，检查题文规范化与摘要一致 |
| 32 | `v1.8.2-dev.3` | 公开题固定按已见材料使用，不支撑个人替换建议 | [实现](../features/benchmark/upgrade-report.ts) · [测试](../tests/public-assessment.test.ts) | 两份实测报告及重判均保持证据不足 |
| 33 | `v1.11.1-dev.3` | 离线审计已装文件，按系列统计共同键及排除项 | [实现](../scripts/check-public-packs.ts) · [测试](../tests/public-store.test.ts) | 两次读取全目录审计输出相同，缺片或损坏可由退出码识别 |

### 决策、旧错与移交

| 顺序 | 研发编号 | 用户能做什么 | 实现与测试 | 检查范围 |
|---|---|---|---|---|
| 34 | `v1.7.0-dev.1` | 可筛选影响决定的来源及同源其他轮次 | [实现](../features/benchmark/DecisionInsights.tsx) · [测试](../tests/decision-insights.test.ts) | 不混入开发题，筛选保持原分母 |
| 35 | `v1.10.0-dev.2` | 按模型侧与失败阶段定位原因，显示等待、缺失与截断 | [实现](../features/benchmark/decision-insights.ts) · [测试](../tests/decision-insights.test.ts) | 同一前置错误避免重复计，未观测值保持缺失 |
| 36 | `v1.11.4-dev.1` | 盲评前隐藏可揭示模型的标签，换位后保留原投票归属 | [实现](../features/benchmark/UpgradeAnswerRows.tsx) · [测试](../tests/decision-insights.browser.ts) | 跳过、投票及揭晓顺序检查，未经同语种评审校准 |
| 37 | `v1.9.2-dev.7` | 旧错分为恢复、退步、稳定、仍失败和未核实，多轮波动按题归并 | [实现](../features/benchmark/decision-insights.ts) · [测试](../tests/decision-insights.test.ts) | 缺失轮次不算翻转，已保存错题不充当新题 |
| 38 | `v1.7.0-dev.2` | 按语言看两边成绩，定位同题不同语言结果分歧 | [实现](../features/benchmark/DecisionInsights.tsx) · [测试](../tests/decision-insights.test.ts) | 打乱顺序、缺失、重复、原答变化和标签漂移均单独处理 |
| 39 | `v1.11.3-dev.1` | LoRA 按语言和材料归因，检查基座、模板和输出预算 | [实现](../features/benchmark/lora-quality.ts) · [测试](../tests/decision-insights-lora.test.ts) | 三组回归测试覆盖漂移、截断与旧错，无新增训练 |
| 40 | `v1.8.2-dev.4` | 防止成绩丢失、原答被改或答案键变化后进入有效比较 | [实现](../features/benchmark/score-and-record-sample.ts) · [测试](../tests/decision-insights.test.ts) | 缺失判分与规则变化标为未核实 |
| 41 | `v1.8.2-dev.5` | 使用历史原答复算判定修订，限定相同材料 | [实现](../features/benchmark/history-application.ts) · [测试](../tests/decision-insights-history.test.ts) | 缺记录拒绝重判，原有快照保持不变 |
| 42 | `v1.9.3-dev.3` | 诊断摘要只保留汇总指标，排除任务、标识及原答 | [实现](../features/benchmark/DecisionInsights.tsx) · [测试](../tests/decision-insights.test.ts) | 下载内容检查，重试与缺测仍可见 |
| 43 | `v1.10.5-dev.3` | 支持摘要、回执、私有档案回读，私有原答可离线重判 | [实现](../features/benchmark/upgrade-portable.ts) · [测试](../tests/public-assessment.test.ts) | 两轮共 6 份导出回读，24 份原答重判零推理 |
| 44 | `v1.9.3-dev.4` | 单独导出不含题文、模型与私题的公开题单 | [实现](../features/benchmark/public-recipe.ts) · [测试](../tests/public-assessment.test.ts) | 禁止自定义网址、重复键、未知文件和额外字段 |
| 45 | `v1.9.2-dev.8` | 从已装版本按原顺序复原题单，保留学科和系列 | [实现](../app/api/benchmarks/public-selection/route.ts) · [测试](../tests/public-assessment.test.ts) | 第二目录复原 6 题，调序和夹带字段各返回 409 |

### 实机容量、工具与失败诊断

| 顺序 | 研发编号 | 用户能做什么 | 实现与测试 | 检查范围 |
|---|---|---|---|---|
| 46 | `v3.8.9-dev.1` | 收据任务覆盖中、英、日，兼容旧中文配方 | [实现](../scripts/local-device-check.mjs) · [测试](../tests/device-language.test.ts) | 短题、混合、干扰对照共 9 种组合重放，保留中文哈希 |
| 47 | `v3.8.9-dev.2` | 前端按语言生成目标与对照命令，保留配方原文，区分按时响应和按时答对 | [实现](../features/benchmark/DeviceGoalPanel.tsx) · [测试](../tests/device-language.browser.ts) | 390 像素视口切换、自测命令、下载配方与预热，禁止跨语种直比 |
| 48 | `v3.8.9-dev.3` | 逐题日志核对语言、输入字节、模型及配方，拒绝混用 | [实现](../features/benchmark/device-receipt.ts) · [测试](../tests/device-language.test.ts) | 错误身份或长度拒绝导入，旧版中文明细仍可读 |
| 49 | `v1.8.0-dev.1` | 纽约和伦敦模拟工单必须澄清 03/04，锁定日期、时区、币种和金额，断线查单 | [实现](../lib/agent/ticket-replay.ts) · [测试](../tests/ticket-replay.test.ts) | 跳过澄清零写入，参数改动被拒，三地草稿互不覆盖，仅结构化模拟 |
| 50 | `v3.8.9-dev.4` | 逐题解释格式错误与金额错误，切换摘要清除上一次私有明细 | [实现](../features/benchmark/DeviceTimeline.tsx) · [测试](../tests/receipt-answer.test.ts) | 日语复测 2 题仅多代码块，2 题同时金额错误，严格得分仍为 0 |

## 实测与可复核边界

### 同一台 M1 Max 32 GiB，两个隔离数据目录

本机 Node 22.22.2。全新临时目录含中文及空格，用本机已有 npm 缓存执行 `npm ci --offline --no-audit --no-fund`，安装 537 个依赖用时 7 秒。无 MLX 的网页启动路径约 3 秒就绪，首次编译页面另计。工作区原有 Next.js 为 15.5.21，锁文件为 15.5.29。两个版本均构建通过，下表记录锁文件环境中的最后一轮。

| MLX 选择题 · 同一组 3 个题键 | Qwen3.5 0.8B 4-bit | Qwen3.5 4B 4-bit |
|---|---:|---:|
| Belebele 日语 | 1/3 | 2/3 |
| 同题简中 | 1/3 | 1/3 |
| MMMLU 日语 | 1/3 | 3/3 |
| 同题拉美西语 | 0/3 | 2/3 |

两套各 3 个原始题键，各有 2 种语言，分别交给 2 款模型。共 24 次正式请求，全部收到并可判分。译本相关，样本很少，公开题有训练暴露风险。两组都保留「证据不足」。这些数字只验证任务流程，不用于同类模型排名、语种强弱或换模建议。

第二个本机目录回读两组摘要、回执与私有档案。24 份原答均能重判，重判调用模型 0 次。独立复原 6 题的 MMMLU 清单，顺序与指纹一致。顺序变化、夹带额外字段、保存前改写题面均被拒绝。此处的指纹只能校验一致性，不能认证操作人或证明独立复现。

### 容量自测需要同时看任务是否完成

Ollama 的 Qwen3.5 0.8B Q8_0，混合收据、在途上限 1、2、4，每档 2 窗，每窗 4 次，时限 5 秒，预热另计。此处模型量化、服务和任务均与上表不同。

| 输入语言 | 按时响应 | 按时且严格正确 | 短题正确且按时 | 长题正确且按时 |
|---|---:|---:|---:|---:|
| 中文 | 24/24 | 12/24 | 12/12 | 0/12 |
| 英语 | 24/24 | 12/24 | 12/12 | 0/12 |
| 日语 | 24/24 | 0/24 | 0/12 | 0/12 |

各窗复用相同四题。长题加入 24 条作废记录，同时改变输入长度和金额干扰，需用干扰对照配方进一步区分。不能从本表推断服务容量上限、其他设备的速度或该模型总体语言能力。

**用另一次小批复测查错。** 每种语言在单在途条件下另留 4 条请求，未并入上表。日语两道短题分别正确提取 110 和 124，但将 JSON 包进 Markdown 代码块。另两题同时返回了错误的负数。前者值得优先测试输出约束，后者需要重新验证长文本的理解与筛选。单独复测的错因不能回填给此前没保存原答的 72 条请求。

### 数据和性能

- 实际读取 30 份固定修订的文件，共 210,988 行。Belebele 共 14,400 行，16 份均能对齐 900 个题键，来自 488 个材料组。MMMLU 共 196,588 行。按 14 份取交集，5 行缺字段涉及 4 个题键，另有 200 个题键的答案标签不一致，余 13,838 个共同键。标签差异可能来自选项或翻译差异，不能自动判定上游标注有误。实际双语对照仅检查所选的两份。
- 用 500 条合成历史记录，统计 30 次预热后本机读取。旧路径读取约 3.29 MB 全库，中位数 15.279 ms，P95 为 20.878 ms。新路径读取首屏 5 条摘要，中位数 0.172 ms，P95 为 0.425 ms。独立进度查询中位数 0.160 ms。两条路径返回数据量不同，数字只反映减少读取范围的收益。首次迁移仍须读取旧库。
- 浏览器内把目录复制至 1,000 条，8 个查询词预热后记录 32 次。搜索函数 P95 约 0.3 ms，加原生选择框重绘和两次动画帧约 17 ms。该合成实验未覆盖完整 React 页面、下载或解析时间。
- 工作区全量 Node 测试 867 项，866 项通过，仓库不存在 `.dockerignore` 对应的条件测试跳过。Python 29 项通过。锁文件构建下运行 21 项页面回归，另有 1 项隔离的工单组件浏览器测试。改动 TypeScript 源码及相关依赖类型检查、变更文件 ESLint 和 Git 差异空白检查通过。未完成整仓分区类型检查与公证发行验收。

## 维护者复查

```bash
npm run doctor:local -- --endpoint http://127.0.0.1:11434/v1
npm run check:public-packs
npm run check:public-packs -- --family mmmlu --all
npm test
node_modules/.bin/tsx --test tests/public-assessment.test.ts tests/public-store.test.ts tests/ticket-replay.test.ts
```

自检要在启动前运行，端口占用会被提示。题库审计只看本地，空目录不能通过，`--all` 要求所选范围的文件齐全。可将 `FIRST_LLM_PUBLIC_PACKS_DIR` 指向已存在的本机目录。更换盘符前先停止使用，保留原件并核对摘要。未提供自动迁移。

在仓库根目录运行以下命令可复查日语混合收据。先把模型名换成已有的本机 Ollama 模型。只在确认推理也在本机时使用 `--local-execution`。文件名不能和旧结果重复。

```bash
node scripts/local-device-check.mjs --model qwen3.5:0.8b --language ja --workload mixed --levels 1,2,4 --requests 4 --windows 2 --local-execution --verify-artifact --out ja.json --save-recipe ja-recipe.json --details ja-private.json --failure-answers
```

打开[设备自测](http://127.0.0.1:3011/benchmarks/device-check)导入摘要，再导入本机明细。带 `--failure-answers` 的私有明细含失败原答，不对外分享。其他操作人拿公开配方复跑时需记录设备、后端、模型制品和测量条件。不能用不同语言配方直接比较两台设备。

**升级与恢复。** 先停服务，整体备份原始数据目录，包括 v1 JSON、v2 SQLite、镜像、初始化标志和答卷日志。在停机状态运行 `node scripts/recover-upgrade-history.mjs --data-dir "/path/to/data"` 只检查镜像。确认主库缺失、镜像校验通过、文件系统支持硬链接后才可追加 `--restore`。主库存在、状态不明或有残留日志时保留现场。镜像在同一块盘上，不能抵御整盘损坏。已测写入进程被终止，未测突然断电。旧版应用看不到 v2 中的新记录。

## 剩下的验收顺序

1. **先验证第二次使用。** 继续开放[设备与复访反馈](./device-feedback.md)。本轮没有新增真实用户机会。沿用至少 5 次经确认的真实换模机会，再看主动复用。重复运行、研究员引导、没有换模需求都不能加入主动复用的分子。按用户与机会分开，保留放弃和未完成。
2. **再看能否换设备。** 先用同一份题单在不同内存的 Mac mini、MacBook、Mac Studio 验证，再覆盖 Windows、Linux、LM Studio 原生服务及 20B–35B 量化 MoE。保留未观测字段和设备实测条件。同一机器不同目录只算单机验证。
3. **补足主观与开放式任务。** 同语言人评、盲评一致性、语言校对与 RTL、独立校准集仍需外部参与。收据和选择题不能覆盖开放式任务。LoRA 本轮验证归因逻辑，仍需同源基座与适配器真机训练回归。工具场景仍是结构化记录模拟，原生调用要单独评测。
4. **最后锁定新候选。** 将同一源码、依赖锁、安装包哈希、干净机器首装、独立操作和回滚记录放在同一候选下。现有包与本次源码不可互相代验。保留原计划中其他需求触发项与外部依赖的验收条件。
