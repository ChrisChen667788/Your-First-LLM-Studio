# First LLM Studio · Media kit / 项目介绍与演示素材

[9.459 · 新版实机图解 / New walkthrough](./retest-459.md) · [周会纪要 / Meeting notes](./assets/retest-459/desk/review-en.mp4) · [二次换模 / Retest](./assets/retest-459/reuse/zh-CN-retest.mp4) · [收据测试 / Local run files](../examples/device-459/README.md)

[Try the sample / 试用题包](../examples/model-switch/README.md) · [Local results / 实测方法](./model-switch-walkthrough.md) · [Community tests / 社区复测计划](./community-testing.md) · [Version guide / 选择版本](../CHANGELOG.md#downloads)

## Short description / 一句话

Compare local models on your tasks. Find the failures that matter and retest them next time you switch.

用自己的任务比较本地模型。看清哪些错题影响选择，下次换模型时再测一遍。

## Product introduction / 项目简介

First LLM Studio helps individuals and small teams compare models, quantizations and MLX LoRA adapters on their own hardware. Run two configurations on the same inputs, inspect original answers and waiting time, and save failures for the next evaluation. A report separates old mistakes from fresh evidence and explains when more examples are needed.

First LLM Studio 面向个人开发者和小型工作室。用同一批任务比较模型、量化或 MLX LoRA，逐题核对回答与耗时。保留上次的错题，下次先看它有没有修好，再用没见过的材料判断是否值得替换。

## Demo materials / 演示素材

| Asset | Use it to show | Caption to keep |
|---|---|---|
| [Result animation](./assets/stock-replay/replay-en.gif) · [中文结果示意](./assets/stock-replay/replay-zh-CN.gif) | Check values inside valid JSON / 检查格式正确但内容出错的回答 | Illustration based on six public tasks, 2026-12-28. 依据实测制作的示意图。 |
| [UI sequence](./assets/stock-replay/workflow-en.gif) · [中文界面演示](./assets/stock-replay/workflow-zh-CN.gif) | Recover a run and review a required task / 补测与关键题复查 | Captioned UI captures, 2026-12-29. 画面为本机回放，帧间隔不代表推理耗时。 |
| [Original screenshots and reports / 原图和报告](../examples/stock-replay/README.md) | Reproduce the decision from the files / 用随库文件核对结论 | M1 Max 32 GiB, two different model configurations. 5/6 是可比较的题数，B 在其中答对 2 道。 |
| [36 s film](./assets/product-tour/everyday/first-llm-studio.mp4) · [GIF](./assets/product-tour/everyday/first-llm-studio.gif) · [Transcript](./product-film-everyday.md) | Debugging Python and scheduling / 改代码与读通知 | Earlier product film, separate from the runs below. 早期宣传片，题目与下列实测分开。 |
| [Retest](./assets/model-switch/history-replay-zh-CN-light.png) | Did the same mistake recur? / 旧错有没有修好 | Single-task history replay. 候选前后各一次，均未通过。 |
| [Repeat runs](./assets/model-switch/repeat-live-en-dark.png) · [中文](./assets/model-switch/repeat-live-zh-CN-light.png) | Consistency and sample size / 稳定性和材料数量 | MLX, one M1 Max, four synthetic Chinese notices, three rounds each. 两款模型各答对 6/12，缺少独立留出题。 |
| [Deadline](./assets/model-switch/device-budget-en-dark.png) | When correct answers arrive late / 正确回答也会迟到 | Four saved serial Ollama requests. 记录回放，不能推算并发上限。 |
| [Sampling](./assets/model-switch/real-en.png) · [中文](./assets/model-switch/real-zh-CN.png) | Pick subjects before inference / 先看覆盖再跑题 | Ten Japanese MMMLU items, no model call. 预览抽题，没有模型成绩。 |

## Screenshots and results / 实机图与原始记录

| Show / 画面 | What happened / 结果 | Check before sharing / 引用范围 |
|---|---|---|
| [Meeting time](./assets/model-switch/meeting-en.png) · [群聊改期](./assets/model-switch/meeting-zh-CN.png) | Qwen3.5 4B got Thursday right in 1,279 ms. 0.8B 用了 1,130 ms，仍选了周三。 | [One saved MLX answer per configuration](../features/benchmark/offline-pairs.json). 同一台 Mac，聊天模板也有差异。 |
| [Original answers](./assets/local-evaluation-2026-12-26/answers-en.png) · [漏填字段](./assets/local-evaluation-2026-12-26/case-3-zh.png) | The larger model recovered the field but took 2.737 seconds longer. 大模型补齐了字段，四个变体也只通过一题。 | [Originals and settings / 原图和设置](./local-evaluation-2026-12-26.md). Four variants share one source. 四题来自同一份材料。 |
| [Device comparison / 并发对照](./assets/verified-goals-2026-12-13/goals-ab.png) | All 144 responses met the five-second deadline. 4 路有一窗首字等待中位数超过 250 ms。 | [Run A](./assets/verified-goals-2026-12-13/load-a.json) · [Run B](./assets/verified-goals-2026-12-13/load-b.json). M1 Max 32 GiB, Ollama Qwen3 0.6B Q4_K_M. 短收据重复测试。 |
| [Same-device reruns / 同机复测](./assets/model-switch/ollama-recheck-zh-CN.png) | Two 16-request runs, all correct within five seconds. 1 路和 2 路每档每轮各 2 窗，每窗 4 条。 | Development preview, M1 Max 32 GiB, Ollama Qwen3.5 0.8B Q8_0. 开发预览，未统计 P95 或 P99。 |
| [LoRA / 退款金额](./assets/decision-2026-12-13/lora-value.png) | Both configurations returned valid JSON with the wrong amount. 挂载前后都把 70 元算成了 69 元。 | [Qwen3 0.6B, four tasks / 四题原始报告](./decision-report-2026-12-13.md). The [4B training chart / 4B 训练曲线](./assets/screenshots/fine-tune-qwen4b-lora-chart.png) is a separate run. |
| [Eight workspaces / 八个工作区](../README.zh-CN.md#gallery) | Full-size views of model setup, comparison, evaluation and training. 从模型管理到实验记录的操作布局。 | [October 2026 archive / 历史抓图说明](./assets/product-tour/2026-10-06/manifest.json). Captured in an isolated workspace. 不用于证明当前版本性能。 |

## A 90-second walkthrough / 90 秒现场演示

1. **0–20 s** · Ask which model should handle a rescheduled meeting. Show the [notices and rules](../examples/model-switch/README.md). 先给出改期通知和期望字段。
2. **20–45 s** · Show the 6/12 tie and the two tasks both models missed three times. 展开原答，说明四份材料重复三轮仍只有四个来源。
3. **45–70 s** · Open the separate retest. Check whether the candidate repaired the past failure. 看上次与本次候选的结果，说明两次都没修好。
4. **70–90 s** · Ask for one new independent notice. Point to [device testing](./device-feedback.md) if someone wants to reproduce the workflow. 用没调试过的新材料决定下一步。

Use the full product name **First LLM Studio**, credit the project and link to the relevant source revision. Keep the device, dataset, model and limits with any performance claim. Share the supplied examples or anonymized results with permission. Never publish someone else's inputs or raw exports.
