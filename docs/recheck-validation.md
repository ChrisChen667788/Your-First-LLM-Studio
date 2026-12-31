# 9.199.0-dev.1 · 为什么工具调用停在这一步？

[开发路线](./development-roadmap.md) · [本轮 50 项](./recheck-next.md) · [下一轮输入核对](./handover-next.md)

**Review tool calls from files.** Under `/benchmarks/upgrade` open **Check final replies** → **Review tool calls from files**. Pick a saved response or transcript. Locate calls, results and the final answer separately. To compare, add the original tool declarations, verify the task and confirm any aliases. Keep originals private. Closing the review clears its state. No model, tool or judge runs during this review.

## 第一次打开

1. 进入[换模评测](http://127.0.0.1:3011/benchmarks/upgrade) →「检查最终答复」→「从文件复核工具调用」。选择 A 的原始文件即可检查。单份调用记录和请求文件支持 UTF-8，最多 128 KiB。正文与参数默认收起，文件含私人数据时不要在共享屏幕上展开。
2. 对照协议、消息和原行号。调用位置依次为起点、参数、结束和回传行。只有工具请求时，先找宿主日志。宿主返回错误时，先核对业务状态。提交后断线可能已经写入，不能因为没有末答就重复提交。用「定位首个异常」查看断点，Esc 返回。
3. 如需比较，再选 B。两侧可从顶层 `tools` 与 `tool_choice` 提取配置，未携带时可另选原请求并确认对应关系。按名称、工具策略、必填、类型、枚举和支持的约束比较。未知策略、缺少配置、冲突或不支持的声明暂停归因。别名只在本次用户确认后生效。模型标识来自文件，不能证明权重或服务来源。
4. 展开「核对调用顺序和业务结果」。可从例子开始，也可逐步输入期望。核对同一任务后再看第一处差异。已回传表示找到了匹配结果，业务成功仍需看规则。描述要调用、推理过程和最终回答各自独立。
5. 「等待时间与错误复发」可选配计时文件。没有对应附件时不推算。只补缺少的情况下，本页给出所需材料和已观测等待，不会发出补测或写入请求。
6. 「本机复用与隐私导出」可下载阶段计数、规则草稿或本机关联文件。关闭复核、清空或退出页面会丢弃当前状态。更换记录可预览、取消或撤销。记录改变后应重新确认任务与别名并为改变的一侧重选附件。

## 文件范围

- [解析入口](../features/benchmark/recheck-trace.ts)支持选定的 Chat Completions、Ollama 原生响应、Responses、LM Studio 原生事件和宿主消息。接收单份 JSON、对应的流记录、角色消息数组、消息逐行 JSON 或包含 `messages` 的对象。可选版本标记为 `studio.tool-messages.v1`。仅支持有明确定义的子集。多候选、混合协议、上游报错、缺少必要结束帧等先排查文件。无编号且有多种关联方式时保留待核。
- [请求配置](../features/benchmark/recheck-config.ts)只读取声明并对比受支持的结构。提供一份策略时核对首个工具决策，后续轮次可能换过策略。无工具、禁用、指定、强制与未知各有区别。不会执行源码、模板或外部引用。不接受含执行器、凭据字段、远程引用等内容的声明。
- [规则示例](../features/benchmark/recheck-rules-parse.ts)的 `steps` 用名称、次数、参数、可选性和分组约束调用。同一相邻组可并行。`forbid` 列禁用工具。`links` 按从 1 开始的步骤号和 JSON Pointer 核对来源和目标。多重合理匹配、返回值缺失或跨会话不得认定映射正确。`final` 复用个人 JSON 判据。Promptfoo 支持的工具断言只提供旁证，总分不能代替字段核验。
- [计时结构](../features/benchmark/recheck-time.ts)读取 `studio.client-clock.v1` 或 `studio.tool-clock.v1`。按原文件字节摘要绑定，不能改换行、去 BOM 或重新排版后继续沿用。时间为整毫秒。同一时钟上两个宿主区间 [30, 60]、[51, 73] 合计 43 ms。缺少校准的跨时钟区间不相减。未提供 `prior` 代表重试未知。空数组代表确认没有前次尝试。
- [历史复核](../features/benchmark/recheck-time-history.ts)需要原件和相配计时记录，可一次选择最多 32 个文件、合计 4 MiB。`run` 中的 `task`、`candidate`、`round`、`kind`、请求身份及服务用于区分尝试。在可核对范围内重判原答。缓存、重复、未知与重判不能算新尝试。相邻有效轮次才用于恢复与复发分析。当前选择的别名或补充请求不能为过去的调用背书。
- [合成样例](../tests/fixtures/recheck-sample.ts)的 A 将 `0032` 写成 `32`，B 使用 `look_up` 别名并保留前导零。按例子确认别名并应用同一规则，首个差异为 `/steps/1/arguments/sku`。两侧都有回传，只有 B 满足这个判据。该结果只说明这条测试。

## 保留什么

共享时使用 `studio.tool-counts.v1`。只含版本和阶段计数。规则默认是不可直接判分的占位草稿，需补齐内容并去掉 `draft`。显式保留完整规则只适合自己授权的材料，预览后仍需自行排查业务数据。常见敏感键、路径及地址会阻止原样传递，无法识别任意自由文本中的隐私。

`studio.tool-links.v1` 仅供本机核对。重新选择原记录、补充请求、判据和别名后，逐项检查摘要。更改判据中的空格也会使原关联失效。它不保存原件、授权、计时或操作人信息，也不能认证来源。验证相同后仍需确认任务一致。清空不会删除磁盘上的原件与下载件。

## 本机验收

| 范围 | 本机结论 | 可复查入口 |
| --- | --- | --- |
| 01–10、36–37、40–45 | 导入、比较、规则复用和隐私负例通过 | [文件与配置](../tests/recheck-review.test.ts) |
| 11–20、46 | 协议、原行位置、重复事件、跨会话隔离通过 | [协议样例](../tests/recheck-trace.test.ts) |
| 21–30 | 多工具顺序、禁用项、业务关联、模糊配对、撤销通过 | [业务判据](../tests/recheck-rules.test.ts) |
| 31–35、38–39 | 时间绑定、并行去重、失败与复发通过 | [计时与历史](../tests/recheck-time.test.ts) |
| 47 | Chromium 和 WebKit，简中、繁中、英语、韩语、日语，320 px 键盘与面板自动可访问性检查通过。另测脚本延迟加载时原生面板提前展开 | [完整页面测试](../tests/recheck.browser.ts) |
| 48 | 历史实测原件在两个浏览器还原 4 次调用。第三次宿主报错、第四次有查询结果、缺少最终答复 | W11 本机归档，含真实模型输出与模拟业务回传，未重新执行工具 |
| 49–50 | 持续开放，未计通过 | 独立操作者在另一设备复查，至少五次真实换模机会后才报告主动复用率 |

本机归档来自 2026-12-16 的 Apple M1 Max、Ollama 0.31.1、`qwen3.5:0.8b`。宿主的审批、写入和断线均为本地脚本模拟。两浏览器均在消息 7 定位到 `create_ticket`，其后消息 9 的 `find_ticket` 有回传。未对真实业务系统、其他设备、人工读屏或本轮新模型推理作验收。

本轮在隔离工作副本中验证 Node 22 整站生产构建、变更文件类型和 ESLint，并运行定向回归。构建默认跳过内置类型和 lint，因此另外执行了检查。开发编号代表兼容迭代，没有新增公开发行或安装包。
