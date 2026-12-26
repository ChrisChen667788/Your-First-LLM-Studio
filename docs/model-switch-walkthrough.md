# Two models, the same two mistakes / 两款模型，错在同样两道题

[Get the four tasks / 下载题包](../examples/model-switch/README.md) · [Run locally / 本地运行](../README.md#quick-start) · [中文实测](#中文实测) · [Setup / 模型接入](./benchmark-lane-comparison.md)

**Should I replace a 0.8B model with a 4B model for scheduling?** On this run we had insufficient evidence. Increasing model size did not fix the two failed tasks. Both models returned the correct value on two other tasks in every round.

## What happened in 24 calls

One M1 Max with 32 GiB, MLX, Qwen3.5 0.8B and 4B at 4-bit, 4,096 tokens of context, standard thinking mode and a 96-token output cap. Each model received the same four synthetic Chinese notices three times. A pass required the requested JSON value.

| Notice | Expected field | 0.8B | 4B |
|---|---|---:|---:|
| Move the weekly meeting from Tuesday to Thursday | `"周四"` | 0/3 | 0/3 |
| Cancel with no replacement date | `null` | 3/3 | 3/3 |
| Keep Monday despite a separate product meeting on Wednesday | `"周一"` | 0/3 | 0/3 |
| Use the last correction, Saturday | `"周六"` | 3/3 | 3/3 |

![Repeated MLX run. Both models passed two of four tasks every round.](./assets/model-switch/repeat-live-en-dark.png)

Three repetitions let us see whether the answer varied. They still came from four sources. We used zero holdout for this demonstration. The current policy asked for three more scorable independent sources. Supply fresh notices that were never used to adjust the prompt. The included English translation shares the same sources.

## 中文实测

同一份改期通知，0.8B 和 4B 连续三轮都未通过。三次复测能揭示错误是否反复出现，可用的独立材料仍只有四份。两款模型都答对了 6/12，没有据此推荐换模。

![三轮复测中，两款模型各有两道题每轮都答对](./assets/model-switch/repeat-live-zh-CN-light.png)

**第二次换模时怎么用？** 在单轮对照中打开改期题，写下「必须提取最终确认日期」，将它收进旧错。下次选择只复测旧错，核对今天的回答，再与上次候选的记录比较。最后把还没用过的新通知单独跑一组。

The screenshot below replays a **separate one-round comparison** and its retest. The candidate scored 0/1 on both occasions. This view checks whether the old failure persists. It contributes no fresh holdout evidence. [Original answers and run settings](./continuation-30-2026-12-27.md)

![另一次单轮历史回放。候选在前后两次都没能正确返回改期后的日期。](./assets/model-switch/history-replay-zh-CN-light.png)

<a id="deadline"></a>
## Correct, but late / 答对了，来得及吗？

A separate Ollama receipt-extraction run recorded four correct requests, one at a time. Replaying the saved timing data involves no model calls. A 300 ms deadline admits zero, while the first whole millisecond that admits three is 352 ms. The original run allowed 5,000 ms. These four observations cannot establish a concurrency limit.

另一组 Ollama 实付金额提取任务中，四条都答对了。按计划发出时间算到完整回答结束，限时 300 毫秒则都迟到。把目标设为 75%，这份记录需要至少 352 毫秒。试算保留原结果。[在你的设备上测试](./device-feedback.md)

![Deadline replay of four saved requests, three on time at 352 ms](./assets/model-switch/device-budget-en-dark.png)

<a id="sampling"></a>
## Find tests in your language / 按语言找题

In **Find public tests**, choose a language and download each file you want. For MMMLU, preview a balanced draw before using the installed tests. The image shows 10 tasks from 10 subjects. A separate 100-task check on the cached Japanese file covered all 57 subjects. This verified sampling and ordering only. No model answered those 100 questions.

在公开题库里先按语言和学科查找，逐份下载。预览时看题量、独立来源和学科覆盖。下图是 10 题的界面。另一次 100 题抽样覆盖了 57 门学科，沿用旧预览却修改种子时，应用要求重新预览。这里检验了抽样与顺序，没有给模型打分。

![日语 MMMLU 十题抽样，中文界面](./assets/model-switch/real-zh-CN.png)

[English view](./assets/model-switch/real-en.png) · [Measurement notes / 测量口径](./continuation-50-r31-r80-2026-12-27.md) · [Share an anonymous result / 提交脱敏结果](./device-feedback.md)
