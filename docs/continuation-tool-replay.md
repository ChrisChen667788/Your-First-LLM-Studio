# 换模型前先回放工具请求

第一次评估和前几次复测可以从最终答复判断效果。一个接日历、库存或查询工具的应用还要回答另一个问题。调用名称、次数和参数是否能被下游正确消费？W11 只在内存里验证了一个业务流程。本轮单独检查用户保存的模型回复，不能证明工具已经执行，也不能证明业务动作成功。

[LM Studio 工具调用](https://lmstudio.ai/docs/developer/openai-compat/tools)和 [Ollama 工具调用](https://docs.ollama.com/capabilities/tool-calling)给出两种常见接口。[vLLM 的工具解析器说明](https://docs.vllm.ai/en/latest/features/tool_calling/)以及用户反馈 [#36654](https://github.com/vllm-project/vllm/issues/36654)、[#34449](https://github.com/vllm-project/vllm/issues/34449)提示模型、模板和解析器组合可能影响调用。使用者要能看出流是否完整、工具是否正确、参数是否匹配。只检查保存的消息，不推断厂商或模型的普遍故障率。

## 在本机检查

打开[换模评测中的「检查工具调用」](http://127.0.0.1:3011/benchmarks/upgrade#tool-replay)，展开面板，先选「日程改期」。预期是查询周四 10 点，A 给出了 15 点，B 给出了 10 点。点击「交换两侧」核对判断是否随之翻转。随后把一侧响应替换成自己保存的完整消息，检查调用次数、名称和各项参数。

本页只回放模型提出的调用，示例使用模拟数据。预期次数大于零时，每次调用都按同一个工具名和同一份参数对象核对。并行调用能分开还原，但无法给每一项设置不同的预期。两次相同调用会显示重复标记，是否符合预期还取决于指定的次数。只有完整响应才能说明模型没有调用工具。

**隐私范围**　默认收起的是解析后的调用详情。原始响应和预期参数仍显示在输入框中，请先脱敏。屏幕共享前可下载计数摘要，再关闭整个工具面板清空输入。展开或收起摘要不清空输入。

## 开发明细与复核

以下 50 项集成于同一份源码，开发标识用于追溯行为，不代表已独立发行。实现路径相对于 [features/benchmark/](../features/benchmark/)。复核列给出输入与预期，包含自动化用例和可手动复核的边界。解析见 [tool-trace.test.ts](../tests/tool-trace.test.ts)，匹配见 [tool-expectation.test.ts](../tests/tool-expectation.test.ts)，样例与汇总见 [tool-replay.test.ts](../tests/tool-replay.test.ts)，交互与导出见 [tool-replay.browser.ts](../tests/tool-replay.browser.ts)。

| 开发标识 | 新增行为 | 实现 | 验收样本 |
|---|---|---|---|
| v3.20.0-dev.1 | 读取 Chat Completions 最终答复 | tool-trace.ts | 单个 `choices[0].message` 带函数调用且正常结束，识别为 Chat Completions。换成用户发言则拒绝。 |
| v3.20.0-dev.2 | 读取 Ollama 原生最终答复 | tool-trace.ts | `message` 含日语参数且 `done=true`，能还原参数。带缩进的多行 JSON 仍按一份回复处理。 |
| v3.20.0-dev.3 | 分开判断正文和工具调用 | tool-trace.ts | 仅有推理文本和一个调用时，正文显示无，调用数为 1。不把推理文本当作正文。 |
| v3.20.0-dev.4 | 接受明确没有调用的正常回复 | tool-trace.ts | 正常结束、存在可见正文且没有工具请求时返回 0 次。只有空白文字时判为不完整。 |
| v3.20.0-dev.5 | 排除多候选歧义 | tool-trace.ts | 两个候选或唯一候选序号为 1 时停止，不擅自取第一项。 |
| v3.21.0-dev.1 | 解码字符串形式的函数参数 | tool-trace.ts | 参数串解码一次后须为对象。破损字符串和仍需再解码的字符串均不能通过。 |
| v3.21.0-dev.2 | 接收原生对象形式的参数 | tool-trace.ts | 输入嵌套对象和数组，保留字段与类型。名为 `__proto__` 的字段不会展开到顶层。 |
| v3.21.0-dev.3 | 拦截嵌套重名键 | tool-trace.ts | 同一对象中的 `city` 与 `\u0063ity` 视为重复。原生参数和参数串都须拦截。 |
| v3.21.0-dev.4 | 排除无法可靠读取的参数值 | tool-trace.ts | 拒绝数组根节点、溢出、下溢、失真小数及不安全整数。字符串形式的长编号保持原文。 |
| v3.21.0-dev.5 | 核对最终结束原因 | tool-trace.ts | `length`、`content_filter` 或 Ollama 的 `done=false` 均不得当作完整答复。 |
| v3.22.0-dev.1 | 读取 Chat Completions 的 SSE 消息 | tool-trace.ts | 带保活注释、CRLF 换行和结束后用量帧的流，能识别正文且不会多计调用。 |
| v3.22.0-dev.2 | 按调用序号拼接分片参数 | tool-trace.ts | 将城市查询的字段名和值拆在两帧，最终还原「重庆」。缺少后一帧时拒绝残缺参数。 |
| v3.22.0-dev.3 | 分离交错的并行调用 | tool-trace.ts | 先收到序号 1 再收到 0，仍按 0、1 还原各自参数。不同序号复用同一调用 ID 时停止。 |
| v3.22.0-dev.4 | 核对 SSE 双重结束标志 | tool-trace.ts | 缺少 `[DONE]` 或有效 `finish_reason` 时均不判成功。重复结束标志也应拒绝。 |
| v3.22.0-dev.5 | 识别跨响应混接 | tool-trace.ts | 已给出的响应 ID 或模型发生变化，或同一序号改了调用 ID、函数名时，停止拼接。 |
| v3.23.0-dev.1 | 读取 Ollama NDJSON 分行响应 | tool-trace.ts | 正文帧之后允许单独的结束状态行。结束后再追加一份回复须报混接。 |
| v3.23.0-dev.2 | 保留多帧中的完整调用 | tool-trace.ts | 两行各含一个相同的完整请求，保留两条给后续重复检查，不能提前去重。 |
| v3.23.0-dev.3 | 隔离上游服务错误 | tool-trace.ts | 最终 JSON、SSE 和 NDJSON 中出现 `error` 均停止解析，诊断不回显上游错误正文。 |
| v3.23.0-dev.4 | 区分未知格式与零调用 | tool-trace.ts | 仅有 `output_text` 的对象或旧式 `function_call` 报未支持。合法的纯文字回复仍能核对零次预期。 |
| v3.23.0-dev.5 | 限制处理规模 | tool-trace.ts | 每侧限 UTF-8 128 KiB、1,024 个流事件、32 次调用，参数深度上限 32。32 次可读取，33 次或 1,025 个事件须停止。 |
| v3.24.0-dev.1 | 逐次核对工具名 | tool-expectation.ts | `lookup.event` 与 `lookup.Event` 区分大小写。参数相同也应标出名称不符。 |
| v3.24.0-dev.2 | 核对整份回复中的调用总数 | tool-expectation.ts | 要求 1 次却出现 2 次时，单条可以符合，总体必须提示次数不符。 |
| v3.24.0-dev.3 | 检查应当不调用的场景 | tool-expectation.ts、tool-replay.ts | 期望为 0 时无需填写名称和参数。回答只有正文可通过，出现任何工具请求都失败。 |
| v3.24.0-dev.4 | 标出完全重复的调用 | tool-expectation.ts | 同名且参数仅对象键序不同，第二次起计为重复。显式要求两次时可同时显示符合和重复。 |
| v3.24.0-dev.5 | 将无法验证和判断失败分开 | tool-expectation.ts、tool-replay.ts | 缺尾流不计为不匹配。预期次数为负数、小数、33 或含前导零时，暂停两侧判断。 |
| v3.25.0-dev.1 | 定位必需参数缺失 | tool-expectation.ts | 缺少整个嵌套对象只计一个缺失。继承的同名属性不能补足要求。 |
| v3.25.0-dev.2 | 区分字段类型变化 | tool-expectation.ts | 布尔值改成字符串、对象改成数组或非空值改成 null，均计入类型差异。 |
| v3.25.0-dev.3 | 统计嵌套值差异 | tool-expectation.ts | 内层字段类型相同而内容不同，累加值差异。计数不包含键名和原值。 |
| v3.25.0-dev.4 | 按位置比较数组并核对长度 | tool-expectation.ts | 两个收件人互换再新增一项，应有 2 个值差异和 1 个长度差异。 |
| v3.25.0-dev.5 | 支持严格或宽松字段集合 | tool-expectation.ts | 取消「拒绝多余字段」后，嵌套对象的额外字段不再导致失败，缺字段和数组长度差异仍保留。 |
| v3.26.0-dev.1 | 日程改期示例 | tool-replay.ts | 选择「日程改期」，预期周四 10 点，A 提议 15 点，B 提议 10 点，仅 B 符合。 |
| v3.26.0-dev.2 | 无需工具的反例 | tool-replay.ts | 选择「不应调用」，A 仅答复 OK，B 仍请求查询日历，仅 A 符合。 |
| v3.26.0-dev.3 | 跨协议对照示例 | tool-replay.ts | 选择「跨接口同一请求」，Chat Completions 参数串和 Ollama 对象表达同一意图，两侧都符合。 |
| v3.26.0-dev.4 | 编辑每次调用应满足的参数 | ToolReplay.tsx、tool-replay.ts | 仅保留小时字段时，严格模式提示额外字段，允许额外字段后两侧通过。期望参数含重复键时暂停。 |
| v3.26.0-dev.5 | 使用自己的响应替换示例 | ToolReplay.tsx | 编辑任一侧后移除示例选中状态。再选示例先请求确认，选择「保留输入」不丢失文本。 |
| v3.27.0-dev.1 | 双侧共用同一预期并在本机检查 | ToolReplay.tsx、tool-replay.ts | 两侧均有输入且预期有效时分别显示检查结果。示例操作不向 API 提交题目或发起工具执行。 |
| v3.27.0-dev.2 | 只核对一侧 | tool-replay.ts | 留空 A 或 B，仅显示已有侧的结果和「单侧检查」。两侧均空时不显示比较结论。 |
| v3.27.0-dev.3 | 交换响应方向 | ToolReplay.tsx | 日程示例交换后，结论由仅 B 符合变为仅 A 符合。预期内容不变，已显示的解析参数收起。 |
| v3.27.0-dev.4 | 分别清空响应 | ToolReplay.tsx | 清空 A 后保留 B 和预期，进入单侧检查。清空已为空的一侧不可再次触发。 |
| v3.27.0-dev.5 | 恢复初始输入 | ToolReplay.tsx、tool-replay.ts | 「重置全部」清空双侧和工具名，恢复 1 次、空参数对象、严格检查，退出异常筛选与详情显示。 |
| v3.28.0-dev.1 | 逐条列出调用检查 | ToolReplay.tsx | 多次调用按 1 起始编号展示。每项分别标记名称、重复状态以及非零差异数量。 |
| v3.28.0-dev.2 | 只看异常调用 | ToolReplay.tsx | 隐藏符合且不重复的调用。保留重复项及不符项，过滤不改变总体次数判断或摘要。 |
| v3.28.0-dev.3 | 分开显示解析故障和意图偏差 | ToolReplay.tsx、tool-replay.ts | 双侧都有输入时，一侧 JSON 损坏则提示无法比较。结构合法但时间错误时仍能明确判为不符。 |
| v3.28.0-dev.4 | 区分修复、退步和持平 | tool-replay.ts | 把 A 作为参照，核对仅 B 符合、仅 A 符合、两侧都符合和两侧都不符合四种结果。 |
| v3.28.0-dev.5 | 展示两侧识别的协议 | ToolReplay.tsx | 成功解析后分别显示 Chat Completions、SSE、Ollama 或 Ollama NDJSON，同时报告正文有无与调用数。 |
| v3.29.0-dev.1 | 默认不展开解析后的参数值 | ToolReplay.tsx | 载入样例后逐项列表不渲染参数原值。输入框保留原文，不能直接用于公开截图。 |
| v3.29.0-dev.2 | 按需显示规范化请求 | ToolReplay.tsx | 主动勾选后查看工具名和解码后的参数对象。修改输入、切换样例或交换两侧后重新隐藏。 |
| v3.29.0-dev.3 | 预览去除原文的摘要 | tool-replay.ts、ToolReplay.tsx | 展开摘要，缺侧为 null，未核实侧单独计数。不得包含原始消息、工具名、调用 ID、字段名和参数值。 |
| v3.29.0-dev.4 | 保存计数摘要 JSON | ToolReplay.tsx、tool-replay.ts | 下载 `proposed-tools.json`，与预览一致，含 `first-llm-studio.proposed-tools.v1` 标识及 `executed=0`。 |
| v3.29.0-dev.5 | 折叠工具面板时卸载输入 | UpgradeStudio.tsx、ToolReplay.tsx | 用键盘关闭「检查工具调用」后面板内容卸载，再次打开时两侧输入为空，恢复默认条件。 |
