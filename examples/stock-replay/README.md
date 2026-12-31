# Replay an interrupted model comparison · 复查一次中断的换模测试

[中文步骤](#zh) · [English steps](#en) · [Startup / 启动](../../README.md#quick-start) · [Test inputs / 题目与期望值](../../features/benchmark/inventory.ts)

| Files in `examples/stock-replay/` | How to use them / 用途 |
|---|---|
| [inventory-stopped.json](./inventory-stopped.json) | Open first. The second configuration stopped after task 4. 先打开这份初测，B 在第 4 题后中断。 |
| [inventory-retry.json](./inventory-retry.json) | Compare with the file above. Both sides retried tasks 3, 5 and 6. 用于对照上面的初测，两边都补测了第 3、5、6 题。 |
| [inventory-complete.json](./inventory-complete.json) | A separate full run. Open it on its own. 独立完整运行，单独打开，不能与上面的补测配对。 |

<a id="en"></a>
## Reproduce the verdict without running a model

The three reports are included in your checkout. Keep the original bytes. Reformatting the first file or changing its line endings breaks the link to its retry.

1. [Start the app](../../README.md#quick-start). [Open inventory reports](http://127.0.0.1:3011/benchmarks/device-check#inventory) to jump to step 2 and choose the first file. For the manual route, in [Device check](http://127.0.0.1:3011/benchmarks/device-check), expand **Local concurrency · Review latency and answers** → **Check model output against your JSON** → **Compare local JSONL files**.
2. If navigating manually, check **Compare two outputs against one reference**, then expand **Run inventory tasks on two local models**. Use **Open inventory report** to select `inventory-stopped.json`. You should see 10 of 12 records. Two are missing and one response cannot be scored.
3. Expand **Compare a retry** and choose `inventory-retry.json`. In **Review fields and required tasks**, check task **3**. No generation command is needed for this replay.
4. Compare the two verdicts below. To try the independent check, open `inventory-complete.json` as a **new** inventory report and select task 3 again. Opening a new report clears the previous retry and required tasks.

[Interrupted run](../../docs/assets/stock-replay/live-en-stop.png) · [After retry](../../docs/assets/stock-replay/live-en-after.png) · [Full run](../../docs/assets/stock-replay/live-en-full.png) · [Four screens with captions](../../docs/assets/stock-replay/workflow-en.gif)

**What changed?** Task 1 asked for the SKU and remaining units after returning three of twelve pens. A returned `{"sku":"12","units":9}` and B returned `{"sku":"0032","units":9}`. Whitespace is normalized here. Only B preserved the SKU. On task 6, B returned 15 and A returned 18 after the retry. Task 3 still had no scorable answer from B. Check each field before using a model to update a record.

<a id="zh"></a>
## 无需模型，按原始文件复查

三个文件已随源码提供。保留文件的原始字节，重新排版或改变换行符会让初测与补测无法配对。

1. [启动应用](../../README.zh-CN.md#快速开始)，[直达库存报告](http://127.0.0.1:3011/benchmarks/device-check#inventory)后可直接选择初测文件。也可手动打开[设备检查](http://127.0.0.1:3011/benchmarks/device-check)，依次展开「本机并发测试 · 复核耗时与答案」→「用自己的 JSON 核对模型输出」→「批量核对本地 JSONL」。
2. 若走手动路径，勾选「用同一份期望比较两份输出」，展开「用两个本机模型生成库存答卷」。通过「选择库存报告」打开 `inventory-stopped.json`。界面应显示已记录 10/12，缺 2 条，已返回但无法判分 1 条。
3. 展开「对照补测文件」，选择 `inventory-retry.json`。在「复查字段和关键题」里勾选第 **3** 题。回放时无需生成或执行命令。
4. 对照下表查看前后结果。想看独立完整运行，可重新选择 `inventory-complete.json` 并再次勾选第 3 题。重新打开初测会清除上一次的补测和关键题选择。

[中断时](../../docs/assets/stock-replay/live-zh-CN-stop.png) · [补测后](../../docs/assets/stock-replay/live-zh-CN-after.png) · [独立完整运行](../../docs/assets/stock-replay/live-zh-CN-full.png) · [四步实机图解](../../docs/assets/stock-replay/workflow-zh-CN.gif)

**哪道题改变了结果？** 第 1 题收到 12 支笔，退回 3 支。A 写成 `{"sku":"12","units":9}`，B 写成 `{"sku":"0032","units":9}`。这里统一了空白字符。只有 B 保留了正确的货号。补测第 6 题时，B 正确算出 15 支，A 仍填 18 支。B 多答对了一道题，但关键的第 3 题仍无法判分。

These earlier reports have no model details file. Keep the optional comparison empty for this replay. [Capture details on a new run](../../docs/stock-identity.md).

这组历史报告没有配置附档，回放时留空即可。[新一轮如何保存和核对配置](../../docs/stock-identity.md)

## Results / 实测结果

| Run / 运行 | New records / 本次记录 | Comparable / 可比较 | A passed / A 答对 | B passed / B 答对 | Verdict / 结论 |
|---|---:|---:|---:|---:|---|
| Interrupted / 中断 | 10 | 3/6 | 0 | 1 | Insufficient / 证据不足 |
| With retry / 计入补测 | 6 | 5/6 | 0 | 2 | Insufficient / 证据不足 |
| Separate full run / 独立完整运行 | 12 | 5/6 | 0 | 2 | Insufficient / 证据不足 |

**2026-12-28 · Apple M1 Max · 32 GiB · `9.29.0-dev.4` · `6431b57`**
- A — LM Studio · Qwen3 0.6B · MLX 6-bit
- B — Ollama · Qwen3.5 0.8B · Q8_0
- Six fixed Chinese tasks / 6 道固定中文题 · A → B · JSON Schema · temperature 0 · 120 s/request · 360 s/run

Only paired, scorable rows count toward passes. The retry replaces both sides for its three tasks in the review, leaving the original file intact. The file fingerprint links the reports. Verify the actual device, model and quantization separately before a new run. These configurations differ in several ways, so this example cannot rank the servers.

通过数只统计两边均可判分的题目。试算时，选中的题目两边都用补测记录，保留初测文件。文件指纹用于配对。自行重跑前仍需核对设备、模型和量化。两边配置有多项差异，无法据此判断服务性能高低。

[Run the fixed tasks / 自行执行](../../docs/inventory.md) · [Retry procedure and limits / 补测方法与限制](../../docs/stock-recovery.md) · [Import your own JSONL / 换成自己的答卷](../../docs/dual-batch.md)

The examples contain public test answers. Your own reports may contain sensitive text. Review them before sharing. 示例使用公开题目。分享个人报告前请先检查原答是否含有私密内容。
