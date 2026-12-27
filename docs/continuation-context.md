# 长任务在两个模型里都装得下吗？

换模型前先核对两边的输入、输出和可用窗口。真实场景包括本地知识问答漏掉开头、长代码审查挤占回答、切量化或模板后 token 数变化。Ollama 社区有[上下文被静默截短的报告](https://github.com/ollama/ollama/issues/14259)，这类报告用于设计检查场景，不代表所有后端都能复现。旧位置对照和引用题仍负责运行后检查；本轮只做运行前的本地规划。

## 实现计划与验收边界

- [保存设置](../features/benchmark/upgrade-store.ts)接受 512–131072。正式推理在 [run-request-context](../features/benchmark/run-request-context.ts) 中调用 [normalizeContextWindow](../lib/agent/metrics.ts)，实际传给评测器的请求范围是 1024–32768。服务加载上限还可能更低。目录建议、服务实际装载和用户声明分别标出。
- 采用 [原选题器](../features/benchmark/upgrade-planner.ts) 输出的顺序。先解决任务长度和不同分词计数，再核算双方窗口、定位超额题、试算不同窗口，最后核算总开销，验证可缩减方案、保存保护和最小摘要。守住旧错、必过题、材料和翻译组，原始题单不改写。
- 在 [换模评测](http://127.0.0.1:3011/benchmarks/upgrade) 选择两份配置后展开「上下文检查」。服务上限和 token 数由操作者提供。优先使用各模型按实际模板完整渲染后的输入计数，此时模板附加量填 0。题目字节数只用于排查长材料。没有数字时保持未知。调用成本限正式题单的计划值，试跑、重试、提前停止和缓存均另计。
- 仅在当前页面生效。用户主动启用保护才暂停保存，超额、信息不全或更换模型后需重新核对。此处不修改服务配置、不调用分词端点、不发起推理。运行后仍要核对服务的实际输入与停止原因。保留旧版 API 与历史记录。

## 逐项实现和验收

标识对应集成开发项，未独立发布。表中实现均位于 [features/benchmark](../features/benchmark/)，计算和隐私用 [行为测试](../tests/context-plan.test.ts) 复核，应用建议及恢复用 [浏览器流程](../tests/context-planning.browser.ts) 复核。

| 开发标识 | 可用改动 | 文件 | 复核场景 |
|---|---|---|---|
| v2.20.0-dev.1 | 按执行序号对照输入 | context-plan.ts | 分层抽题后首行始终是选中队列第一题 |
| v2.20.0-dev.2 | 原文按 UTF-8 字节定位大输入 | context-plan.ts | 汉字加表情占 7 字节，计数仍为未知 |
| v2.20.0-dev.3 | 标出共享同一材料的其他题 | ContextCheck.tsx | 不相邻的两题共享同一来源 |
| v2.20.0-dev.4 | 关键题与旧错分别筛查 | ContextCheck.tsx | 查看复测时不混入其他必过题 |
| v2.20.0-dev.5 | 不揭示题干即可查看留出题长度和预算 | ContextCheck.tsx | 留出材料不出现在面板或导出中 |
| v2.21.0-dev.1 | 兼容电子表格和逗号或空格分隔行 | context-plan.ts | 同一份粘贴混合制表符、空格和换行 |
| v2.21.0-dev.2 | 乱序或只填写部分题号 | context-plan.ts | 从第 3 题开始，回填第 1 题 |
| v2.21.0-dev.3 | 单边缺数保留另一边计数 | context-plan.ts | 输入 1 ? 50，B 可单独核算 |
| v2.21.0-dev.4 | 识别重复、错位与越界并定位原始行 | context-plan.ts | 1 与 01 视作同一序号，空行不改错误位置 |
| v2.21.0-dev.5 | 拦截公式、小数、指数和超长表 | context-plan.ts | 不回显异常内容或计算部分行 |
| v2.22.0-dev.1 | 同步评测器的窗口调整 | context-plan.ts | 512 调至 1024，131072 调至 32768 |
| v2.22.0-dev.2 | 不同模型分别填写已加载的服务上限 | ContextCheck.tsx | A 3100 与 B 3200 按各自窗口计算 |
| v2.22.0-dev.3 | 系统和模板附加量各算一份 | ContextCheck.tsx | 已包含模板取 0，对另一侧单加 20 |
| v2.22.0-dev.4 | 与第 3 步的输出上限联动 | ContextCheck.tsx | 输出越界时停下试算，修好设置后恢复 |
| v2.22.0-dev.5 | 预留不参与调用量统计的安全空间 | context-plan.ts | 预留 10 只改变可用余量 |
| v2.23.0-dev.1 | 区分刚好装入与差一枚 token | context-plan.ts | 输入 3810 和 3811，附加 20，预留 10，输出 256 |
| v2.23.0-dev.2 | 未填服务上限仅显示可用空间上界 | ContextCheck.tsx | 已知输入但未填窗口不能认定可运行 |
| v2.23.0-dev.3 | 仅预留量就装不下时提前预警 | context-plan.ts | 服务上限等于输出，未知输入仍判超额 |
| v2.23.0-dev.4 | 区分请求窗口不足和服务本身不足 | context-plan.ts | 增大请求也无法超过已加载窗口 |
| v2.23.0-dev.5 | 按题合并双方状态 | context-plan.ts | 一侧缺数、另一侧确定超限，归为超限 |
| v2.24.0-dev.1 | 单列只有一侧通过或信息不齐的差异题 | ContextCheck.tsx | 两边结果相同的题被排除 |
| v2.24.0-dev.2 | 筛选待处理、未知或超额 | ContextCheck.tsx | 信息补全后待处理行消失 |
| v2.24.0-dev.3 | 按最少余量找瓶颈 | context-plan.ts | 负值优先，未知排末 |
| v2.24.0-dev.4 | 分别按原始字节和双边 token 开销排序 | context-plan.ts | 最长输入未必有最高分词成本 |
| v2.24.0-dev.5 | 五题一页核查长题单，保留原始执行位置 | ContextCheck.tsx | 换筛选回到首页，空结果可重选 |
| v2.25.0-dev.1 | 比较标准档和自定义服务窗口 | context-plan.ts | 3100 与 3200 进入独立档位 |
| v2.25.0-dev.2 | 算出覆盖全部任务的最小窗口 | context-plan.ts | 差一枚时新增精确的 4097 档 |
| v2.25.0-dev.3 | 逐档显示新增、失去和未确认的关键任务 | ContextCheck.tsx | 缩窗和扩窗各与当前参数对比 |
| v2.25.0-dev.4 | 仅应用双方都满足的窗口 | UpgradeStudio.tsx | 选 8192 后第 3 步同步，服务端配置不变 |
| v2.25.0-dev.5 | 窗口固定时反推双方共同输出上限 | ContextCheck.tsx | 可降至 255，低于 32 不提供应用按钮 |
| v2.26.0-dev.1 | 输入用量按模型和重复轮次分别累计 | context-plan.ts | 单侧少填时保留已知下界 |
| v2.26.0-dev.2 | 分列单轮、全部轮次和输出上限 | ContextCheck.tsx | 熟悉缓存也按计划调用全计 |
| v2.26.0-dev.3 | 单列必过题开销和其中的旧错成本 | ContextCheck.tsx | 旧错只计一次 |
| v2.26.0-dev.4 | 以双边 token 总额度检查超支 | context-plan.ts | 缺失部分输入，已知开销已超支也提示 |
| v2.26.0-dev.5 | 按额度计算可承担的完整轮次 | context-plan.ts | 一枚之差少一轮，最多建议 10 轮 |
| v2.27.0-dev.1 | 提供覆盖优先与重复优先的缩减候选 | context-plan.ts | 可跑 6 个题轮时，5 题 1 轮或 2 题 3 轮 |
| v2.27.0-dev.2 | 不跨过超额题或遗漏旧错和必过题 | context-plan.ts | 末尾必过题超限则不提供删题建议 |
| v2.27.0-dev.3 | 保留同源组、原作和译本、公开题整体 | context-plan.ts | 译本排在原作前也不可截断 |
| v2.27.0-dev.4 | 用实际选题算法复核顺序、来源、身份和调用上限 | UpgradePlanner.tsx | 原题变更、重排或分钟预算时不应用 |
| v2.27.0-dev.5 | 按已核对的调用量和轮次缩减并显示少测几组 | UpgradePlanner.tsx | 原题包不变，计数失效并再次检查 |
| v2.28.0-dev.1 | 用户主动开启保护，默认兼容旧工作流 | UpgradePlanner.tsx | 关闭保护可继续原有确认 |
| v2.28.0-dev.2 | 窗口冲突、超额、缺数及非法输入暂停保存 | UpgradeStudio.tsx | 保护时禁用确认与保存 |
| v2.28.0-dev.3 | 保存区可回到有问题的窗口检查 | UpgradeStudio.tsx | 拦截时显示返回入口 |
| v2.28.0-dev.4 | 换模型、重选题单或改思考模式不套用别的计数 | ContextCheck.tsx | 换候选后输入表为空，保护仍在 |
| v2.28.0-dev.5 | 修改计数和预算即时撤销发送确认 | UpgradePlanner.tsx | 已确认后粘贴超额计数，不沿用上次授权 |
| v2.29.0-dev.1 | 自动补齐题序和待填位置 | ContextCheck.tsx | 保留已填的单边输入 |
| v2.29.0-dev.2 | 以 TSV 导出规范化计数表 | context-plan.ts | 数值和问号可粘贴回同一执行顺序 |
| v2.29.0-dev.3 | 清空逐题计数保留窗口和保护 | ContextCheck.tsx | 清空后焦点回到输入框 |
| v2.29.0-dev.4 | 分享前查看统计摘要，未知不记为零 | context-plan.ts | 缺输入时总上限和预算结论保留未知 |
| v2.29.0-dev.5 | 导出仅含汇总数据的 JSON | ContextCheck.tsx | 无原文、逐题值、模型名、路径、时间或地址 |

## 复核

```sh
node --import tsx --test tests/context-plan.test.ts
# 已启动服务，两个浏览器均使用隔离的目标目录与测试样本
CONTEXT_LANGUAGES=1 node --import tsx --test tests/context-planning.browser.ts
CONTEXT_WEBKIT=1 node --import tsx --test tests/context-planning.browser.ts
```

计数示例仅用于复核算法。TSV 不含题干，重用时请逐行核对执行序号、模型和模板。摘要不能恢复输入表。手动填报可能有误，尤其是与服务实际使用的分词器不一致。模型适配、目标窗口、内存峰值、停机原因和全文送达均需实机另验。
