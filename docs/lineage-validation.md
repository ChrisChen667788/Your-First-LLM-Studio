# 9.219.0-dev.1 · 模型提了两次，业务执行了几次？

[逐项验收](./lineage-next.md) · [开发路线](./development-roadmap.md) · [后续 50 项](./reconcile-next.md)

**Review a retry without executing it again.** In `/benchmarks/upgrade` open **Check final replies** → **Review tool calls from files**. Load a host transcript and open **How many writes took effect?**. Select a call, its execution receipt and a saved status result. Confirm the operation ID path. Counts separate proposals from dispatches, distinct commits and active records. An incomplete observation cannot certify zero writes.

在「换模评测」→「检查最终答复」→「从文件复核工具调用」选择原始消息，再打开「实际写入了几笔？」。上轮的接续面板发现相同提议时，也可按「核对执行回执」直达所选调用。复核只读本机文件，不连接业务系统，不重放工具，不请求模型。

## 从最少的材料开始

| 手里有什么 | 可以回答的问题 | 下一步 |
| --- | --- | --- |
| 模型答卷或宿主消息 | 同一轮有几项同名同参的提议、各在什么位置 | 选中调用，找已有的脱敏回执 |
| 执行回执 | 有哪些批准和派发，重试有没有明确来源，见过几笔独立提交 | 确认操作号路径，如 `/order`，查看授权与业务字段 |
| 保存的状态查询 | 是否存在第二笔、撤销后还剩几笔 | 核对只读、页齐、已稳定、时效和授权范围 |
| 可选 OTLP 轨迹 | 是否有前序缺口、并行分支、采样遗漏和冲突 | 按位置查看原始材料，轨迹条数不能直接代替写入数 |

例子见[可运行样例](../tests/fixtures/lineage-sample.ts)。A 同轮提出两次，选中第一项后导入一条派发和一笔完成记录，查询也只找到这一笔。只有原始提议时，批准、派发和提交显示未知。示例 B 提议减少到一次，宿主却重试了，派发两次而有效记录仍为一笔。两侧比较需先确认任务，并核对工具、权限、重试策略、原始参数及观测范围。

- 「定位缺口」后按 Esc 返回。误选文件可预览、取消、撤销。清空执行核对会撤去本轮附件、指针、偏好和临时对照，上层原始答卷另行保留。
- 同时选择本机关联文件和原附件可恢复连接。缺少查询时保留回执，重新确认字段后可查看已观察到的提交。关联文件含文件摘要，限本机使用。跨设备可分享阶段计数或偏好，二者不携带正文、路径、服务位置、操作号和审批凭据。
- 「留作本次复查的对照」只保留当前核对中的最近 32 条合格观察。换资料后按候选、任务、有效策略与相邻轮次判断持续、恢复和复发。缺轮次、重放和未观察分列。离开页面后需重新打开材料。
- 文件中的来源与完整性声明需由操作者核实。匹配摘要说明文件相互对应，无法独立认证签发者或保证业务台账真实完整。未知状态或可能写入时请先找原操作的状态记录。

## 文件接口

目前使用特定的脱敏格式。普通日志、聊天截图和整库导出不能自动转成业务回执。首次接入可先用样例，实际业务需从有权使用的记录中提取以下字段。请勿上传原始账本、认证令牌或业务正文。

