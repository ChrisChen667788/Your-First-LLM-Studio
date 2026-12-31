# 只分享诊断计数 / Share diagnostic counts

[41–45 项](./next-stock-diagnostics.md) · `9.39.0-dev.5` 本机开发增量 · [单题复现](./stock-diagnostic-validation.md)

当别人问「这一轮停在哪里」时，可以把响应类别和首次中断阶段交给对方。请保留原始答卷、配置、观测与中断附档。计数文件适合排查故障，不能恢复原题、重算成绩或验证模型身份。

## 导出和接收

1. 打开[库存答卷](http://127.0.0.1:3011/benchmarks/device-check#inventory)。初测、当前补测和单题复现结果各自有「查看计数明细」及「导出阶段计数」。中断时先在对应报告下打开同次运行的 `*-failure.json`，以便包含准确阶段。导出只针对所在的那一次运行。
2. 点击「导出阶段计数」后检查浏览器下载目录。建议只分享新生成的 `stock-stage-counts.json`。即使只有计数，也可能透露测试规模和故障分布。
3. 接收方在「诊断交接」中点「导入诊断计数」。无需模型或初测报告。新文件经检查后才替换上一次导入。文件无效时，界面明确保留上一次成功导入的内容。
4. 「本机核对」中的两项均需人工确认。更换导入记录会取消勾选。两项都选中也只允许进入人工复核，无法单凭计数确认独立复现。两项说明不写入文件、不计入用户复访。
5. 点击「撤销导入」，焦点回到导入按钮。已选题目、关键题、预算和原成绩一直保留。撤销可中止等待中的导入结果，已下载的文件仍在本机。

## 读懂计数

| 字段 | 口径 |
|---|---|
| `schema` | 固定为 `studio.stock-handoff.v1` |
| `planned` | 双侧计划总数，每侧 1–6 题，共 2–12 条。未必全部发出 |
| `responses` | 已记录的响应分类。JSON 解析成功、空正文、截断、过滤、格式错误、未完成、工具调用分别计数。解析成功的答案仍可能答错 |
| `stops` | 一轮最多一次中断。按时限检查、目录预检、请求前核对、连接与传输、读取与核验响应、响应后复核、阶段未知分列 |

未记录数等于计划数减去各类已记录响应之和。没有答卷不能推定请求从未发出。中断单独记录，不再当作一条答卷。格式错误可能伴随一次正常结束的请求。旧网页回执若因身份冲突隐藏了各侧结果，只能统计仍可见的记录。

文件不含题号、题面、答案、分数、A/B 对应关系、模型名称、服务、文件名、时间、路径、指纹或操作者说明。每次导入仅在当前页面处理，不上传文件，也不会启动生成。

## 兼容和拒收规则

- 计数文件最多 2 KiB。旧版 `studio.stock-diagnostic.v1` 单题报告或旧网页单题结果回执最多 32 KiB。只在本机转换，旧记录没有操作者信息。旧文件若包含回答，按固定库存题的 `sku` 与 `units` 两个字段读取，拒绝额外键、嵌套对象及可能携带路径的自由文本。需要保留这些原始内容时，请继续使用本机原始报告。
- 旧版单题报告发生中断时，可同时选择该报告和同次运行的中断附档（最多 2 KiB）。附档顺序不限。按原始字节校验来源，再核对侧别、题号、停止原因和阶段。换行或字节顺序标记改变也会使匹配失效。两份文件不匹配时整组拒收。单独选择原报告仍可查看计数，中断阶段显示未知。
- 其他报告仍从各自入口打开，包括[原始初测与补测](./stock-identity.md)。诊断交接拒绝未知版本、未知字段、路径、重复键、无效编码、超限文件及矛盾计数。文件名与文件内容中提供的操作者声明均不能作为身份凭证。

## 本机验收

2026-12-29 · 本机 Chromium 使用生产构建，打开上轮 A → B 初测报告和第 3 题单题网页回执。预先将第 3 题选为关键题和补测题。加载完成后禁止网络请求，依次转换、下载、重新导入和撤销。核对下载文件的全部字段，文件大小为 371 字节。计划 2，已记录 2，其中 JSON 已解析 1、格式错误 1，中断 0。原表格与选择保持一致，焦点回到导入按钮。没有新增推理或外部请求。

[计数与旧文件测试](../tests/stock-handoff.test.ts)覆盖绑定、大小、重复键、路径与缺失阶段。[控制端测试](../tests/stock-diagnostic-launch.test.ts)使用模拟中断核对网页回执。[浏览器测试](../tests/stock-handoff.browser.ts)使用构造的答卷验证双侧计数、异常替换、撤销、键盘、窄屏及五语。人工读屏、跨设备复现和真实用户复访仍需独立验收。

同一份源码在本机隔离副本通过生产构建、类型检查与静态检查。常规测试 2,170 项通过，0 项失败，2 项因副本没有 `.env` 和 `.dockerignore` 跳过。Chromium 与 WebKit 各通过 16 组库存流程测试。另用合成中断记录核对双文件导入，逆序选择仍能匹配，原报告多一个换行后拒收并保留上一次有效内容。

## English quick start

Use **Export stage counts** on a single inventory run, retry or reproduction. Share only the newly downloaded `stock-stage-counts.json`. It contains a schema tag, the planned count, response counts and first-interruption counts. Parsed JSON can still be incorrect. Unrecorded rows do not establish whether requests were sent.

Choose **Import diagnostic counts** under **Diagnostic handoff** to inspect an export locally. A legacy CLI single-task diagnostic can also be selected with its matching `*-failure.json`. The original bytes must match. Without that file the stop stage may be unknown. Keep original reports private. **Undo import** leaves tasks, scores and budgets intact. Operator and recipe checks are local declarations. Independent reproduction still requires separate evidence.
