# 本机自测的提示缓存计数

在 `scripts/local-device-check.mjs` 中，预热和正式请求共用采集逻辑。保留汇总里的 `warmup.cachedTokens` 和本机明细里的 `stages[].rows[].cachedTokens`，不新增报告字段。每条记录独立判断。有效的 0 表示服务报告未复用输入词元，`null` 表示无法确认。只有通过终止、身份和正文检查的响应才保留缓存观测。答题是否正确由原有判分器单独判定。

## 协议依据

- [Ollama 原生响应定义](https://github.com/ollama/ollama/blob/main/api/types.go) 将 `prompt_eval_cached_count` 定义为可缺省的整数指针。对应输入总数取 `prompt_eval_count`。
- [OpenAI Chat Completions 用量定义](https://github.com/openai/openai-python/blob/main/src/openai/types/completion_usage.py) 区分缓存读取与写入。输入总数取 `usage.prompt_tokens`，复用量取 `usage.prompt_tokens_details.cached_tokens`。[Ollama 兼容层](https://github.com/ollama/ollama/blob/main/openai/openai.go) 也会将原生计数映射到这组字段。

采集沿用原有请求参数，部分兼容端点不会随流返回用量。此时显示未知。不能从首字快慢、预热次数或输入字符数推算缓存命中，也不能用这些记录单独证明性能变化由缓存引起。

## 开发与复核清单

下表记录源码迭代。运行 `node --import tsx --test tests/local-device-check.test.ts`，可按相同编号找到各项回归测试。测试使用本机回环模拟响应，并通过现有汇总及逐请求明细读取器复核。真实服务、具体引擎版本和跨设备缓存表现仍需单独验证。

| 开发编号 | 行为 | 复核场景 |
| --- | --- | --- |
| v3.30.0-dev.1 | 读取 Ollama 完整响应的原生计数 | 预热 4、正式 28，非流式首字留空 |
| v3.30.0-dev.2 | 从原生 NDJSON 结束帧补齐计数 | 先收到正文，再收到 17 个缓存词元，保留首次可见时间 |
| v3.30.0-dev.3 | 完整 Chat Completions 响应仅统计读取量 | 同时给出读取 5、写入 23 时保留 5，只有写入时留空 |
| v3.30.0-dev.4 | SSE 在回答结束后接收独立用量帧，等待流完整结束再记账 | 相同正文和计数，缺失终止标记的一次保留 incomplete，缓存留空 |
| v3.30.0-dev.5 | 按请求协议隔离字段，防止从另一套协议误取数据 | 同包出现两种计数只选本协议，只有另一协议时留空 |
| v3.31.0-dev.1 | 区分未上报、显式空值和零，不沿用预热值 | 两种协议都依次得到未知、未知、0 |
| v3.31.0-dev.2 | 缓存量和输入总数都要求非负安全整数 | 负数、小数、字符串、布尔值、容器和越界数均不形成缓存证据，正确答案仍有效 |
| v3.31.0-dev.3 | 仅接受有输入总数且复用量不超过总数的记录 | 缺总数和 10/9 均留空，9/9 和 0/0 保留原始计数，不计算零分母比例 |
| v3.31.0-dev.4 | 可跨帧配齐总数与复用量，重复相同计数只记一次 | 任一计数前后冲突或先无效后有效时保持未知，不按最后一帧覆盖 |
| v3.31.0-dev.5 | 防止重复字段和浮点解析舍入伪造整数证据 | 转义后的同名键、下溢至 0 和舍入至 4 的小数均留空，字符串中的类似字段不生效 |
