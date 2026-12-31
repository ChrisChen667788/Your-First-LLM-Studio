# 9.209.0-dev.1 · 下一轮请求带上结果了吗？

[开发路线](./development-roadmap.md) · [逐项验收](./handover-next.md) · [下一轮计划](./lineage-next.md)

**Follow a tool result into the next request.** In /benchmarks/upgrade open **Check final replies** → **Review tool calls from files**. Load the host transcript, expand **Did the next request include the result?**, select a call and open the request sent immediately afterwards. Inspect the earliest missing stage. Esc returns to the locating button. Review runs locally without retrying the action. A matching reply does not establish what the model received.

## 先找两份文件

1. 进入「换模评测」→「检查最终答复」→「从文件复核工具调用」。A 选取**包含上次工具回传的宿主记录**。展开「下一轮请求带上结果了吗？」，选中具体调用，再打开**紧接着发出的请求**。重名文件不作为关联依据。角色有多种可能时先确认用途。
2. 按「定位缺口」跳到第一处待核环节，Esc 回到按钮。可从原件位置查看消息和行号。换文件有预览、取消和撤销。仅有引用时先找前序响应。选择兄弟分支只能查看另一条路径。
3. 结果内容有变化时，展开字段核对。比如订单号从 `/order` 移到 `/data/order`，须确认这两个路径仍然对应。字符串 `"0012"` 与数字 `12` 不同。旧判据只提供路径和类型候选。摘要与脱敏需要明确声明，额外转义不自动修复。
4. 已收到工具结果但答复又要求提交时，先确认原操作状态。写入可能成功但回包丢失。相同调用和缺少上下文可以同时出现，两者之间的因果关系仍待核实。这里不会执行工具、重发请求、调用裁判或在线取回会话。

| 手里有的材料 | 可以确认 | 还不能确认 |
| --- | --- | --- |
| 工具返回与请求原件 | 客户端记录里是否有结构化角色、参数、返回及其位置 | 服务是否保存、重建或截断了消息 |
| 前序响应和父引用 | 文件可还原的父链、缺口、分叉及冲突 | 服务恢复了哪条分支 |
| 对应的服务接收、模板和分词记录 | 每一层保留的内容，有映射时定位裁剪 | 模型是否理解了结果、重复的原因 |
| 同一请求的答卷 | 按已有末答判据试评，观察同名同参的再次提议 | 业务系统实际执行次数 |

## 原件要求与复用

- [请求读取](../features/benchmark/handover-request-parse.ts)涵盖 Chat Completions、Ollama、Responses、LM Studio 和 Promptfoo 的指定 JSON 结构。支持的字段见[协议回归](../tests/handover-request.test.ts)。引用 ID 只能关联记录，普通文字内的工具示例不当作结果。每份 UTF-8 文件最多 128 KiB，前序响应一次最多 32 份。替换前序时应重选整组。请勿在原文件中放入认证凭据。
- [可运行样例](../tests/fixtures/handover-sample.ts)中 `host`、`raw`、`server`、`answer` 按此顺序使用。原请求可有 `request` 外层及 `requestId`、`service`、`instance`、`session`、`atMs`。元数据应来自原始采集，事后补写无法证明来源。不要为通过验证而改写历史文件。
- [服务端记录](../features/benchmark/handover-input-file.ts)为本项目约定的 `studio.handover-input.v1`，需要另外提供。`digest` 为完整请求文件的 SHA-256，换行、BOM、空格变化会导致不匹配。请求号、服务实例及可比时段须一致，时间为整毫秒。`received` 是接收消息，`rendered` 需要模板版本、文本及分段，`effective` 包含分词器、渲染和输入 token、消息范围与保留区间。消息序号从 1 起，区间从 0 起、左闭右开，文本按 UTF-16，分词按 token。只有配置窗口或超限估计时不指认裁剪。重复开销按可证实的输入与同一时钟计算，未知保持空缺。
- [答复与对照](../features/benchmark/handover-check.ts)允许手选答卷做预览。`studio.turn-answer.v1` 使用 `requestDigest` 和 `response` 绑定答卷。缺少绑定时不将该答卷或其中的重复提议计入阶段统计。摘要能检查文件配对，不能认证操作者和模型。正确的末答不会填补前面缺失的记录。
- 比较 A 和 B 时先核对任务、工具和业务结果，检查系统指令、工具策略、采样参数与字段映射。当前严格对齐要求不同请求，且同服务实例、模板、分词器、渲染内容、有效 token、加载窗口与预留一致。跨实例、缺材料或策略有变时保留各自结果，暂停模型归因。
- [隐私与文件交接](../features/benchmark/handover-files.ts)分三种。`studio.turn-review.v1` 仅存复核偏好。`studio.turn-files.v1` 含摘要，只适合本机保存。再打开时先选宿主，再选关联文件和对应原件，单次最多 36 件。字段映射、人工关联要重新确认。`studio.turn-counts.v1` 只导出本次所选记录的阶段计数。清空接续核对保留原宿主，退出工具复核后重新选取。

## 本机结果与限制

- **01–46** 见[请求](../tests/handover-request.test.ts)、[字段](../tests/handover-field.test.ts)、[服务输入](../tests/handover-input.test.ts)、[关联与分享](../tests/handover-check.test.ts)。本轮新增 37 个行为测试，包含在 621 个定向测试内。另有 22 个复访与决策回归。合成材料覆盖分支、同号冲突、多重转义、裁剪、错配、迟到读取、重放和授权边界。未进行第三方服务兼容性认证。
- **47** [新流程](../tests/handover.browser.ts)与[上轮入口](../tests/recheck.browser.ts)通过 Chromium、WebKit 五语 320 px 回归。包含加载脚本延迟、键盘跳转和返回、视口溢出与面板自动可访问性检查。使用本地构建与隔离数据，导入期间无页面请求。未进行人工读屏验收。
- **48** 2026-12-16 的 W11 原件记录了工具回传，缺当时的下一轮请求。2026-12-30 在 M1 Max 32 GiB 上，以同一份历史消息新发一次本机 Ollama 0.31.1 请求，使用 Qwen3.5 0.8B Q8_0，加载窗口 4096。客户端实测 3832 ms，服务报告输入 1019、输出 42 token。原件与这次实际请求的第 3–4、5–6、7–8、9–10 条消息逐对核验，四处结果文本逐字节一致。模型复述了原操作号、城市和金额，未提议新调用。两种浏览器都停在服务接收证据缺口。审批、写入、断线均为历史模拟，新推理没有执行工具。没有推断历史请求、服务内部保留范围或普遍错误率。
- **49–50 待外部证据**。另一操作者需在另一设备独立核对同一份脱敏材料。通过已有[复访记录](../features/benchmark/FollowUpNotes.tsx)核对本人首用、真实新候选、首次主动复用时间及重复机会。提醒后使用和代跑分列。未收到足量真实记录，达到五次已确认且去重的机会后才计算比例。

本轮为一个兼容性开发预览。保留原有工具复核入口和文件格式，未变更公开发行物。
