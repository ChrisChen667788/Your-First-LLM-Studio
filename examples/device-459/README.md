# Four replies, how many usable? · 四次都返回，能用几次？

[Product tour / 新版图解](../../docs/retest-459.md) · [Run A / 首轮](./run-1.json) · [Run B / 复测](./run-2.json) · [Recipe / 题目与配方](./recipe.json)

**2027-01-01 · 9.459.0-dev.1 · Apple M1 Max 32 GiB · macOS arm64 · Node 22.22.2 · Ollama 0.31.1 · qwen3.5:0.8b Q8_0**

The Chinese receipts are synthetic. Both inference runs are real. Each answer must be a single JSON object with exactly one numeric field, `amount`, equal to the sum paid on the last receipt. Ignore voided records. A response that arrives late or fails this check cannot count as a timely correct result.

中文收据均为构造题，两轮推理都在同一台 Mac 上真实执行。只取最后一张收据的实付金额，唯一字段 `amount` 须为数字。每轮先单独预热一次，再测四题。两轮的题目、顺序、判分规则和模型制品摘要一致。

| Observation / 实测 | A | B |
|---|---:|---:|
| Resident before warmup / 预热前驻留 | No | Yes |
| Warmup, excluded / 预热耗时，单列 | 23.485 s | 7.892 s |
| Returned / 成功响应 | 4/4 | 4/4 |
| Correct / 判分通过 | 2/4 | 2/4 |
| Within 5 s / 5 秒内完成 | 2/4 | 2/4 |
| **Correct within 5 s / 按时答对** | **1/4** | **2/4** |
| First visible text P50 / 首段可见正文 | 3.262 s | 3.005 s |
| End to end P50 / 计划到完成 | 4.625 s | 4.197 s |
| Measured window / 计时窗 | 34.495 s | 26.701 s |

### What failed? / 具体差在哪一题？

| Voided rows / 作废记录 | A | B |
|---|---|---|
| 1 shelf ID / 货架号 | Correct, late / 答对但超时限 | Correct on time / 按时答对 |
| 1 price / 标价 | Correct on time / 按时答对 | Correct on time / 按时答对 |
| 24 shelf IDs / 货架号 | Failed check / 未通过 | Failed check / 未通过 |
| 24 prices / 标价 | Failed check / 未通过 | Failed check / 未通过 |

The first task accounts for the difference. Both long inputs failed the strict check twice. The summaries cannot tell whether a value or its formatting was wrong. No private answer logs are included. In the [local timing view](../../docs/assets/retest-459/device/deadline-en.png), changing the deadline to 30 s raises A from 1 to 2 timely correct answers. This reuses measured timings without making new requests.

首题从迟到变成按时，两道长题在两轮中都未通过。只凭公开摘要无法判定是格式还是金额出错。[本机逐题计时试算](../../docs/assets/retest-459/device/deadline-zh-CN.png)把 A 的时限放宽到 30 秒，也只有 2 题按时答对。这一步未再次请求模型，逐题私有明细未随库上传。

**Limits / 解释边界**　Both runs stopped with `window-below-target` after the first window at concurrency 1. The runner requires all four correct on time to increase load. Three planned windows per run never started. Peak memory pressure was **warning** in both runs, below the critical stop limit. Other work was running locally. No P95/P99, concurrency-2 measurement, cache effect, speedup or cross-device conclusion follows from these records.

每轮计划 2 个档位 × 2 窗 × 4 题，仅完成并发 1 的首窗。首窗未全部按时答对，程序停止升档。未开始的 12 次请求不计作失败。两轮内存压力峰值均为警告，未触发临界停机。机器同时运行其他任务。无并发 2、尾延迟、缓存收益或跨设备结论。旧版 16/16 金额提取记录属于另一组测试，不能合并比较。

### Replay offline / 离线复核

Start the [source preview](../../README.md#quick-start). Open [Device check](http://127.0.0.1:3011/benchmarks/device-check) and import A followed by B. Select the same-device origin. The comparison correctly flags incomplete windows. The public summaries show counts and coverage. Trial deadlines and timing breakdowns require locally recorded details.

启动[当前源码](../../README.zh-CN.md#快速开始)，打开[设备与并发测试](http://127.0.0.1:3011/benchmarks/device-check)，先导入 A，再导入 B，选择「同一台设备复测」。可核对各窗计数和暂不能对照的原因。若要自己试算时限，需在重跑时另存明细。

### Repeat locally / 自行复测

With a local Ollama service and this model already installed, run each command separately from the repository root. The recipe binds public tasks and settings. The two original runs used matching settings. A replay creates new run IDs and links back to A. The CLI writes new files only. Exit code 2 can mean a recorded run stopped below target. Check the output and stop reason before retrying.

先确认本机 Ollama 已有该模型，在仓库根目录逐条执行。下列命令会真实调用本机模型，生成新记录。文件同名不会覆盖。退出码 2 时检查是否已生成摘要及停止原因。逐题明细仅留本人设备，勿公开上传。

```sh
node scripts/local-device-check.mjs --recipe examples/device-459/recipe.json --model qwen3.5:0.8b --local-execution --verify-artifact --out repeat-1.json --details private-1.json
node scripts/local-device-check.mjs --recipe examples/device-459/recipe.json --model qwen3.5:0.8b --local-execution --verify-artifact --out repeat-2.json --details private-2.json
```
