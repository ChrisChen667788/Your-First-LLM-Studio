# 6.14 开发预览 · 复测的结果能否复用

这轮从 5.24.0-dev.6 接续。100 个开发预览编号合并为四组集成工作，按行为编排，未单独发布 100 份软件。版本只用于定位已实现的变化。独立验收需要真实用户、实际模型文件和对应硬件。

| 版本 | 用户能够核对的结果 | 逐项复核 |
|---|---|---|
| 5.25–5.29 | 第一次比较卡在哪里、第二次有没有沿用旧错、未回复会怎样影响判断 | [首次与复访](./cycle-field.md) |
| 6.0–6.4 | 提高并发后，按时答对的请求有没有增加，未派发、超时与格式错误分别有多少 | [本机并发与 v1 迁移](./cycle-capacity.md) |
| 6.5–6.9 | 两台机器的配置差异、复测人员、逐题变化与大模型内存余量 | [复测与内存](./cycle-replica.md) |
| 6.10–6.14 | 两名评审是否认同、哪些任务缺证据、LoRA 只是改进格式还是改善了业务值 | [盲评与训练效果](./cycle-quality.md) |

## 为什么要区分请求成功和任务成功

[LM Studio 的并行说明](https://lmstudio.ai/docs/app/advanced/parallel-requests)把请求并发与引擎的批处理能力分开。[Ollama 的并发说明](https://docs.ollama.com/faq)还涉及排队和内存占用。[vLLM 的服务测试](https://docs.vllm.ai/en/latest/cli/bench/serve/)支持按时延目标统计有效吞吐。[用户提出的 SLO 报告需求](https://github.com/vllm-project/vllm/issues/60414)提醒我们，只有一个吞吐数难以看清达标比例。Studio 额外核对答案和截止时间，保留所有计划请求作为分母。

[LM Studio 混合架构的估算反馈](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/1862)和 [Ollama 用户的 MoE 驻留疑问](https://github.com/ollama/ollama/issues/12615)促使我们把估算条件显示在页面上。未知架构只估算权重，配置相同的两台机器也需分开确认。这些反馈用于挑选测试场景，无法推断当前产品的普遍故障率。

[Promptfoo 的评审流程](https://www.promptfoo.dev/docs/usage/web-ui/)能按失败和差异定位样本。[MLX-LM 的 LoRA 指南](https://github.com/ml-explore/mlx-lm/blob/main/mlx_lm/LORA.md)区分训练数据、验证和适配器。Studio 的重点是把同源译本合并观察，分开显示格式修复、可比较内容和回滚结果。需要真人判断的材料保留待复核标记。

## 本机记录与外部缺口

- 在 M1 Max 32 GiB 上，LM Studio 运行 Qwen3 0.6B MLX 6bit。两组公开合成工作负载各用 1、2 路，每档 8 次，另做预热。32 个计时请求完成，1 个满足严格输出。它只说明该模型在这一小组合成任务上的表现。
- 沿用[上轮训练](./maturity-524.md)的适配器。新增五种语言 6 道题，对应 5 个来源和 3 个种子，18 次配对与卸载回滚通过。严格匹配从 0 次升至 12 次。基座全部未能解析，字段值没有可比较的配对。自选留出材料还需确认与训练和挑选检查点独立。
- 本机有一次受内存警告保护的自测在预热前停止。保留停测记录，不计入成功样本。公开招募仍待真实反馈，至少 5 位已核实的参与者各有一次真实机会后再评估复用率。
- 当前缺少真实 vLLM、异机 Mac、Windows、Linux、20B–35B MoE 和独立母语评审验收。请按[公开复测路径](./community-testing.md)提供匿名反馈。原始模型报告可能含可关联的摘要与时间，公开交流请使用计数分享。
