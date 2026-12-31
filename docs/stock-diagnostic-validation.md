# 只复现出错的那一题 / Reproduce one failure

[36–40 项](./next-stock-diagnostics.md) · `9.39.0-dev.5` 本机开发增量。适用于固定中文库存题。五语切换只改变操作界面，保留原题的语言。

## 从第 3 题开始

1. 在[库存答卷](http://127.0.0.1:3011/benchmarks/device-check#inventory)打开原报告。在「复查字段和关键题」、响应详情或多轮错误归组中找到 B 侧第 3 题，点「单题复现」。还没有作答的题请用[缺题补测](./stock-recovery.md)。身份冲突的答卷不能作为实验入口。
2. 先看题面、出错侧、原顺序和时间上限。仅打开窗口、调整选项或展开命令预览，均不访问模型服务。历史组取第一次发生该错误的报告。原先 B 先跑的题仍按 B → A 请求，A、B 的模型角色保持不变。
3. 在已经开启本机试跑的环境中点「读取本机模型」。此时只查询目录。手动选择两侧模型。请先确认服务不会转发到远端。没有可用模型时检查服务和默认端口，LM Studio 需要已经加载的可调用实例。网页不接收自定义服务地址。
4. 确认后点「只复现本题」。每侧只生成一次。改选模型、输出格式或系统指令会撤销确认。选择过期需重新读取。未通过双侧预检时不发送生成请求。已发出的请求可能仍在服务端执行，停止后先核对服务状态。
5. 查看原记录和本次结果。到此结束，不再发下一题，不自动重试。原报告、补测列表、关键题和导出成绩均不变。「重新设置」只返回选择界面。关闭窗口后焦点回到原按钮。

### 成本与边界

| 操作 | 生成请求 | 其他本机请求 |
|---|---:|---|
| 打开单题窗口，查看或修改预览 | 0 | 0 |
| 读取模型目录 | 0 | 每种服务查询一次目录。同一服务复用结果，LM Studio、Ollama 各最多 2 次读取，vLLM 1 次 |
| 启动实验 | 每侧最多 1 次，共 2 次 | 预检、发送前及答后复核。LM Studio 和 Ollama 各一侧时，合计最多 18 次辅助读取 |
| 结束或失败 | 0 次追加 | 不自动扩为整批。手动停止会向控制端请求取消 |

完整库存题为 6 题 × 2 侧。单题计划由 12 次生成减至 2 次。该比例只描述请求数，推理耗时和词元消耗仍需实测。页面按原始单步时限、原总预算和 180 秒上限收紧本次预算。目录读取时间单列。预检遇到内存压力、不可核实的实例或目录变化时应先解决具体问题，再手动重新启动。

### 配置隔离

- 沿用原报告的服务类型、顺序、题号及默认输出格式。网页不恢复私有模型标识、凭据、原始输出、实际服务模板或未知的采样配置。默认系统指令为标准版，温度 0，最多输出 224 词元。可切换精简指令及提示或 JSON Schema 模式。
- 本机执行沿用原有设备检查权限和互斥执行机制。目录读取与执行是两个操作，选择仅在本机短时有效，启动时再次检查。服务端只接受两侧选择票据、固定任务和有限选项。网页结果仅含本题状态、错误类型、结束与正文类别，不含原文、制品摘要或标识。一次通过无法证明旧错已稳定修复。
- 微调模板或更换模型仍在独立实验内完成。正式更新成绩须重新走[初测与补测](./stock-identity.md)。缺答时优先补缺，两种流程的文件不得混用。

## 分享诊断

在实验结果中选择「查看计数明细」，确认范围后点击「导出阶段计数」。已有 CLI 单题文件时，在库存答卷的「诊断交接」中进行本机转换。详见[交接文件范围、旧版兼容和撤销](./stock-handoff-validation.md)。

## 命令行

从项目根目录执行。把模型占位符替换为自己的本地名称。下列命令只预览。输出包括题号、顺序、辅助请求上限和 `scored: 0`。

```sh
node --import tsx scripts/compare-inventory.ts lm-studio MODEL_A ollama MODEL_B --order AB --mode schema --timeout-ms 60000 --budget-ms 180000 --identity-v2 --observe --explain --diagnose 3 --template standard
```

实际运行时，在命令末尾手动追加 `--run --out inventory-diagnostic.json`。使用新文件名。需要指定实例时，仅在本机手动添加 `--instance-a` 或 `--instance-b`。`--diagnose` 只接受一个合法题号，禁止混用 `--retry`、`--source`、预热、窗口检查或实例列表。CLI 生成 `studio.stock-diagnostic.v1` 独立报告和对应附档。主报告可能含可解析答案，配置与观测附档含可关联指纹，请留在本机。普通初测和补测入口会拒绝这种报告。

## Local workflow

Open a failed inventory task from the field review, observations or recurring errors. Previewing the task or command makes no model-service request. Read the local catalog explicitly, choose both targets and confirm. The original order is preserved. At most one public task is sent to each side. Changed settings revoke consent. Stop or close to cancel pending work and check the service before restarting. The experiment never updates scores or continues with other tasks. The CLI preview above also works without a browser. Replace placeholders locally and add `--run --out inventory-diagnostic.json` only for an intentional run.

## 验收记录

[计划与回执](../tests/stock-diagnostic.test.ts)覆盖缺答、身份冲突、任务顺序、预算、设置变更、敏感信息与无效回执。[命令行回环](../tests/inventory-diagnostic.test.ts)核对实际发送次数、请求顺序、预检失败、中途取消和文件隔离。[控制端](../tests/stock-diagnostic-launch.test.ts)覆盖并发保护、选择过期、重放、内存压力和模型变化。[界面样例](../tests/stock-diagnostic.browser.ts)使用合成数据检查预览、确认失效、异常恢复、按键回跳与自动停止。

## 本机实测与限制

2026-12-29，M1 Max 32 GiB。在本机生产构建中导入上轮 A → B 库存报告及观测附档，从 B 侧第 3 题打开实验。首次尝试因内存压力在预检返回 412，生成次数为 0。待内存压力恢复正常，重新读取模型并手动确认后完成下列一次实验。使用标准指令和 JSON Schema，沿用 A → B 顺序。

| 实际顺序 | 服务和模型 | 本题生成次数 | 结果 |
|---|---|---:|---|
| A · 第 3 题 | LM Studio · Gemma 4 E4B IT QAT 4-bit | 1 | 返回完整 JSON，通过本题 |
| B · 第 3 题 | Ollama · Qwen3.5 0.8B Q8_0 | 1 | 有正文，服务报告正常结束，JSON 未闭合 |

服务端记录仅有上述两次生成，结束后未继续请求。原答卷保持不变。Qwen 本次仍在解析前失败，无法判断具体业务字段，也不能据此认定触发原因。实验后已恢复本次临时加载的 LM Studio 实例和服务的原始状态。

另用上轮三份报告及观测附档，以 B 先跑的记录为首，检查多轮错误入口、精简指令和 B → A 预览。阻断模型访问与文件上传后仍能预览且无请求，关闭后焦点回到原按钮。命令行预览同样只列 B3、A3 两步，计分为零。反向实际发送顺序另由回环样例验证，本次未对真实模型执行反向推理。

本机隔离副本中，常规测试通过 2,162 项，失败 0 项，跳过 2 项（副本未带入私有环境文件，且无 Docker 忽略文件）。生产构建及类型检查通过。Chromium、WebKit 各通过 12 组浏览器回归，含五语、320 像素窄屏、键盘与自动化无障碍检查。跨设备、真实用户复访和人工读屏仍需独立验收。
