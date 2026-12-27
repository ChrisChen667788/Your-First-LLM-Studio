# 第二批 50 项 · 怎样分清服务成功、答案可用和模型答对

[LM Studio 的用户报告](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/1602)和 [Ollama 的视觉请求案例](https://github.com/ollama/ollama/issues/16184)都提到有思考内容却没有最终正文。[vLLM 用户报告](https://github.com/vllm-project/vllm/issues/48663)提示标记可能是 JSON 的正常文本；[LiteLLM 的用户反馈](https://github.com/BerriAI/litellm/issues/25389)涉及结束后独立到达的使用量。它们是复核场景，不能代表各后端的当前故障率。对照 [Ollama Thinking](https://docs.ollama.com/capabilities/thinking)、[vLLM Reasoning Outputs](https://docs.vllm.ai/en/latest/features/reasoning_outputs/) 和 [LM Studio 返回对象](https://lmstudio.ai/docs/developer/rest/chat)。不展示、存储或推断思考正文。只能报告独立字段是否存在和服务声明的计数。

以下每组按从左到右的顺序规划 5 个开发预览。对照用户保存的响应，严格区分“有最终正文”“完整交付”“满足任务规则”。保留历史评分。实际实现及限制以分项复核表为准。

| 系列 | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| 4.0 设备收据迁移 | 新默认原始摘要 v2 | 旧版显式开关 | 当前界面说明双读 | 本地降级副本 | 严格复读降级文件并列出丢失信息 |
| 4.1 交付协议 | OpenAI 最终响应 | Ollama 原生响应 | LM Studio 原生响应 | 多候选歧义 | 错误封装 |
| 4.2 流完整性 | SSE 分帧 | NDJSON 分帧 | 跨响应混接 | 拒绝缺尾和尾部追加 | 结束后独立用量 |
| 4.3 正文识别 | 仅思考 | 空白 | 拒答 | 工具交接 | 保护 JSON 内标签 |
| 4.4 结束和预算 | 长度上限 | 过滤 | 结束标识缺失 | 非法计数 | 报告的思考与生成数量 |
| 4.5 用户自查 | 从样例开始 | 粘贴本地响应 | 格式与结束诊断 | 只读计数 | 关闭清除输入 |
| 4.6 配对检查 | 双端对照 | 比较变化 | 交换两侧 | 识别不可比较性 | 重置与防误覆盖 |
| 4.7 历史评测 | 分析全部轮次 | 比较两端失败原因 | 区分未知错误 | 识别存档截断 | 区分短答案与无正文 |
| 4.8 定位与恢复 | 只看未交付 | 按原因筛选 | 只看新丢失 | 按题序回看 | 跳到对应原答 |
| 4.9 汇总与复查 | 区分新恢复 | 区分两侧都未交付 | 有效分母 | 显示计数预览 | 隐去题目和答案导出 |
