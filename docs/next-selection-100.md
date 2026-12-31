# 从自己的第一份题单到下一次换模 / Choosing a model twice

2026-12-29 · [上轮验收](./stock-acceptance-validation.md) → `9.59.0-dev.1` 集成源码预览 · [工程验收](./selection-100-validation.md)

这批工作集中解决四件事。第一次不必手写题包。比较等待时间时不把加载误当成推理。第二次选型时先看原候选有没有自己变差。最后，把真人复访和测试记录分开核对。100 个序号用于追踪行为与验收，按 20 条兼容功能线组织，共用一个源码预览。旧文件继续可读，未改动正式发布及桌面包。

## 版本与实施顺序

每一行包含五个开发项。点编号查看逐项行为和验收条件。

| 版本线 | 编号 | 交付给使用者的变化 |
| --- | --- | --- |
| 9.40 | [01–05](./selection-first.md) | 录入业务情景、原文、同源关系和必过题 |
| 9.41 | [06–10](./selection-first.md) | 设置多字段，区分货号、数量和布尔状态 |
| 9.42 | [11–15](./selection-first.md) | 查看实际题面，用历史回答试判，定位不合格字段 |
| 9.43 | [16–20](./selection-first.md) | 整理 1–12 题，去重、修订、撤销移除，查看双侧成本 |
| 9.44 | [21–25](./selection-first.md) | 采用本机题单，交付失败时保留草稿 |
| 9.45 | [26–30](./selection-startup.md) | 识别冷暖两侧，追溯原始配方和模型制品 |
| 9.46 | [31–35](./selection-startup.md) | 拒绝身份或配方不符、计时矛盾及压力异常的对照 |
| 9.47 | [36–40](./selection-startup.md) | 分别看加载、首字、整次探测、正式首窗与按时正确率 |
| 9.48 | [41–45](./selection-startup.md) | 追加成组的独立运行，排除重复，检查多组方向 |
| 9.49 | [46–50](./selection-startup.md) | 估计额外请求及时间上限，导出汇总 |
| 9.50 | [51–55](./selection-replay.md) | 保留初测 A、B 与期望行，加入新跑的 B′ 和 C |
| 9.51 | [56–60](./selection-replay.md) | 按题号核对乱序、缺答与格式，识别同分异答 |
| 9.52 | [61–65](./selection-replay.md) | 分辨基准波动、旧错恢复、持续错误和曾修好后再次失败 |
| 9.53 | [66–70](./selection-replay.md) | 从风险最高的题开始，定位原文和减少重测次数 |
| 9.54 | [71–75](./selection-replay.md) | 分开保存含答案的本机参考子集与仅含计数的汇总 |
| 9.55 | [76–80](./selection-return.md) | 合并查看关联冲突和文件副本 |
| 9.56 | [81–85](./selection-return.md) | 定位首用、复访回答、运行凭据及授权方面的差异 |
| 9.57 | [86–90](./selection-return.md) | 返回原冲突文件修正，撤销后重新核查 |
| 9.58 | [91–95](./selection-return.md) | 对每位参与者说明缺少什么证据 |
| 9.59 | [96–100](./selection-return.md) | 明确核查范围，跳转待确认记录，保护小样本与个人信息 |

## 选择依据

- [LM Studio 0.4.32](https://lmstudio.ai/changelog/lmstudio)已改进连接和下载恢复。本轮不接管下载器。[用户报告 #2476](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2476)反映特定请求顺序下的结构化输出问题。对换模判断更有用的是保留原答，并在第二次比较时重跑原候选。
- [Ollama 0.40.26](https://github.com/ollama/ollama/releases/tag/v0.40.26)涉及 MLX 缓存和流式响应。[格式反馈 #18441](https://github.com/ollama/ollama/issues/18441)已关闭，不视为现行通病。本机 0.31.1 的历史计时也不能代表新版。本轮按计时来源和模型驻留状态拆开看。
- [vLLM 0.36.0](https://github.com/vllm-project/vllm/releases/tag/v0.36.0)继续改进推理性能和缓存。[用户反馈 #48863](https://github.com/vllm-project/vllm/issues/48863)描述特定推理配置下的空正文。复查答卷时保留缺口，无法判定时不推断成性能或质量改进。
- [Promptfoo 断言](https://www.promptfoo.dev/docs/configuration/expected-outputs/deterministic/)及[已关闭的失败重试请求](https://github.com/promptfoo/promptfoo/issues/1597)已覆盖单轮验证或重试。此处优先处理换候选时哪些失败值得重测、如何减少请求和避免重复计算。

上游反馈只用于选择测试场景。未将特定版本的现象推广到整个后端，也没有把任何上游服务标记为本机已验收。

## 独立保留的验收

[上轮第 50 项](./stock-acceptance-validation.md)的本人换模机会仍需真实记录。本轮第 50 项属于冷暖复测工程检查，两者分开计数。下一次真实机会须如实记录有无复用、是否经提示。至少五名符合条件、去重且已核实的参与者才展示比例。等待期间无需建立虚拟用户。跨设备、独立操作者、读屏、真实 LM Studio 和 vLLM、大尺寸 MoE 保留各自实测。

## English guide

Use the extraction form on the model selection page to prepare a local set. In Device check, load a cold run and its resident repeat in Startup diagnostics. For answer review, keep the original A/B pair and add a fresh B and a new candidate C. The reference subset includes expected answers. The separate counts file omits them. Follow-up inspection helps locate record conflicts without changing the participation threshold.
