# First LLM Studio

> English | [简体中文](#简体中文)

**Is the new model a better fit for your Mac? Compare it with the one you use every day.**

**新出的模型，值得换掉你 Mac 上现在用的那个吗？拿你常做的事比一轮。**

<p align="center">
  <a href="https://raw.githubusercontent.com/ChrisChen667788/Your-First-LLM-Studio/main/docs/assets/product-tour/everyday/first-llm-studio.mp4">
    <img src="../docs/assets/product-tour/everyday/first-llm-studio.gif" alt="First LLM Studio · Two local models tackle a Python bug and a rescheduled meeting" width="800">
  </a>
</p>

**[Your Daily Model / 默认用哪一个？ · Watch the film · 36s / 观看中文配音版](https://raw.githubusercontent.com/ChrisChen667788/Your-First-LLM-Studio/main/docs/assets/product-tour/everyday/first-llm-studio.mp4)** · [UI replay / 实机回放](../docs/assets/product-tour/everyday/review.gif) · [Results & captions / 六题结果与字幕](../docs/product-film-everyday.md)

The new model fixed a Python bug. Both models got the meeting day wrong. Would you change your default?

新模型修好了代码里的报错，却和旧模型一样，把改到周四的周会记成了周三。你会把它设成默认吗？

---

A local-first LLM studio for Apple Silicon that brings MLX local runtimes, remote API comparison, Agent sessions, Compare Lab, Fine-tune/LoRA, Benchmark, model discovery, Retrieval, Experiments, replay, trace review, runtime recovery, and telemetry into one workspace.

## Try a model on your own tasks

A smaller model might be the one you keep for quick conversations. For meeting notes, you might gladly wait longer for a model that gets every amount and date right. Try a new model size, quantization, or LoRA adapter against a baseline you know. Decide what would earn it a place on *your* machine before you see the answers.

| What matters to you? | What you can try today |
| --- | --- |
| Will it fit my Mac and my usual workload? | In **Models** (`/models`), check hardware-fit hints for a candidate. Then try a document of the length you actually use. A fit estimate is a starting point. |
| Will I prefer its answers? | In **Compare** (`/compare`), give your baseline and a configured candidate the same prompt and settings. For daily chat, judge tone, brevity, and how long you are willing to wait. For extraction, check the values against the source. If “30,000 yuan” comes back as “3 yuan”, that error alone may decide it. |
| Does the result hold across tasks? | In **Benchmarks** (`/benchmarks`), choose built-in evaluation tasks or reuse a prompt set of your own. Repeat runs and review task scores where a scorer exists, completion failures, latency, and throughput. For style, give each answer your own rating for clarity or brevity. |

Start with five prompts from the past week. Include one your current model got wrong. Keep the runtime, prompt, and output limit fixed when testing one change, and note anything else that differs. You may end up keeping different models for chat and document work. [Benchmark task coverage](../docs/benchmark-dimension-coverage.md)

In **Benchmarks → Compare an upgrade** (`/benchmarks/upgrade`), import your tasks, set a call budget and mark must-pass cases. Save a failure to test again next time.

## What’s new on main

- **Run the same tasks again.** Reuse the last comparison, carry forward failures and see which results came from fresh tasks. Estimate the calls needed to fill gaps.
- **Check what changed.** Compare the original answers, time to first text and total wait. Retest a different context limit on the same input.
- **Verify a LoRA adapter.** Compare the base model, the adapter and the model after unloading. Check field values separately from JSON formatting.

[Release notes](../CHANGELOG.md) · [10 local screenshots](../docs/local-evaluation-2026-12-26.md) · [Test your hardware](../docs/device-feedback.md) · [Share feedback](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/19)

Source baseline `1.5.1` · [Public release v0.4.0](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v0.4.0) · [Mac preview v1.1.0-rc.2](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v1.1.0-rc.2)

## Product Surfaces

| Surface | Core workflow |
| --- | --- |
| Agent | Tool-enabled sessions, target catalog, runtime rail, replay, trace review, and embedded Compare entry. |
| Compare | Prompt composer, lane preview, recipe persistence, review drawer, and benchmark handoff. |
| Fine-tune | Datasets, recipes, training, evaluation, adapter proof loops, export, reports, artifacts, and LoRA chart evidence. |
| Models | Community/local model discovery, install verification, hardware fit, runtime profiles, request logs, and idle-unload state. |
| Benchmarks | Run controls, progress, baselines, reports, release evidence, fatal-target skip handling, and regression review. |
| Retrieval | Local knowledge import, chunk inspection, permission-aware retrieval, citations, and grounded query validation. |
| Experiments | Unified session/run timeline, artifact lineage, cross-links, navigation, filters, and retention. |
| Admin | Monitoring/configuration mirror for runtime, queues, provider health, compatibility usage, guardrails, and audit timelines. |

## Use Cases and Value

| For | Work to finish | Value hypothesis to test |
| --- | --- | --- |
| Apple Silicon local-AI builders | Choose a feasible local model and compare configured remote targets with runtime context. | Fewer manual handoffs between model manager, shell, and comparison notes. |
| Agent and tooling teams | Inspect sessions, target/tool state, replay, and comparison handoff. | Faster isolation of model, provider, tool, and runtime causes. |
| Fine-tune practitioners | Trace dataset, recipe, job, checkpoint, report, and adapter relationships. | Less manual artifact reconciliation. |
| Evaluation/platform engineers | Review pinned protocols, scorer replay, baselines, lineage, and release gates. | More reviewable model decisions. |

No measured customer ROI, saved hours, or production outcome is claimed. [Full bilingual positioning and pilot measures](../docs/product-tour-and-positioning-2026-10-06.md).

## Competitive Position

First-party product and model review dated 2026-08-31. **Core** means a primary first-party workflow; **integrated** means available but not the product's deepest specialization; **ecosystem** means normally assembled through adjacent clients or plugins. Vendor benchmark claims are not First LLM Studio evidence.

| Product | Strongest position | Runtime / Model Hub | Agent / RAG | Fine-tune | Evaluation / evidence |
| --- | --- | --- | --- | --- | --- |
| **First LLM Studio** | Evidence-driven local model lifecycle | **Core**, MLX/hardware-aware | **Core**, tools + Compare + ACL/citations | **Core**, recipe/checkpoint/adapter lifecycle | **Core**, Benchmark + lineage + release gates |
| [LM Studio](https://lmstudio.ai/docs/developer/core/server) | Desktop discovery and local serving | **Core** | Integrated via API/tools/MCP | Not primary | Runtime inspection |
| [Ollama](https://docs.ollama.com/api/introduction) | Simple model runtime and packaging | **Core** | Ecosystem; native tool calling | Not primary | Ecosystem |
| [Open WebUI](https://docs.openwebui.com/features/) | Self-hosted team AI workspace | Integrated | **Core**, hybrid RAG/tools/MCP | Not primary | Integrated arena/A-B/ELO/OTel |
| [Jan](https://www.jan.ai/docs/desktop/api-server) | Open-source desktop assistant | **Core** | Integrated agents/projects/MCP | Not primary | Server logs |
| [AnythingLLM](https://docs.anythingllm.com/) | Workspace RAG and agent automation | Integrated | **Core**, flows/skills/jobs | Not primary | Flow/run inspection |
| [Dify](https://docs.dify.ai/en/develop-plugin/getting-started/choose-plugin-type) | Visual AI application delivery | Integrated | **Core**, workflow/Agent/knowledge/plugins | Not primary | Application/run inspection |
| [LLaMA-Factory](https://github.com/hiyouga/LlamaFactory) | Efficient training breadth | Training/inference tooling | Task-focused | **Core**, broad LoRA/QLoRA | **Core** training monitors |
| [ModelScope SWIFT](https://swift.readthedocs.io/en/v3.7/Instruction/Evaluation.html) | China model training and multimodal evaluation breadth | Multi-backend | Task-focused | **Core**, training/multimodal methods | **Core**, EvalScope/OpenCompass/VLMEvalKit |
| [LocalAI](https://localai.io/) | Modular private AI runtime | **Core**, broad backends/hardware | **Core**, agents/MCP/RAG | Integrated | Runtime/control-plane ops |

**2026-12-21 · [18-source review](../docs/competitive-review-2026-12-21.md)** ([Dec 14](../docs/competitive-review-2026-12-14.md) · [Dec 2](../docs/competitive-review-2026-12-02.md)). The same model name can give you a different comparison. Since Dec 15, [Gemini Argon](https://aistudio.google.com/docs/models/gemini-4-argon) routes to Carbon for existing projects and is unavailable to new ones. [DeepSeek](https://api-docs.deepseek.com/updates/) changed the revision behind `deepseek-flash`. Check the served version before reusing scores; these are vendor notices, not local compatibility results.

[Provider response plan](../docs/v6.6.0-v6.6.4-provider-response-lifecycle-plan-2026-10-08.md) · [Response checks](../docs/release-evidence/v6.6.0-v6.6.4-provider-response-lifecycle-2026-10-08.md) · [API, cancellation and URL checks](../docs/release-evidence/v6.6.5-v6.6.9-compat-safety-2026-11-02.md). Distribution `HOLD`; production `BLOCKED`.

**2026-12-21 · [18 项中英对照复查](../docs/competitive-review-2026-12-21.md)**（[12 月 14 日](../docs/competitive-review-2026-12-14.md) · [12 月 2 日](../docs/competitive-review-2026-12-02.md)）。模型名相同，实际版本也可能不同。12 月 15 日起，既有项目请求 [Gemini Argon](https://aistudio.google.com/docs/models/gemini-4-argon) 会转到 Carbon，新项目不能调用 Argon。[DeepSeek](https://api-docs.deepseek.com/updates/) 也更新了 `deepseek-flash` 背后的版本。复用旧成绩前请核对实际版本；这些是厂商公告，不代表本机已通过兼容性验证。

[响应生命周期方案](../docs/v6.6.0-v6.6.4-provider-response-lifecycle-plan-2026-10-08.md) · [响应验证](../docs/release-evidence/v6.6.0-v6.6.4-provider-response-lifecycle-2026-10-08.md) · [API、取消与 URL 安全验证](../docs/release-evidence/v6.6.5-v6.6.9-compat-safety-2026-11-02.md)。分发 `HOLD`，生产 `BLOCKED`。

Keep a failing example, run it against the next candidate and compare the original answers side by side.

## Real Fine-tune / LoRA Evidence

The v0.4.2 public baseline preserves the real local Qwen3 4B LoRA run introduced in v0.4.1:

- Base model: `mlx-community/Qwen3-4B-Instruct-2507-4bit`
- Dataset: First LLM Studio starter 960, split into train/valid/test `816/96/48`
- Training: 816 steps, eval/save every 100 steps
- Peak memory: 3.316 GB
- Latest throughput: 247.4 tokens/s
- Best checkpoint: step 800, `eval_loss=0.066`
- Evidence: manifest, metrics CSV, report, chart JSON/SVG/PNG, checkpoint events, selected best checkpoint, and full archive path

![Qwen3 4B LoRA release evidence](../docs/assets/screenshots/fine-tune-qwen4b-lora-chart.png)

Vector chart: [`fine-tune-qwen4b-lora-chart.svg`](../docs/assets/screenshots/fine-tune-qwen4b-lora-chart.svg). Full evidence directory: [`docs/release-evidence/finetune-qwen4b-lora-2026-07-01`](../docs/release-evidence/finetune-qwen4b-lora-2026-07-01).

## Archived Local-run Evidence (2026-08-30)

The 2026-08-30 archive preserves evidence from the local application running at that time:

- Runtime Fabric: real MLX, Ollama, and llama.cpp passed 3/3 backends, 6/6 contracts, and 42/42 normalized operations.
- Local Server: Ollama 0.31.1 + Qwen3 0.6B passed 15/15 slices with 169 ms average latency.
- Benchmark smoke: Local Qwen3 0.6B completed 3/3 runs at 234.02 tokens/s.
- MATH-500: 500/500 outputs scored and 500/500 evaluator decisions replayed; local accuracy was 32%.
- Fine-tune: the real Qwen3 4B LoRA archive preserves 816 steps and the best checkpoint at step 800.

Metrics, digests, dimensions, and evidence boundaries: [`v3.1.4-high-resolution-live-machine-capture-2026-08-30.md`](../docs/release-evidence/v3.1.4-high-resolution-live-machine-capture-2026-08-30.md). Production promotion remains `HOLD` or `BLOCKED` where independent evidence is absent.

## Screenshots

**Would you wait 2.737 seconds longer for a complete answer?**

Both models found the right sentence. Only 4B returned both required fields. The next record exposed a mistake they shared. Qwen3.5 0.8B vs 4B on one M1 Max, 32 GiB.

[![Side-by-side JSON answers on the same record](../docs/assets/local-evaluation-2026-12-26/answers-en.png)](../docs/local-evaluation-2026-12-26.md)

[See all 10 captures, test conditions and follow-up checks](../docs/local-evaluation-2026-12-26.md) · 2026-12-26

<details>
<summary>Local load check</summary>

![本机 96 次短收据请求，按在途数与固定到达率分别统计](../docs/assets/local-check-2026-12-13/device-check.png)

[Local load checks and sample reports](../docs/development-updates-2026-12-13-followup.md)

</details>

The 2026-10-06 gallery is a `1920 x 1200` capture of the standalone UI with isolated data and machine paths redacted. It shows controls and empty/starter states, not new completed runs. [Manifest and boundaries](../docs/assets/product-tour/2026-10-06/manifest.json).

![Current isolated Agent workbench](../docs/assets/product-tour/2026-10-06/agent.png)
![Current isolated Compare Studio](../docs/assets/product-tour/2026-10-06/compare.png)
![Current isolated Fine-tune Studio](../docs/assets/product-tour/2026-10-06/fine-tune.png)
![Current isolated Benchmark Studio](../docs/assets/product-tour/2026-10-06/benchmarks.png)

[Models](../docs/assets/product-tour/2026-10-06/models.png) · [Retrieval](../docs/assets/product-tour/2026-10-06/retrieval.png) · [Experiments](../docs/assets/product-tour/2026-10-06/experiments.png) · [Admin](../docs/assets/product-tour/2026-10-06/admin.png).

**Archived local evidence, not new 2026-10-06 results:** [Qwen3 4B LoRA chart](../docs/assets/screenshots/fine-tune-qwen4b-lora-chart.png) · [MATH-500 run](../docs/assets/screenshots/math500-reproducibility-performance.png) · [Runtime Fabric](../docs/assets/screenshots/runtime-fabric-live-performance.png) · [Local Server](../docs/assets/screenshots/local-server-live-acceptance.png). [2026-08-30 capture record](../docs/release-evidence/v3.1.4-high-resolution-live-machine-capture-2026-08-30.md).

## Repository

- GitHub: [https://github.com/ChrisChen667788/Your-First-LLM-Studio](https://github.com/ChrisChen667788/Your-First-LLM-Studio)
- [ModelScope](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio)

---

# 简体中文

## 用自己的任务试模型

日常聊天，你可能愿意常驻一个回答简短、起答快的小模型。整理会议纪要时，慢几秒也没关系，金额和日期必须抄对。尝试不同尺寸、量化版本或 LoRA 适配器时，先选一个熟悉的配置作为基线，再定好愿意替换它的条件。

| 你关心什么 | 现在可以怎么测 |
| --- | --- |
| 我的 Mac 带得动日常任务吗？ | 在 **Models**（`/models`）查看候选模型的硬件适配提示，再用一份平时会处理的长文实际跑一遍。适配估算只是起点。 |
| 它的回答合我的习惯吗？ | 在 **Compare**（`/compare`）让基线和已配置的候选用相同设置回答同一道题。聊天时看多久开始回答、语气和篇幅是否合意；抽取任务则对照原文核对字段。如果把「3 万元」写成「3 元」，仅这一条就足以影响选择。 |
| 多跑几题，优势还在吗？ | 在 **Benchmarks**（`/benchmarks`）选择内置评测题，或复用自己的提示词集，设置重复次数。有判分器的任务看得分，运行表现看失败、延迟与吞吐；文风、简洁程度可以读完原回答后自己打分。 |

可以从上周真问过的五道题开始，其中放一道旧模型答错过的。想单独看量化的影响，就固定运行时、提示词和输出上限，记下其他有变化的条件。测完以后，聊天和读文档各留一个模型，也是有用的结论。[评测维度与题集](../docs/benchmark-dimension-coverage.md)

到 **评测 → 比较一次升级**（`/benchmarks/upgrade`）导入自己的任务，设好调用预算和必过题。把这次答错的题留下来，下次换模型时一起复测。

## 最近更新 · 主分支源码

- **换模型时沿用上次题单。** 旧错例、新私题和公开题分开看。缺少新材料时，先算出补测需要多少次调用。
- **查清哪道题改变了结果。** 并排看原答、首字和整题等待。只调上下文窗口时，逐题核对模型实际读到了什么。
- **验证 LoRA 的收益。** 对照基座、挂载和卸载后的回答，区分格式错误和业务值错误。

[重要更新与版本选择](../CHANGELOG.md) · [10 张实机截图](../docs/local-evaluation-2026-12-26.md) · [在自己的设备上复测](../docs/device-feedback.md) · [反馈与贡献者署名](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/19)

源码基线 `1.5.1` · [正式发布 v0.4.0](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v0.4.0) · [Mac 预览版 v1.1.0-rc.2](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v1.1.0-rc.2)

First LLM Studio 是面向 Apple Silicon 的本地优先 LLM 工作台，把 MLX 本地运行时、远端 API 对比、Agent 会话、Compare Lab、Fine-tune/LoRA、Benchmark、模型发现、Retrieval、Experiments、replay、trace review、runtime recovery 和模型遥测统一到一个界面里。

## 产品入口

| 模块 | 核心工作流 |
| --- | --- |
| Agent | 工具会话、target catalog、runtime rail、replay、trace review 和内嵌 Compare。 |
| Compare | Prompt 编排、lane preview、recipe 持久化、review drawer 和 benchmark handoff。 |
| Fine-tune | 数据集、配方、训练、评估、adapter proof loop、导出、报告、artifacts 和 LoRA 图表证据。 |
| Models | 社区/本地模型发现、安装验证、硬件适配、runtime profile、请求日志和 idle-unload 状态。 |
| Benchmarks | 运行控制、进度、baseline、报告、发布证据、不可用目标跳过和回归审阅。 |
| Retrieval | 本地知识导入、chunk 检查、权限过滤、引用和 grounded query 验证。 |
| Experiments | 统一 Session/Run 时间线、artifact lineage、跨功能链接、导航、筛选和 retention。 |
| Admin | Runtime、队列、provider health、compatibility usage、guardrails 和 audit timeline 的监控/配置镜像。 |

## 应用场景与价值

| 面向谁 | 要完成的工作 | 待试点验证的潜在价值 |
| --- | --- | --- |
| Apple Silicon 本地 AI 开发者 | 选择可运行的本地模型，结合运行时上下文对比已配置的远端目标。 | 减少模型管理器、命令行和笔记之间的手工切换。 |
| Agent / 工具链团队 | 检查会话、目标/工具状态、回放与对比交接。 | 更快区分模型、Provider、工具和运行时原因。 |
| 微调实践者 | 追踪数据集、配方、作业、checkpoint、报告与 adapter。 | 减少手工核对产物。 |
| 评测 / 平台工程师 | 审阅固定协议、判分器重放、baseline、来路和发布门槛。 | 让模型决策更可复查。 |

不宣称已测得的客户 ROI、节省工时或生产成果。[完整中英定位与试点度量](../docs/product-tour-and-positioning-2026-10-06.md)。

## 竞品定位对比

本表基于 2026-08-31 可查的官方产品与模型文档。**核心**表示原生主流程，**已集成**表示具备但并非最深专长，**生态**表示通常由相邻客户端或插件组装。厂商自报 benchmark 不直接算作本项目证据。

| 产品 | 最强定位 | Runtime / Model Hub | Agent / RAG | Fine-tune | 评测 / 证据 |
| --- | --- | --- | --- | --- | --- |
| **First LLM Studio** | 证据驱动的本地模型全生命周期 | **核心**，MLX/硬件感知 | **核心**，工具 + Compare + ACL/引用 | **核心**，recipe/checkpoint/adapter lifecycle | **核心**，Benchmark + lineage + release gates |
| [LM Studio](https://lmstudio.ai/docs/developer/core/server) | 桌面模型发现和本地服务 | **核心** | 通过 API/工具/MCP 集成 | 非主线 | Runtime 检查 |
| [Ollama](https://docs.ollama.com/api/introduction) | 简洁模型运行时与打包 | **核心** | 生态；原生 tool calling | 非主线 | 生态提供 |
| [Open WebUI](https://docs.openwebui.com/features/) | 自托管团队 AI 工作区 | 已集成 | **核心**，混合 RAG/工具/MCP | 非主线 | Arena/A-B/ELO/OTel |
| [Jan](https://www.jan.ai/docs/desktop/api-server) | 开源桌面助手 | **核心** | Agent/Project/MCP | 非主线 | Server 日志 |
| [AnythingLLM](https://docs.anythingllm.com/) | Workspace RAG 与 Agent 自动化 | 已集成 | **核心**，Flow/Skill/定时任务 | 非主线 | Flow/Run 检查 |
| [Dify](https://docs.dify.ai/en/develop-plugin/getting-started/choose-plugin-type) | 可视化 AI 应用交付 | 已集成 | **核心**，Workflow/Agent/Knowledge/Plugin | 非主线 | 应用与运行检查 |
| [LLaMA-Factory](https://github.com/hiyouga/LlamaFactory) | 高效训练广度 | 训练/推理工具 | 面向任务 | **核心**，广泛 LoRA/QLoRA | **核心**，训练监控 |
| [ModelScope SWIFT](https://swift.readthedocs.io/en/v3.7/Instruction/Evaluation.html) | 国内模型训练与多模态评测广度 | 多后端 | 面向任务 | **核心**，训练/多模态方法 | **核心**，EvalScope/OpenCompass/VLMEvalKit |
| [LocalAI](https://localai.io/) | 模块化私有 AI runtime | **核心**，广后端/硬件 | **核心**，Agent/MCP/RAG | 已集成 | Runtime/控制面运维 |

各模型的可用范围、预览状态、弃用日期和账号限制见[官方资料复查表](../docs/competitive-review-2026-12-21.md)。目录收录不代表本机已配置、付费或通过实测。

把这次答错的样本留下来，下次换模型时重新测试，并排查看两次原答。

## 真实 Fine-tune / LoRA 证据

v0.4.2 公开基线继续保留 v0.4.1 引入的真实本地 Qwen3 4B LoRA 训练：

- 基座模型：`mlx-community/Qwen3-4B-Instruct-2507-4bit`
- 数据集：First LLM Studio starter 960，训练/验证/测试 `816/96/48`
- 训练：816 steps，eval/save every 100 steps
- 峰值内存：3.316 GB
- 最新吞吐：247.4 tokens/s
- 最佳 checkpoint：step 800，`eval_loss=0.066`
- 证据：manifest、metrics CSV、report、chart JSON/SVG/PNG、checkpoint events、selected best checkpoint 和 full archive path

![Qwen3 4B LoRA 发布证据](../docs/assets/screenshots/fine-tune-qwen4b-lora-chart.png)

矢量图：[`fine-tune-qwen4b-lora-chart.svg`](../docs/assets/screenshots/fine-tune-qwen4b-lora-chart.svg)。完整证据目录：[`docs/release-evidence/finetune-qwen4b-lora-2026-07-01`](../docs/release-evidence/finetune-qwen4b-lora-2026-07-01)。

## 历史本地运行证据（2026-08-30）

2026-08-30 的归档保留了当时运行应用生成的高清本地材料：

- Runtime Fabric：真实 MLX、Ollama、llama.cpp 3/3 后端通过，contract 6/6，标准化操作 42/42。
- Local Server：Ollama 0.31.1 + Qwen3 0.6B 通过 15/15 项，平均延迟 169 ms。
- Benchmark smoke：Local Qwen3 0.6B 完成 3/3 次运行，吞吐 234.02 tokens/s。
- MATH-500：完整 500 题全部判分，判分决定 500/500 重放一致，本地准确率 32%。
- Fine-tune：真实 Qwen3 4B LoRA 归档保留 816 steps 和 step 800 最佳 checkpoint。

完整指标、摘要、尺寸与证据边界见：[`v3.1.4-high-resolution-live-machine-capture-2026-08-30.md`](../docs/release-evidence/v3.1.4-high-resolution-live-machine-capture-2026-08-30.md)。缺少独立外部证据的生产晋级继续保持 `HOLD` 或 `BLOCKED`。

## 截图

**多等 2.737 秒，换来一个完整答案，值得吗？**

同一份交接记录，两个模型都找到了原句，只有 4B 返回了要求的两个字段。下一题里，两边都把器材室当成了档案室。实测设备为 M1 Max 32 GiB，模型为 Qwen3.5 0.8B 和 4B。

[![同一条交接记录的原答、字段差异和等待时间](../docs/assets/local-evaluation-2026-12-26/case-3-zh.png)](../docs/local-evaluation-2026-12-26.md)

[查看 10 张实机截图、测试条件和复测步骤](../docs/local-evaluation-2026-12-26.md) · 2026-12-26

2026-10-06 界面导览从使用隔离数据的独立构建抓取，尺寸为 `1920 x 1200`，UI 文本中的本机路径已脱敏。画面展示控制项与空白/入门状态，不代表新完成的运行。[清单与边界](../docs/assets/product-tour/2026-10-06/manifest.json)。

![当前隔离环境的 Agent 工作台](../docs/assets/product-tour/2026-10-06/agent.png)
![当前隔离环境的 Compare Studio](../docs/assets/product-tour/2026-10-06/compare.png)
![当前隔离环境的 Fine-tune Studio](../docs/assets/product-tour/2026-10-06/fine-tune.png)
![当前隔离环境的 Benchmark Studio](../docs/assets/product-tour/2026-10-06/benchmarks.png)

[模型](../docs/assets/product-tour/2026-10-06/models.png) · [检索](../docs/assets/product-tour/2026-10-06/retrieval.png) · [实验](../docs/assets/product-tour/2026-10-06/experiments.png) · [后台](../docs/assets/product-tour/2026-10-06/admin.png)。

**历史本地证据，不是 2026-10-06 新结果：** [Qwen3 4B LoRA 曲线](../docs/assets/screenshots/fine-tune-qwen4b-lora-chart.png) · [MATH-500 运行](../docs/assets/screenshots/math500-reproducibility-performance.png) · [Runtime Fabric](../docs/assets/screenshots/runtime-fabric-live-performance.png) · [Local Server](../docs/assets/screenshots/local-server-live-acceptance.png)。[2026-08-30 抓图记录](../docs/release-evidence/v3.1.4-high-resolution-live-machine-capture-2026-08-30.md)。

## 仓库地址

- GitHub: [https://github.com/ChrisChen667788/Your-First-LLM-Studio](https://github.com/ChrisChen667788/Your-First-LLM-Studio)
- [ModelScope](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio)
