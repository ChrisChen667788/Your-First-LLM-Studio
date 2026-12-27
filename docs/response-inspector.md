# 如何复核已保存的响应

把单个服务响应交给 [inspectResponse](../features/benchmark/response-inspector.ts)。本地只读处理，无网络、存储、渲染原文或执行工具的行为。结果只有枚举、布尔值及两项服务自报的计数。正常结束、存在非空最终正文且没有拒答或工具交接，才记为已交付。是否答对仍需任务判分。该检查不会重写历史成绩。

输入最多 128 KiB（UTF-8）、嵌套 32 层、1024 个事件。重复键（含转义）、非法 Unicode、混接、超过上限及未知结构均停止判定。服务未给出标识时不能验证来源。独立思考字段只判断是否非空，不猜测其他字段的含义。请先移除请求头、令牌等无关数据。

协议参考 [LM Studio 响应](https://lmstudio.ai/docs/developer/rest/chat)、[LM Studio 流事件](https://lmstudio.ai/docs/developer/rest/streaming-events)、[Ollama Chat](https://docs.ollama.com/api/chat) 和 [vLLM reasoning](https://docs.vllm.ai/en/latest/features/reasoning_outputs/)。以用户保存的字段为准。原生 LM Studio 的聚合输出即使有正文，缺少明确停止原因时仍保留为未确认。

## 分项复核

[测试](../tests/response-inspector.test.ts)按表中顺序用各组第 1 至 5 项标记。运行 `node --import tsx --test tests/response-inspector.test.ts`。这些是协议样本检查，实际服务和硬件仍需单独复核。

| 开发预览 | 处理对象 | 可复核的行为 |
| --- | --- | --- |
| v4.1.0-dev.1 | Chat Completions | 接受单候选文本和类型化正文块，结果无响应原文 |
| v4.1.0-dev.2 | Ollama | 分别接收 chat 与 generate 终帧 |
| v4.1.0-dev.3 | LM Studio | 分析原生 output 数组，区分正文与思考 |
| v4.1.0-dev.4 | 多候选 | 拒绝按数组顺序猜测用户收到哪条答案 |
| v4.1.0-dev.5 | 错误封装 | 同时出现错误和正文时优先报告错误 |
| v4.2.0-dev.1 | SSE | 按事件解析注释、多行 data 和原生聚合结果 |
| v4.2.0-dev.2 | NDJSON | 识别逐行 Ollama 流和无新正文的结束行 |
| v4.2.0-dev.3 | 混接 | 不合并不同响应标识或协议 |
| v4.2.0-dev.4 | 末尾边界 | 拒绝缺尾、追加响应及结束后追加正文 |
| v4.2.0-dev.5 | 独立用量 | 允许结束原因之后、DONE 之前的一帧独立用量 |
| v4.3.0-dev.1 | 仅思考 | 仅独立思考字段非空时保留单独状态 |
| v4.3.0-dev.2 | 空白 | 空串和空白字符不计为正文 |
| v4.3.0-dev.3 | 拒答 | 显式拒答即使伴有正文，仍保留拒答状态 |
| v4.3.0-dev.4 | 工具 | 标记工具交接，不调用工具 |
| v4.3.0-dev.5 | 文本保护 | JSON 字符串中的标签和同名计数字段按原文处理 |
| v4.4.0-dev.1 | 达到长度 | 保留可见正文的存在信息，单独标明截断 |
| v4.4.0-dev.2 | 内容过滤 | 与拒答分别标记 |
| v4.4.0-dev.3 | 结束未知 | 缺少或无法识别结束原因时不确认完整交付 |
| v4.4.0-dev.4 | 计数失真 | 越界、小数或互相矛盾的计数作废，保留正文结论 |
| v4.4.0-dev.5 | 独立计数 | 接受显式零值，不从总数推断思考数量 |
