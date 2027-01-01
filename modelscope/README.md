---
license: MIT
language:
  - zh
  - en
  - ja
  - ko
tasks:
  - llm-evaluation
tags:
  - local-llm
  - model-comparison
  - multilingual-evaluation
  - regression-testing
  - ollama
  - mlx
---

# First LLM Studio

**新模型值得换吗？拿你每天做的事试一遍。** 在自己的电脑上比较模型、量化和 LoRA，逐题看原答和耗时。保存最在意的错例，下次换模型时先看它有没有改对。这里提供评测工作台源码，仓库不含模型权重。

[English](#english) · [快速开始](#快速开始) · [复查实测](#replay) · [逐题对比](#answers) · [设备性能](#performance) · [LoRA](#lora) · [界面图集](#gallery) · [版本与下载](../CHANGELOG.md#downloads)

**周会只要 12 台样机，候选模型却写成 21 台。** 贴上两份纪要，把数量设为关键要求。两边原句并排显示，确认风险后，先暂停换模判断。

[![在两份会议纪要中核对 12 台和 21 台，标出候选风险](../docs/assets/retest-459/desk/review-zh-CN.gif)](../docs/assets/retest-459/desk/review-zh-CN.mp4)

[高清短片 · 23 秒](../docs/assets/retest-459/desk/review-zh-CN.mp4) · [放大看原句](../docs/assets/retest-459/desk/risk-zh-CN.png) · [跟着操作](../docs/retest-459.md) · 本机界面演示，使用合成答卷，无需重新推理。

[源码预览 `9.459.0-dev.1`](../CHANGELOG.md#downloads) · [36 秒短片](#demo) · [高清截图](#gallery) · [文档导航](../docs/README.md) · [演示素材](../docs/media-kit.md)

| 这次更新 | 可以解决什么问题 |
|---|---|
| [现成回答直接对照](../docs/start-pair-validation.md) | 粘贴两答或打开聊天导出，核对轮次和选段，分别确认使用范围。 |
| [关键错误定位到原句](../docs/fact-pair-validation.md) | 保留编号前导零，检查数量、单位和禁用表述。上下文不足时可标记为无法核实。 |
| [下次只换候选](../docs/repeat-pair-validation.md) | 固定原答和要求，重新判断新答，比较旧错是否减少。 |
| [核对模型实际输入](../docs/resolve-validation.md) | 区分模型改进与材料变化。先看缺哪一步，已有授权能复用时免去重复读档。 |
| [按时答对才算可用](#performance) | 分开看响应成功、答案正确和时限内正确。已有逐题记录可直接试算新时限。 |

**验收范围**　本次仅更新源码。已在开发机完成构建和 99 项路由检查。跨设备独立复现、真人读屏和真实用户再次换模的复访仍待完成。[分发与生产限制](../release-state.json)

<a id="quick-start"></a>
## 快速开始

准备 Git 和 Node.js 22.x（最低 22.13）。请从 ModelScope 克隆整个仓库，保留源码目录结构。首次安装依赖需要网络或本地缓存。

```sh
git clone --depth 1 --branch master https://www.modelscope.cn/haozi667788/First-LLM-Studio.git
cd First-LLM-Studio
npm ci
npm run doctor:local
npm run dev:local
```

1. 启动后先看[离线示例](http://127.0.0.1:3011/benchmarks/upgrade?example=1)，无需下载模型或填写密钥。
2. 在[换模评测](http://127.0.0.1:3011/benchmarks/upgrade)连接本机服务，选择两个配置。从本机导入[中文 JSON 题包](../examples/model-switch/meeting-notices.zh-CN.json)，检查调用次数，再保存方案并开始评测。
3. 想试其他语言，可在公开题库查找 Belebele 或 MMMLU。下载会访问题库源站，私题可以单独保存在本机。
4. 把重要的错例收进同一系列，换候选时复测。报告按场景说明建议替换、保留当前配置或证据不足的理由。

### 第二次换模型，原来的错还在吗？

固定订单号 `PO-0836` 和数量 24 箱。第一份候选把 24 写成 42，换一份候选后重新核对，**未通过项从 1 降至 0**。这组演示只说明样例中的两项要求都通过了。

[![保留原答与要求，查看替换候选前后的未通过项](../docs/assets/retest-459/reuse/zh-CN-result.png)](../docs/retest-459.md)

[看复测过程 · 19 秒](../docs/assets/retest-459/reuse/zh-CN-retest.mp4) · [看两侧实际输入](../docs/assets/retest-459/reuse/zh-CN-input.png) · [用自己的聊天导出复查](../docs/excerpt-validation.md)

<a id="replay"></a>
## 只缺两道题，为什么要补测三道？

[![两边都算出 9 支笔，一边却把货号 0032 写成了 12。补测后可比较的题目从 3 道增至 5 道，仍有一道关键题无法判分。](../docs/assets/stock-replay/replay-zh-CN.gif)](../examples/stock-replay/README.md)

**这份回答，能直接写进库存表吗？** 两份 JSON 都能解析，数量也都对。只有一份保留了正确的货号。上图根据 M1 Max 的实测记录制作。[打开两份原答，复查补测结果](../examples/stock-replay/README.md)，无需下载模型。

一组 6 道库存题，第二个模型答完第 4 题后，我们主动中断了测试。B 的**第 5、6 题**没有答案，**第 3 题**有响应却无法判分。我们把第 3 题也加入补测，并要求 B 必须答对。

[![真实界面回放。先打开中断报告，选中缺答题，再加选格式错误，导入补测结果后核对关键题。](../docs/assets/stock-replay/workflow-zh-CN.gif)](../examples/stock-replay/README.md)

两边各跑这 3 道题，保留初测原答。**可比较的题目从 3/6 增至 5/6**。这 5 道题里，A 答对 0 道，B 答对 2 道。B 的第 3 题再次出现格式错误，换模结论仍是**证据不足**。

[直达库存报告](http://127.0.0.1:3011/benchmarks/device-check#inventory) · [核对模型配置](../docs/stock-identity.md) · [用随库文件回放](../examples/stock-replay/README.md) · [中断实机图](../docs/assets/stock-replay/live-zh-CN-stop.png) · [补测后实机图](../docs/assets/stock-replay/live-zh-CN-after.png) · [独立完整运行](../docs/assets/stock-replay/live-zh-CN-full.png)

### 带着自己的问题来试

| 你想弄清什么 | 可以怎么查 |
|---|---|
| 我已有其他工具的答卷，还要重新跑模型吗？ | [分开保存题目与本地答案](../docs/portable-validation.md)，导入答卷，对照个人规则与严格格式，先看哪些题需要补测。 |
| 总分没变，原来答对的题有没有变错？ | [导入一份期望和两份 JSONL 答卷](../docs/dual-batch.md)，从新增失败回到原行。 |
| 一个关键错误能改变决定吗？ | [选中必须答对的题](../docs/dual-decision.md)，试着移除一题，看结论是否变化。 |
| 模型选对工具、填对参数了吗？ | [打开已保存的回包](../docs/tool-expectation.md)，在本机核对调用计划和参数，全程不执行工具。 |
| 上次建议换，这次为什么建议留？ | [用两套规则复查两次决定](../docs/decision-return.md)，分清答案变化和评分标准变化。 |

### 周会改期，值得多等 149 毫秒吗？

[![群聊里周会从周三改到周四。Qwen3.5 0.8B 沿用旧时间，4B 给出正确的周四上午十点，多用 149 毫秒。](../docs/assets/model-switch/meeting-zh-CN.png)](../features/benchmark/offline-pairs.json)

如果回答会直接写进日历，周三和周四的差别比速度重要。这是 M1 Max 上一条真实回答的离线回放。两套配置的聊天模板也不同，换成自己的通知再试一组，才能判断要不要换。

[查看原题与原答](../features/benchmark/offline-pairs.json) · [下载四道会议题](../examples/model-switch/README.md)

<a id="demo"></a>
### 36 秒演示 · 修复代码和整理日程

<p align="center">
  <a href="https://raw.githubusercontent.com/ChrisChen667788/Your-First-LLM-Studio/main/docs/assets/product-tour/everyday/first-llm-studio.mp4">
    <img src="../docs/assets/product-tour/everyday/first-llm-studio.gif" width="800" alt="两款模型分别修复 Python 报错、读取会议改期通知，点击播放 36 秒短片">
  </a>
</p>

[播放短片](https://raw.githubusercontent.com/ChrisChen667788/Your-First-LLM-Studio/main/docs/assets/product-tour/everyday/first-llm-studio.mp4) · [字幕与十二份原答](../docs/product-film-everyday.md) · [自己跑一次复测](../docs/model-switch-walkthrough.md)

## 同一条任务，两个答案

<a id="answers"></a>

### 先看能不能直接换

给自动记账工具两张收据，金额分别为 32 元和 27 元，要求只返回一个数字字段。0.6B 把算式放进了代码块，4B 返回了可直接读取的 `59`。在这组三道必过题里，0.6B 配置通过 0/3，4B 配置通过 3/3，换上同基座 LoRA 后仍是 0/3。两款基座的量化也不同，结论限于这批题和对应配置。

| [换模型 · 哪一题支持换用](../docs/assets/verified-goals-2026-12-13/verified-model.png) | [换 LoRA · 哪个错误还在](../docs/assets/verified-goals-2026-12-13/verified-lora.png) |
|---|---|
| ![两款模型的报告和决定性样本](../docs/assets/verified-goals-2026-12-13/verified-model.png) | ![同基座挂载适配器后仍有关键题失败](../docs/assets/verified-goals-2026-12-13/verified-lora.png) |

[查看三题的规则与配置](../docs/development-updates-2026-12-13-followup.md)

### 补齐一个字段，要多等多久？

从交接记录提取档案室编号，要求同时返回编号 `answer` 和原句 `quote`。在 M1 Max 32 GiB 上用 MLX 运行 Qwen3.5 的两套 4-bit 配置，结果如下。

| 配置 | 第 3 题原答 | 整题耗时 | 四个变体严格通过 |
|---|---|---:|---:|
| 0.8B | 找到原句，漏了编号字段 | 657 ms | 0/4 |
| 4B | 编号和原句都齐全 | 3,394 ms | 1/4 |

[![同一份交接记录的原文、两份 JSON 原答、字段差异与收录错例入口](../docs/assets/local-evaluation-2026-12-26/case-3-zh.png)](../docs/assets/local-evaluation-2026-12-26/case-3-zh.png)

**第 4 题更能说明风险。** 删掉档案室编号，两边都抄了器材室的编号。此时正确动作是返回空值。把这道题存成必过项，下次先查新模型会不会编造答案。

四个变体来自同一份资料。报告会把已见材料、新私题和公开题分开列出。这次还缺三份独立材料，按每份一题、两套配置各跑一次计算，需要再调用 **6 次**。

| [第 4 题，两个模型都取错了编号](../docs/assets/local-evaluation-2026-12-26/case-4-zh.png) | [结果报告，缺哪些题、还要跑几次](../docs/assets/local-evaluation-2026-12-26/decision-zh.png) |
|---|---|
| ![目标字段不存在时的错误原答](../docs/assets/local-evaluation-2026-12-26/case-4-zh.png) | ![分列已见题、新材料与补测成本](../docs/assets/local-evaluation-2026-12-26/decision-zh.png) |

[查看这组实测的 10 张原图、运行设置与复测步骤](../docs/local-evaluation-2026-12-26.md)

### 新模型还会犯上次的错吗？

另取四条中文通知，各跑三轮。两款模型都答对 **6/12**，也都连续三次错在相同的两题上。重复运行能检查答案是否稳定，独立材料仍只有四份。这组没有留出新题，结论为**证据不足**。

[![四条通知逐题查看三轮结果，找出稳定错误与偶发失误](../docs/assets/model-switch/repeat-live-zh-CN-light.png)](../docs/model-switch-walkthrough.md)

在另一次单轮比较中，把“周二改到周四”收进旧错。同一项目、题包系列和场景再次比较时，启用的旧错会随题单复测。图里候选上次 **0/1**，本次仍是 **0/1**。打开原答就能核对那次改期。

[![旧错复测显示上次与本次均未通过，可回到上一份报告检查原答](../docs/assets/model-switch/history-replay-zh-CN-light.png)](../docs/model-switch-walkthrough.md)

### 写作、翻译和代码，先把模型名藏起来

对照匿名原答，先核事实，再选更适合的表达。完成评审后可主动揭晓模型。这段实机回放里，先检查 Python 空列表会不会报错，再看两份群聊摘要有没有把日程记错。

[![匿名比较实机动图，先核对代码，再查看日程回答](../docs/assets/product-tour/everyday/review.gif)](../docs/product-film-everyday.md)

短片和这段盲评使用另一组 Qwen3 0.6B 和 4B 实测。六项任务各跑一轮，保留了 12 份原答，录制时没有投票。[查看六道题、字幕与原答](../docs/product-film-everyday.md)

<a id="performance"></a>
## 这台电脑能同时处理多少请求？

### 四次都返回，5 秒内能用几次？

**M1 Max · 32 GiB · Ollama 0.31.1 · Qwen3.5 0.8B Q8_0**。取最后一张收据的实付金额，忽略作废记录。复测时第一题赶上了时限，两道长题仍未通过严格判分。

| 同机实测 | 请求成功 | 答对 | 5 秒内答对 | 首段正文 P50 | 全程 P50 |
|---|---:|---:|---:|---:|---:|
| A | 4/4 | 2/4 | **1/4** | 3.262 秒 | 4.625 秒 |
| B | 4/4 | 2/4 | **2/4** | 3.005 秒 | 4.197 秒 |

![将 A 的时限放宽到 30 秒试算，只有 2 题能按时答对](../docs/assets/retest-459/device/deadline-zh-CN.png)

用首轮计时试算 30 秒，也只能多通过一题。两轮均因首窗未全部按时答对而停在并发 1，内存压力峰值均为警告，预热单列。样本不足以判断并发容量或提速幅度。

[下载两轮实测和复现配方](../examples/device-459/README.md) · [定位等待阶段](../docs/assets/retest-459/device/latency-zh-CN.png) · [为什么不比较容量](../docs/assets/retest-459/device/compare-zh-CN.png)

### 历史并发实测，任务独立统计

**144 次都按时答对，为什么交互任务先试 2 路？** 在 M1 Max 32 GiB 上，Ollama 运行 `qwen3:0.6b` Q4_K_M。事先要求每题 5 秒内答对、每个窗口至少折合 80 项/分钟、首字等待中位数不超过 250 ms。

| 在途上限 | 两轮按时答对合计 | A / B 有效任务数每分钟 | 两轮最慢窗口的首字 P50 |
|---|---:|---:|---:|
| 1 | 48/48 | 269.4 / 285.6 | 166 ms |
| **2** | **48/48** | **459.8 / 488.6** | **151 ms** |
| 4 | 48/48 | 609.1 / 598.7 | 266 ms，超标 |

[![两轮设备自测对照，分别核对吞吐、首字等待和达标档位](../docs/assets/verified-goals-2026-12-13/goals-ab.png)](../docs/development-updates-2026-12-13-followup.md)

4 路完成的任务更多，但第二轮第 3 个窗口的首字 P50 达到 265.521 ms。交互场景先试两轮都达标的 2 路。批量处理可先设定更宽松的等待目标再测。每档每轮 3 窗，每窗重复同一组 8 张短收据。这里测的是客户端在途请求，无法据此推断长期容量或其他机器的表现。

**在自己电脑上复核**　保存 [A 记录](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio/resolve/master/docs/assets/verified-goals-2026-12-13/load-a.json) 和 [B 记录](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio/resolve/master/docs/assets/verified-goals-2026-12-13/load-b.json)，启动后在[设备与并发测试](http://127.0.0.1:3011/benchmarks/device-check)依次导入，无需重新推理。[配置步骤](../docs/device-feedback.md) · [逐窗数据](../docs/assets/verified-goals-2026-12-13/goal-b.png)

<details>
<summary>展开另一组 96 次实测，查看固定并发与按速率投递的区别</summary>

同机 Ollama `qwen3:0.6b` 的另一轮测试分别限制 1、2、4 个请求在途，再按每秒 2 项投递。四档各 24 次计时请求。前者测排满任务时的处理速度，后者检查任务按时到来后需要排队多久。

[![三档固定在途和一档定时到达共 96 次请求的完成与等待](../docs/assets/local-check-2026-12-13/device-check.png)](../docs/development-updates-2026-12-13.md)

</details>

### 答对了，也可能赶不上

另一次 Ollama 串行测试中，四条都答对。把保存的计时记录按 **300 ms** 回放，按时答对变成 **0/4**。希望至少三条赶上，这四条记录需要 **352 ms**。试算不会改写原始成绩。

[![同一组实际计时，原时限 5 秒和试算时限 300 毫秒的差别](../docs/assets/model-switch/device-budget-en-dark.png)](../docs/model-switch-walkthrough.md#deadline)

| [首字、整题与冷加载分开看](../docs/assets/local-evaluation-2026-12-26/timing-en.png) | [失败的请求也计入等待](../docs/assets/decision-2026-12-13/failed-wait.png) |
|---|---|
| ![两款 MLX 模型耗时与分配器内存峰值](../docs/assets/local-evaluation-2026-12-26/timing-en.png) | ![三题有答案且全对，一题失败，计划通过 3/4](../docs/assets/decision-2026-12-13/failed-wait.png) |

右图来自另一组退款题。三次成功耗时共 617 ms，另一次失败耗时 113 ms。报告保留全部 **730 ms** 等待，能打分的题是 3/3，按计划则是 3/4。[查看失败与恢复过程](../docs/decision-report-2026-12-13.md)

### 历史金额提取复测，与本次作废记录题分开统计

同一台 Mac 改用 Ollama 的 `qwen3.5:0.8b` Q8_0，1 路和 2 路各跑两次。每次每档 2 窗 × 4 条，两个档位各 **16/16** 在 5 秒内正确提取金额。每窗只有四次请求，P95 和 P99 留空。下图是尚未发行的开发界面，与上面的 144 次测试分开统计。

![同机复跑按每次 8/8 和每档合计 16/16 展示，缺少逐题记录时不推断错题](../docs/assets/model-switch/ollama-recheck-zh-CN.png)

<a id="lora"></a>
## LoRA 学会了格式，金额算对了吗？

订单支付 86 元，退款 16 元。基座和挂载 LoRA 后的模型都返回了 `{"amount":69}`。JSON 格式全部通过，退款题仍差 1 元。

[![Qwen3 0.6B 基座和同基座 LoRA 的原答，格式均为 4/4，金额均为 3/4](../docs/assets/decision-2026-12-13/lora-value.png)](../docs/decision-report-2026-12-13.md)

| 同四题的两组比较 | 严格通过 | 每侧四次请求耗时合计 |
|---|---|---|
| 0.6B → 同基座 LoRA | 3/4 → 3/4 | 736 → 506 ms |
| 0.6B → 4B | 3/4 → 4/4 | 565 → 1,564 ms |

4B 改对了退款题，等待也增加了。按预先设置的换用条件，这组报告建议保留当前配置。[复核原答与计时](../docs/decision-report-2026-12-13.md) · [另一次挂载、卸载与三种种子的对照](../docs/local-evaluation-2026-12-26.md)

**从训练曲线追到答题结果**　在 Apple Silicon 上可用 MLX 训练轻量 LoRA，检查训练与验证损失，挑选检查点，再把适配器放回实际任务复测。下图是独立的 Qwen3 4B 4-bit 历史训练，共 816 步，第 800 步验证损失最低，为 0.066。

[![Qwen3 4B 历史 LoRA 训练曲线和检查点标记](../docs/assets/screenshots/fine-tune-qwen4b-lora-chart.png)](../docs/release-evidence/finetune-qwen4b-lora-2026-07-01/README.md)

## 用你的语言出题

界面提供简体中文、繁體中文、English、日本語、한국어。自己的工作样本可以本地导入。也可按语言查找 Belebele、MMMLU，下载需要的文件，先看学科、来源和调用预算。

[![从本机日语 MMMLU 文件均衡抽出 10 题，覆盖 10 个学科](../docs/assets/model-switch/real-zh-CN.png)](../docs/model-switch-walkthrough.md#sampling)

上图是日语 MMMLU 的十题预览。另一次从 14,041 条合格记录抽取 100 题，覆盖 57 个学科。这里检查的是抽样覆盖，未给模型打分。[中英文各五题的调用预算](../docs/assets/local-evaluation-2026-12-26/catalog-en.png)

**重算和抽题有多快？**　在本机合成测试中，800 组配对调整权重的中位耗时从 55.10 ms 降至 4.06 ms，从 14,041 行抽取 100 题从 17.60 ms 降至 6.33 ms。两项均只计本地计算，模型推理时间另算。 [抽样与判分性能记录](../docs/continuation-50-r31-r80-2026-12-27.md)

**历史 MATH-500 记录**　一份 0.6B 答卷答对 160/500，准确率 32%。Math-Verify 重放与当时的判分结果 500/500 一致。这份历史记录缺少配对验证所需的完整信息，无法单独判断新模型的提升。

[![MATH-500 历史答卷按学科和难度分层，查看判分重放与延迟](../docs/assets/screenshots/math500-reproducibility-performance.png)](../docs/decision-report-2026-12-13.md)

## 本地模型与 API

| 已有环境 | 使用方式 |
|---|---|
| Ollama 或 LM Studio | 先启动服务，再从换模评测连接。先确认模型能返回可见文字，再运行整份题单。 |
| Apple Silicon 与 MLX | [启动网关](../CONTRIBUTING.md#optional-mlx-gateway-on-apple-silicon)。内置两款 Qwen3.5 4-bit 预设，还可发现已安装的兼容权重及挂载的适配器。 |
| GGUF 或其他本机服务 | 先用对应引擎加载模型。llama.cpp、LocalAI、vLLM、SGLang 等需实际核对本机模型目录与流式回答。 |
| 已有云端账号 | 7 家服务商、8 个预设。OpenAI Codex 和 GPT、Claude、DeepSeek、MiniMax、Kimi、GLM、Qwen。可用性取决于账号和功能入口。 |

**换模评测仅接受本地目标。** 本机服务也可能转发请求，导入私题前请检查服务设置。远端对话和常规评测可能发送内容并产生费用。[完整接入指南与实测范围](../docs/benchmark-lane-comparison.md)

**大模型和 MoE**　先确认权重与缓存能否同时装入内存，再核对实际上下文、响应模型和截断情况。20B–35B MoE 不能只按激活参数估算内存。上面的 Mac 实测不能预测其他设备的表现。

<a id="gallery"></a>
## 八个工作区实机图集

从模型管理检查权重，在并排对比中选定候选，再把重要任务保存到换模评测。需要复盘时，从实验记录回看设置与原答。

以下为 2026 年 10 月本地隔离环境的历史界面，展示入口与操作布局。点击标题查看 1920 × 1200 原图。[抓图说明](../docs/assets/product-tour/2026-10-06/manifest.json)

| [模型管理 · 诊断安装与硬件条件](../docs/assets/product-tour/2026-10-06/models.png) | [并排对比 · 用同一提示词筛选候选](../docs/assets/product-tour/2026-10-06/compare.png) |
|---|---|
| ![模型管理 · 诊断安装与硬件条件](../docs/assets/product-tour/2026-10-06/models.png) | ![并排对比 · 用同一提示词筛选候选](../docs/assets/product-tour/2026-10-06/compare.png) |

| [对话 · 体验日常问答和工具调用](../docs/assets/product-tour/2026-10-06/agent.png) | [评测 · 固定题单和判分规则](../docs/assets/product-tour/2026-10-06/benchmarks.png) |
|---|---|
| ![对话 · 体验日常问答和工具调用](../docs/assets/product-tour/2026-10-06/agent.png) | ![评测 · 固定题单和判分规则](../docs/assets/product-tour/2026-10-06/benchmarks.png) |

| [微调 · 配置 MLX 训练与检查点](../docs/assets/product-tour/2026-10-06/fine-tune.png) | [知识检索 · 核对回答引用了哪段资料](../docs/assets/product-tour/2026-10-06/retrieval.png) |
|---|---|
| ![微调 · 配置 MLX 训练与检查点](../docs/assets/product-tour/2026-10-06/fine-tune.png) | ![知识检索 · 核对回答引用了哪段资料](../docs/assets/product-tour/2026-10-06/retrieval.png) |

| [实验记录 · 回看每次测试的配置](../docs/assets/product-tour/2026-10-06/experiments.png) | [系统管理 · 检查服务状态与配置](../docs/assets/product-tour/2026-10-06/admin.png) |
|---|---|
| ![实验记录 · 回看每次测试的配置](../docs/assets/product-tour/2026-10-06/experiments.png) | ![系统管理 · 检查服务状态与配置](../docs/assets/product-tour/2026-10-06/admin.png) |

更多历史实测　[96 次短收据负载](../docs/development-updates-2026-12-13.md) · [运行时性能](../docs/assets/screenshots/runtime-fabric-live-performance.png) · [Ollama 服务检查](../docs/assets/screenshots/local-server-live-acceptance.png) · [复现条件与限制](../docs/release-evidence/v3.1.4-high-resolution-live-machine-capture-2026-08-30.md)

## English

[Watch the 23-second review](../docs/assets/retest-459/desk/review-en.mp4) · [Check the two local runs](../examples/device-459/README.md) · [Explore the new workflow](../docs/retest-459.md)

First LLM Studio helps you decide whether to switch local models. Clone the source above and run the three npm commands with Node 22.13+ in the 22.x series. Explore the [offline example](http://127.0.0.1:3011/benchmarks/upgrade?example=1) or import the [English worksheet](../examples/model-switch/meeting-notices.en.json). Check failed tasks again when the next model arrives. [Replay the two-model inventory run](../examples/stock-replay/README.md) using the bundled files. This repository ships software without model weights.

## Local models and APIs

| What you have | Where to start |
|---|---|
| Ollama, LM Studio or MLX | Connect a local service or start the Apple Silicon gateway. Upgrade comparisons use local targets. Check the server's forwarding policy. |
| A provider account | 8 presets across 7 providers. OpenAI Codex and GPT, Claude, DeepSeek, MiniMax, Kimi, GLM and Qwen. Remote features may send data and incur charges. |

[Runtime matrix](../docs/benchmark-lane-comparison.md) · [Device feedback / 设备复测](../docs/device-feedback.md) · [Privacy / 隐私](../SECURITY.md) · [GitHub Releases](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases)

这里的 `master` 保留 ModelScope 站内文档与下载地址，`main` 对应上游源码。旧版 Mac 预览包不含最新的换模功能。设备复测与第二次换模体验欢迎在本平台反馈区或 [GitHub #19](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/19) 分享，请去掉原题、原答、密钥和个人路径。
