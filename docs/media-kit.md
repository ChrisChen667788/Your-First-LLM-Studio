# First LLM Studio · Media kit / 项目介绍与演示素材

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
| [36 s film](./assets/product-tour/everyday/first-llm-studio.mp4) · [GIF](./assets/product-tour/everyday/first-llm-studio.gif) · [Transcript](./product-film-everyday.md) | Debugging Python and scheduling / 改代码与读通知 | Earlier product film, separate from the runs below. 早期宣传片，题目与下列实测分开。 |
| [Retest](./assets/model-switch/history-replay-zh-CN-light.png) | Did the same mistake recur? / 旧错有没有修好 | Single-task history replay. 候选前后各一次，均未通过。 |
| [Repeat runs](./assets/model-switch/repeat-live-en-dark.png) · [中文](./assets/model-switch/repeat-live-zh-CN-light.png) | Consistency and sample size / 稳定性和材料数量 | MLX, one M1 Max, four synthetic Chinese notices, three rounds each. 两款模型各答对 6/12，缺少独立留出题。 |
| [Deadline](./assets/model-switch/device-budget-en-dark.png) | When correct answers arrive late / 正确回答也会迟到 | Four saved serial Ollama requests. 记录回放，不能推算并发上限。 |
| [Sampling](./assets/model-switch/real-en.png) · [中文](./assets/model-switch/real-zh-CN.png) | Pick subjects before inference / 先看覆盖再跑题 | Ten Japanese MMMLU items, no model call. 预览抽题，没有模型成绩。 |

## A 90-second walkthrough / 90 秒现场演示

1. **0–20 s** · Ask which model should handle a rescheduled meeting. Show the [notices and rules](../examples/model-switch/README.md). 先给出改期通知和期望字段。
2. **20–45 s** · Show the 6/12 tie and the two tasks both models missed three times. 展开原答，说明四份材料重复三轮仍只有四个来源。
3. **45–70 s** · Open the separate retest. Check whether the candidate repaired the past failure. 看上次与本次候选的结果，说明两次都没修好。
4. **70–90 s** · Ask for one new independent notice. Point to [device testing](./device-feedback.md) if someone wants to reproduce the workflow. 用没调试过的新材料决定下一步。

Use the full product name **First LLM Studio**, credit the project and link to the relevant source revision. Keep the device, dataset, model and limits with any performance claim. Share the supplied examples or anonymized results with permission. Never publish someone else's inputs or raw exports.
