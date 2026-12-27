# 从单次换模到持续复测

沿用[首次试用与主动复用](./next-200.md)的题单、原答与本机记录。一次换模首先核对两边输入，再看答复能否接入自己的应用。第二次换模时重点查看旧错有没有回来，以及相同等待预算下是否仍能按时答对。

## 到哪里试

| 使用场景 | 入口与结果 | 逐项复核 |
| --- | --- | --- |
| 两边分别能放下多少输入 | 「换模评测」选择题单，填入分词数和可用窗口，检查留给回答的空间。窗口保护默认关闭。 | [2.20–2.29 上下文](./continuation-context.md) |
| 模型答对了，脚本却读不出来 | 在报告的场景中检查 JSON，回到原答的具体轮次。保留原判。 | [2.30–2.39 接入检查](./continuation-answers.md) |
| 排队、首字还是生成拖慢了请求 | 在「设备与并发测试」本地导入已有 vLLM 结果，检查有明细支持的计时及缺失项。 | [3.0–3.9 并发](./continuation-capacity.md) |
| 刚修好的问题是否再次出现 | 在换模报告中沿用同一题单的保存关系，核对最近 2–8 次，估算选中题和正式复测的调用量。 | [3.10–3.19 连续复测](./continuation-trail.md) |
| 业务工具能收到正确的参数吗 | 展开「检查工具调用」，用示例或两份已去敏的响应离线核对。提议调用与执行结果分开。 | [3.20–3.29 工具请求](./continuation-tool-replay.md) |
| 相同题单第二遍为什么更快 | 在设备测试导入本机明细，按相同输入长度观察命中与未命中两组。 | [3.30–3.39 缓存](./continuation-cache.md) |

前四组是本轮原定 200 项。后两组分别来自两轮外部调研，每轮 50 项。每个开发标识定位一项行为与验收方法，未分别建立标签、历史构建或桌面包。源码以 [VERSION](../VERSION) 和工作区内容为准。运行中的旧版本请重新构建，保存时如遇浏览器存储异常，保留当前页面，使用原操作重试，核对归档后再继续。关闭页面会丢失仅在内存中的重试信息。

## 为什么选这些问题

- [LM Studio 模型加载](https://lmstudio.ai/docs/developer/rest/load)与 [Ollama 上下文说明](https://docs.ollama.com/context-length)将上下文作为运行条件。[用户报告](https://github.com/ollama/ollama/issues/14259)提示截断风险。手动估算不能证明整段输入已送达。
- [LM Studio 结构化输出](https://lmstudio.ai/docs/developer/openai-compat/structured-output)与 [Ollama 结构化输出](https://docs.ollama.com/capabilities/structured-outputs)提供生成约束。仍要检查到手的最终正文和下游字段。工具调用还要检查流结束、次数和参数。工具回放不执行动作。
- [vLLM bench serve](https://docs.vllm.ai/en/latest/cli/bench/serve/)提供服务侧压测数据。结合[缺少计时统计的反馈](https://github.com/vllm-project/vllm/issues/73949)，把摘要支持的结论与需要逐请求记录的结论分开。导入文件不会启动压测。
- [LangSmith 实验对比](https://docs.smith.langchain.com/evaluation/how_to_guides/compare_experiment_results)和[Promptfoo 用户反馈](https://github.com/promptfoo/promptfoo/issues/1025)提供比较流程参考。个人复测只沿明确复用关系追溯，题面改变、缺日志、不同设置都要提示。只统计当前题单，不估计全库故障率。

## 迁移设备观测摘要

[SemVer](https://semver.org/lang/zh-CN/)、[LM Studio 更新记录](https://lmstudio.ai/changelog/)、[Ollama 发行记录](https://github.com/ollama/ollama/releases)与 [vLLM 发行记录](https://github.com/vllm-project/vllm/releases)可用于核对版本表达。这里的主版本取决于外部约定是否改变，兼容功能使用次版本，修复使用修订号，开发预览用 X.Y.Z-dev.N。公开发行另行验收。

设备测试的**分享摘要**默认 schema 从 `first-llm-studio.device-observation.v1` 改为 `first-llm-studio.device-observation.v2`。原始收据、私有逐题明细与 vLLM 导入文件保持各自格式。分享摘要不能重新导入充当原始测量。

| 读取目的 | 旧接口 | 新接口 |
| --- | --- | --- |
| 计划窗口完成且没有中止 | complete | windowsComplete |
| 固定并发每窗达到目标并有可用结果，计划包含定时流量时还要有相应记录 | 无 | complete，仍需单独看正确性和排队拒绝 |
| 请求的并发与观察到的峰值 | fixed[].inFlight 只表示目标 | requestedInFlight、observedPeak、reachedWindows |
| 计划量与派发量 | 另查原表 | fixed[].planned、dispatched |
| 内存压力 | pressureObserved 只在全程有读数且峰值正常时为真 | pressureObserved 表示有读数，pressureCoverage 区分 none、partial、complete，pressurePeak 为上报峰值或 null，stoppedForPressure 表示触发中止 |
| 等待和定时负载 | 计时可选 | 打开计时才提供 firstVisible 的来源和慢窗中位数、包含排空时间的每分钟量口径及计划期量。队列拒绝另见 scheduled.queueRejections |

旧消费者可以在分享面板显式选择 v1。接收端应先识别 schema，再映射字段，缺失数据保留未知。分享前预览，计数和运行条件也可能具有识别性。私有明细、原始回答和密钥不要上传。

## 复核边界

在 Node 22 下执行 `npm test`、`npm run lint`、`npm run typecheck`、`npm run build`。使用隔离数据目录启动构建后，为 `npm run smoke:ci-routes` 设置 BASE_URL，为 `npm run test:analysis-ui` 设置 BENCHMARK_BROWSER_BASE_URL。浏览器测试使用构造数据，服务测试使用回环夹具。已有本机记录可以回放，不能据此推算另一台电脑的上限。

真实用户仍需至少五次可确认的换模机会，分别记录主动回来、经提醒回来和未复用。没有换模机会不能计为流失。其他 Mac、Windows、Linux、真实 LM Studio 与 vLLM、20B–35B MoE、安装升级和人工读屏仍要分项补证。
