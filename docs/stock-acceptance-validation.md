# 中断后的复测与第二次选型 / Recovery and a second comparison

2026-12-29 · [本轮计划 46–50](./next-stock-diagnostics.md) · 本机开发基线 `9.39.0-dev.5`。第 46–49 项完成本机工程验收。第 50 项完成开发者代跑，尚无已确认的本人复访或独立操作者复现。

## 46 · 收到半截响应，下一步做什么

打开[库存答卷](http://127.0.0.1:3011/benchmarks/device-check#inventory)的原始报告，再导入同次运行的 `*-failure.json`。如果显示「已收到响应头，未读完正文」，先在本机服务的日志和队列里确认请求已结束。再选「仅选此题并保留诊断」，核对题号、双侧请求数和模型身份，确认后另存补测结果。选题本身不会运行模型。身份冲突时先解决冲突，不能沿用旧成绩。

[回环测试](../tests/inventory-interruption.test.ts)让本机 HTTP 服务在客户端确认收到第一段响应后断开。按 B → A 运行，B 完成 6 题，A 完成 2 题。A 第 3 题停在读取响应阶段，标为 `service`，半截答案未参与判分。原报告和中断附档保持逐字节一致。显式补测只发送 B3、A3 各一次。A4–6 仍缺答，不能据此宣称六题已全部恢复。

[界面测试](../tests/stock-failure.browser.ts)还验证了选题后要重新确认、撤销后恢复原选择、拒绝错配的附档。这里验证的是人为制造的连接中断。历史上那次缺少同期诊断的中断原因仍未知。

## 47 · 同一模型的两次启动

同一台 M1 Max、32 GiB，Ollama 0.31.1，`qwen3.5:0.8b` Q8_0。两次都运行中文收据题 `zh-receipt-amount.v1`，并发 1，一个窗口。两次运行 ID 不同，第二次通过原配方关联第一次。配方摘要、模型目录摘要及服务版本一致。两次内存压力峰值均正常。

| 指标 | 第一次，模型未驻留 | 第二次，模型已驻留 |
| --- | ---: | ---: |
| 运行 ID 前八位 | `612d254d` | `b1530877` |
| 首个预热请求的服务加载时间 | 4,271.523 ms | 235.760 ms |
| 首个预热请求的首字等待 | 4,342.494 ms | 303.425 ms |
| 首个预热请求的总耗时 | 4,441.126 ms | 423.204 ms |
| 预热后 3 次请求的首字 P50 | 324.375 ms | 281.460 ms |
| 预热后 3 次请求的总耗时 P50 | 414.152 ms | 383.228 ms |
| 预热后按时且正确 | 3/3 | 3/3 |

用户这次等待时间的明显差异集中在第一条请求。首字等待从各自入队时刻开始，包含排队；服务加载时间已包含在首字等待中，不再相加。首个探测请求不进入后续三次的中位数。这里只观察模型驻留状态，没有清空系统缓存或重启设备。一组配对不足以判断稳定加速比、缓存命中或其他机器的性能。

### 在另一台机器复核

使用本机已经安装的模型。先查看 `ollama ps`，如果已驻留，等它自然退出或将本次记为热启动。不要结束别人的任务。以下命令会实际推理，在项目根目录用 Node 22 执行，输出放入新目录。首次成功且内存压力正常后，再执行第二条测试命令。

```sh
out=$(mktemp -d)
node scripts/local-device-check.mjs --base http://127.0.0.1:11434 --api ollama \
  --model qwen3.5:0.8b --levels 1 --requests 3 --windows 1 --deadline-ms 30000 \
  --timeout-ms 45000 --max-seconds 160 --pressure-limit warning --local-execution \
  --verify-artifact --save-recipe "$out/tasks.json" --details "$out/cold-details.json" --out "$out/cold.json"
```

```sh
node scripts/local-device-check.mjs --model qwen3.5:0.8b --recipe "$out/tasks.json" \
  --local-execution --verify-artifact --details "$out/warm-details.json" --out "$out/warm.json"
```

在「设备自测」分别导入两份摘要，核对「预热与计时来源」与 `residency.before`。同一次运行重复导入不能算第二次。明细文件用于复算，保留在本机。若没有驻留状态、两次状态相同或模型摘要不同，不能按上表解释冷暖差异。

## 48–49 · 五语窄屏与键盘

[连续操作测试](../tests/stock-journey.browser.ts)在 Chromium、WebKit 各跑简中、繁中、英文、日文和韩文。视口 320 × 900，覆盖浅色和深色、减少动态效果。使用构造的 B 先答报告，在导入后执行以下操作。

1. 将第 3 题设为关键题并选入复测。定位首个错误，核对焦点落在第 3 题 B 侧的货号字段，名称包含题号和侧别。定位顺序按界面排列，复测顺序按原始请求排列。
2. 用 Tab 依次到返回按钮和单题复现入口，回车查看命令。预览保留 BA 顺序，不带运行或输出参数。按 Escape 返回同题入口。
3. 导入另一轮的诊断计数，不确认独立复现。撤销后焦点回到导入控件，关键题、成绩、双侧两次的预算与选择不变。再次定位后用返回按钮回到定位入口。

检查页面与受测区域的横向溢出、焦点、五语名称和 axe 的 WCAG 2.0/2.1 A、AA 自动规则。复查阶段未向模型发出请求。浏览器脚本注入本机测试文件，未覆盖系统选文件面板、真人读屏和其他设备。

## 50 · 复用三道旧题更换候选

本机代跑采用公开库存题，固定第 3、1、4 题的顺序。首次比较 Ollama 与 MLX 0.8B，再单独加载 MLX 0.8B 与 4B 比较。四组均生成新回答，保留原始格式，未使用 JSON Schema 强制输出。这里的模型身份核对依据是 Ollama 目录摘要和 MLX 本机快照版本。

| 运行 | 第 3 题，应为 21 | 第 1 题，应为 9 | 第 4 题，应为 0 | 严格通过 |
| --- | --- | --- | --- | ---: |
| 初次 A · Ollama Qwen3.5 0.8B Q8_0 | JSON 未闭合 | 9 | −15 | 1/3 |
| 初次 B · MLX Qwen3.5 0.8B 4-bit | Markdown 代码围栏，内含 15 | 9 | 18 | 1/3 |
| 再测 A · MLX Qwen3.5 0.8B 4-bit | Markdown 代码围栏，内含 15 | 9 | 18 | 1/3 |
| 再测 B · MLX Qwen3.5 4B 4-bit | 21 | 9 | 0 | 3/3 |

第二次比较有两题可直接配对。第 4 题从数量错误变成正确，计 1 次恢复。第 3 题旧答不符合 JSON 约定，计 1 个证据缺口。未剥掉围栏重判。第 1 题保持正确。界面按导入顺序显示第 1、2、3 行，分别对应原题 3、1、4。

产品判分器与单独编写的 Python 严格解析、算术复核在 12 条记录上分类一致。浏览器再次导入原答，检查两轮的通过数、可比数和恢复数。首次加载 4B 完成一道题后触发内存保护，整组排除，释放本轮加载的 Ollama 模型后重新跑完三题。LM Studio 服务未能在本轮启动，换模对照使用项目自带 MLX 推理代码，未验证 LM Studio。这三道公开题不能代替个人任务或评估总体模型优劣。

[复访资格检查](../features/benchmark/return-material.ts)排除已知公开题。针对库存题改名、粘贴时夹入不可见字符、空格和句末标点变化补了[回归](../tests/return-decision.test.ts)，五语示例也有[覆盖](../tests/upgrade-starter.test.ts)。只在排除公开示例时进行该处理，私题身份和判据未放宽。改写题意仍需人工核实。

### 下一次从真实换模机会开始

本轮确认的本人复访为 0，主动复用率尚不可计算。本人可以在同一台 Mac 上首次完成自己的选型，保留本机记录。之后确有新候选时，记录是否主动复用了原任务、是否受提醒或未复用。单独核对首次记录、换模机会和复用方式，去重后至少 5 名符合条件且已核实的参与者才展示比例。自动化测试、代跑和重复导入不计入。独立操作者复现、跨设备实测和读屏实测仍分别待验。

## English summary

Items 46–49 passed local engineering checks. A loopback interruption retained eight answers and an explicit retry sent only B3 and A3. Two Ollama runs recorded 4,342 ms and 303 ms to the first visible output on the initial probe. These are two observations on one Mac. The five-language keyboard journey ran at 320 CSS pixels in Chromium and WebKit. Item 50 remains open for real users. The operator-assisted comparison used public tasks and adds zero verified returns.
