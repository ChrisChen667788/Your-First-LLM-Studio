# 总分变了，哪道题影响了换模？

接续[上次复核](./continuation-1200.md)。2026-12-28 的三个源码节点各含 50 个开发项。`dev.1` 至 `dev.5` 对应各次版本下的五条验收条件。只有下列三个集成节点保存了完整版本快照。没有逐条创建标签、桌面包或对外发布。

## 按手上的材料选择入口

从「基准测试 → 设备检查」的本机测试区进入个人 JSON 核对。所有文件由用户手动选择。

| 手头已有 | 先看哪里 | 需要留意 |
|---|---|---|
| 两份答案和参考答案 | [双答卷](./dual-batch.md)按编号找新增错误和恢复 | 同分也可能刚好一题变好、另一题变差 |
| 一份完整接口返回 | [回包检查](./reply-inspector.md)看结束状态、正文和工具 | 只有推理过程不代表用户拿到了答案 |
| 上次批查摘要 | [历史摘要](./batch-history.md)比较题量和试算条件 | 同一题量无法证明题目相同。旧摘要缺失的规则保持未知 |
| 只有两个本机服务 | [六道库存题](./inventory.md)生成命令 | 预览不发请求，选择执行后才会做推理。输出文件包含模型可见正文 |
| 决策依赖几道关键题 | [判定面板](./dual-decision.md)标记关键题、调整门槛 | 试算不改严格口径。缺证时不要解释为保留或换模 |
| 工具调用计划 | [工具参数](./tool-expectation.md)按函数和出现次序核对 | 只解析数据，绝不执行模型建议的调用 |
| 第二轮测试结果 | [两轮复测](./stock-repeat.md)对照同一题两次表现 | 两份文件无法证明权重、模板和设备完全相同 |

## 实机结果与边界

在 M1 Max、32 GiB 上使用两个不同的模型配置。A 为 LM Studio 的 Qwen3 0.6B MLX 6-bit，B 为 Ollama 的 Qwen3.5 0.8B Q8_0。先用各三次无结构约束请求检查输出，观察到代码围栏和合法 JSON 内的错误件数。随后两轮启用 JSON Schema，温度 0，单题输出上限 224 token，单路串行。

| 先后顺序 | A 严格通过 | B 严格通过 | B 恢复 | 两侧均错 | 缺证 |
|---|---:|---:|---|---|---|
| A → B | 0 / 6 | 2 / 6 | 1、6 | 2、4、5 | 3 |
| B → A | 0 / 6 | 2 / 6 | 1、6 | 2、4、5 | 3 |

第 1 题数量 9 虽正确，A 没有保留货号 0032。第 3 题 B 的输出格式不合格，严格通过数仍以 6 为分母，但没有两份可判的字段答案。第 2、4、5 题都得到可解析的 JSON，业务值仍然有误。此时换模建议应为**证据不足**。这组固定题可以查错，不能拿来推断服务优劣、用户复用率或请求顺序的因果影响。

身份与中断检查加固后又完整执行 AB 和 BA 各一次，逐题分类与表中一致。四轮共 48 次结构约束请求，加上前期 6 次无约束请求，共 54 次。B 的四个首条完整耗时为 14.470、1.494、100.303、2.919 秒。最长一次发生在并行构建和测试期间，未采集能分离加载、排队和计算的全部数据。随后补充了每 5 秒一次的等待状态，模拟服务验证中断后保留已完成的第一题。未用这组数据做速度排名。

[下一轮 50 项](./next-stock-recovery.md)聚焦中断后的补测、等待与判据复查。

## 版本与实现

| 集成点 | 条目 | 核查方式 |
|---|---:|---|
| 8.29.0-dev.5 | 50 | [首轮计划](./next-reply-review.md)与[完整流程](./reply-workflow.md)，双答卷 25、回包 20、跨组件流程 5 |
| 9.9.0-dev.5 | 50 | [第二轮计划](./next-local-inventory.md)，单份批查摘要和库存试验各 25。默认单份摘要改为 v2，旧工具需显式选择 v1 |
| 9.19.0-dev.5 | 50 | [关键题判定](./dual-decision.md) 20、[调用计划](./tool-expectation.md) 15、[两轮对照](./stock-repeat.md) 15 |

第三组设计受 [LangSmith 逐例对照](https://docs.langchain.com/langsmith/compare-experiment-results) 与 [Promptfoo 确定性断言](https://www.promptfoo.dev/docs/configuration/expected-outputs/deterministic/) 启发。把关键题、最低通过率和可接受回退数显式交给用户。对本地服务而言，[Ollama 的加载等待反馈](https://github.com/ollama/ollama/issues/8757)、[LM Studio 实例回收反馈](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/1796)和 [vLLM 的批次不变性说明](https://docs.vllm.ai/en/latest/features/batch_invariance/)提示我们保留请求次序、首条用时和缺失位置。反馈仅用于构造测试情形，不能据此认定所有版本都存在相同问题。

### 复核命令

```sh
node --import tsx --test tests/{dual-batch,reply-inspector,batch-history,inventory,inventory-cli,inventory-protocol,dual-decision,reply-tool-plan,stock-repeat}.test.ts
npm run typecheck
npm test
npm run build
```

浏览器用例需单独运行。配置 `BENCHMARK_BROWSER_BASE_URL` 指向隔离测试实例，分别运行 Chromium 和 `CONTINUITY_WEBKIT=1` 的 WebKit。模拟回环服务覆盖 vLLM 接口契约。其他硬件、原生读屏、真实 vLLM、独立安装与第二次换模仍需各自验证。
