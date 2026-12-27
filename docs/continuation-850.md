# 重复测试中，哪些变化能影响选型

承接[前 100 项开发](./continuation-800.md)，这批按 10 个兼容更新系列组织 50 项预览行为。四个入口沿用已有本机报告，不上传原始问答。没有新增不兼容的默认格式。

| 开发范围 | 需要解决的问题 | 验收入口 |
|---|---|---|
| 6.15–6.16 | 同一道题第二次是更快答对了，还是更快答错了？ | [本机并发报告](./cycle-load-repeat.md) |
| 6.17–6.18 | 有多少请求失败，哪些有明确的 HTTP 状态，负载是否真的一致？ | [vLLM 报告](./cycle-vllm-review.md) |
| 6.19–6.21 | 上次 LoRA 改对的题这次还对吗？两份记录是否适合直接配对？ | [LoRA 双次复查](./cycle-lora-pairs.md) |
| 6.22–6.24 | 输入与缓存计数何时缺失，哪些变化可能来自样本或排队差异？ | [设备测试的缓存复核](./cycle-cache-review.md) |

## 选题依据

[LM Studio 用户报告](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2320)提到重复处理前缀。[Ollama 用户报告](https://github.com/ollama/ollama/issues/2068)记录了重复提示后输入计数缺失的现象。这些是特定环境下的线索，没有用于估计当前故障率。重复并不一定更快，缺字段也不能推断缓存命中。

[vLLM 的测试说明](https://github.com/vllm-project/vllm/blob/main/docs/benchmarking/cli.md)提醒同一服务反复测试时可能复用前缀。[Promptfoo 的缓存说明](https://www.promptfoo.dev/docs/configuration/caching/)还涉及直接复用输出。服务端前缀缓存、客户端复用答案、模型重新生成相同文字要分开看。Studio 依据可观测字段做配对，缺少服务端计数时只显示时间和判分变化。

先在原机器、同题、同参数下复测。若目标是复查新设备，另记录设备、推理端版本、上下文、量化、并发与冷暖状态。稳定重现的失败可以加入个人回归集，单次速度改善不足以支撑换模。