1. [调用与关联](../features/benchmark/lineage-receipt.ts)沿用已有工具复核输入。原件外层的 `instance`、`workspace` 及唯一调用 ID 用于核对范围。头部 `sourceDigest` 为原件字节 SHA-256。若另有请求附件，`requestDigest` 使用其原始字节摘要。自含调用记录没有另附请求时，使用原件摘要，不能据此声称核对过独立网络请求。缺少绑定依据的材料只能手选预览，冲突直接阻断。
2. 宿主回执用 `studio.execution.v1`，查询用 `studio.status.v1`。UTF-8 单件最多 128 KiB、最多 512 条事件。JSON 对象包含头部与 `events` 数组。JSONL 第一行只放头部，其后每行一个事件。头部含 `format`、两份摘要、`callId`、`instance`、`workspace`、`tool`。可另带 `coverage`、`permission`、`retryPolicy` 和 `run`。缺少覆盖声明时不能凭日志空白认定零次派发。
3. [事件](../features/benchmark/lineage-types.ts)须有 `kind` 与 `eventId`。只折叠请求、范围、事件号、分片索引及内容一致的重放。派发有独立 `dispatchId`，`retryOf` 指向原派发，`origin` 区分宿主、模型与代理。审批使用脱敏 `approvalId` 和原参数。时间为同一 `clock` 下的整毫秒，审批到期为 `expiresMs`，幂等期限用 `ttlMs`。仅有相似文本或过期不足以认定写入。
4. [业务结果](../features/benchmark/lineage-effect.ts)按确认的 JSON Pointer、作用域、原参数和 `commitId` 核对。`args` 需保留待比对的业务字段与类型。`reuse` 不新增记录，`reverse` 不抹除历史。查询事件含原 `args` 和 `rows`，每行含 `commitId`、`args` 和 `status`。只有 `readOnly`、`fresh`、`settled`、`complete` 都为 true 且无冲突时，空结果才可证明零笔。缺页、查得过早、字段不一致、部分完成等情况分别提示。
5. [轨迹](../features/benchmark/lineage-trace.ts)接受 OTLP JSON 的 `resourceSpans[].scopeSpans[].spans[]` 子集。span 通过 `studio.request_digest`、`studio.instance`、`studio.call_id` 关联，`studio.phase` 表示阶段。不会解析或访问链接。未知、未采样和不完整的轨迹不能证明未执行。
6. [偏好、文件关联](../features/benchmark/lineage-files.ts)与[计数和比较](../features/benchmark/lineage-review.ts)分开生成。导出中的各项 `Unknown` 是该阶段仍有缺口的记录数。部分记录的已见数量会累加，同时保留未知标记。不能将已见合计直接当作完整总数。

## 验收范围

- 01–46 为本地行为与交互检查，覆盖[解析与重放](../tests/lineage-receipt.test.ts)、[轨迹缺口](../tests/lineage-trace.test.ts)、[审批与时钟](../tests/lineage-audit.test.ts)、[业务核对](../tests/lineage-effect.test.ts)和[比较、复发与隐私](../tests/lineage-review.test.ts)。新增 42 个行为测试，已计入定向回归。第三方服务使用合成样例。
- 47 见[五语键盘测试](../tests/lineage.browser.ts)。320 px 下检查定位、Esc 返回、原件更换、撤销、断点恢复、清空和迟到读取。自动检查与真实用户读屏分别验收。
- 48 在本机隔离工作区实际运行 [workspace 工具](../lib/agent/server-tools.ts)、[审批流程](../features/agent/tool-decision-application.ts)及[持久回执](../lib/agent/tool-operation-ledger.ts)。一次追加申请，同一引用并发确认、完成后再确认，三次返回 written / executing / written。回执账本只有一条。另一进程只读原文件，确认一行 37 字节，内容摘要与实际写入回执一致。再将本次实测规范化为脱敏记录核验。这是开发者代跑的本机文件工具集成实测，无模型推理、无生产订单、无第三方写入。一次提议的多次确认与合成示例中的两次模型提议分别记录。
- 49–50 尚缺另一位操作者在另一设备上的独立复核，以及至少五次已确认且去重的真实换模机会。沿用[复访记录](../features/benchmark/FollowUpNotes.tsx)，另核实是否复用了重复写入旧例。代跑、提醒后使用和主动使用分开。未达到门槛不报告比例。

9.210–9.219 是同一兼容性开发预览下的功能分组。未更改公开发行物。
