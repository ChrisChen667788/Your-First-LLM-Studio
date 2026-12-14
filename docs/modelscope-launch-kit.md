# ModelScope Launch Kit · First LLM Studio

Reviewed 2026-10-06. This is positioning guidance, not a publication approval. The current source is `v1.5.1`, latest public GitHub release is `v0.4.0`, distribution is `HOLD`, and production is `BLOCKED`; verify [`release-state.json`](../release-state.json) before posting. See [Product Tour and Positioning](./product-tour-and-positioning-2026-10-06.md) for the current bilingual copy and media provenance.

## Recommended repository name

- English: `First LLM Studio`
- Chinese: `First LLM Studio｜本地优先 LLM 工作台`

## Recommended short description

### English

A local-first model workbench for Apple Silicon connecting Agent sessions, model comparison, fine-tuning, benchmarks, retrieval, runtime operations, and reviewable evidence.

### 中文

面向 Apple Silicon 的本地优先模型工作台，把 Agent、模型对比、微调、评测、检索、运行时操作和可复查证据连成一条工作流。

## Target users

### English

- local AI builders on Apple Silicon
- agent and tooling teams
- evaluation and platform engineers

### 中文

- Apple Silicon 本地 AI 开发者
- Agent / 工具链团队
- 评测 / 平台工程团队

## Core value bullets

### English

- select local and configured remote targets, then hand comparison questions into evaluation
- connect dataset, recipe, job, checkpoint, and adapter review without losing lineage
- inspect scorer, baseline, replay, and runtime context when making model decisions
- keep external approval, distribution, and production gates visible rather than implied

### 中文

- 选择本地与已配置远端目标，并把对比问题交给评测
- 串联数据集、配方、任务、checkpoint 与 adapter 的产物来路
- 做模型决策时查看判分器、baseline、回放与运行时上下文
- 明示外部验收、分发和生产门槛，不把源码完成等同于上线

## Suggested launch headline

### English

First LLM Studio: an open-source local-first LLM workbench for Apple Silicon

### 中文

First LLM Studio：面向 Apple Silicon 的开源本地优先 LLM 工作台

## Suggested launch body

### English

First LLM Studio is built for teams that need more than a chat UI. It connects local MLX and configured remote targets with Agent, Compare, Fine-tune, Benchmark, Retrieval, Experiments, and runtime review. The value proposition is a more reviewable model decision with fewer manual handoffs; these are pilot hypotheses, not measured customer ROI.

### 中文

First LLM Studio 面向需要审阅模型决策过程的团队：把本地 MLX 与已配置远端目标接到 Agent、Compare、微调、评测、检索、实验记录和运行时审阅。减少手工切换、提高可复查性是待试点验证的价值假设，不是已测得的客户 ROI。

## Recommended screenshot stack

1. [Your Daily Model poster](./assets/product-tour/everyday/poster.jpg) → [Short film](./assets/product-tour/everyday/first-llm-studio.mp4) → [Anonymous answers to the Python and group chat prompts](./assets/product-tour/everyday/review.gif)
2. `docs/assets/product-tour/2026-10-06/agent.png`
3. `docs/assets/product-tour/2026-10-06/compare.png`
4. `docs/assets/product-tour/2026-10-06/fine-tune.png`
5. `docs/assets/product-tour/2026-10-06/benchmarks.png`

The four October screenshots show the app in an isolated profile. Cite LoRA and MATH-500 runs separately with their dates.

## Messaging angle for ModelScope

### English

Would a better coding answer change your default model? In [*Your Daily Model*](./assets/product-tour/everyday/first-llm-studio.mp4), the 4B model fixed a Python function that failed on empty lists. Both models got the new meeting time wrong. Across [six tasks on one M1 Max](./product-film-everyday.md), the 0.6B model averaged 334 ms per request and the 4B model 492 ms. With just one try per task, I kept my default for now.

### 中文

修好一处代码，够不够让你换掉默认模型？[《默认用哪一个？》](./assets/product-tour/everyday/first-llm-studio.mp4)里，4B 解决了 Python 函数遇到空列表就报错的问题。可群里一改时间，两个模型都把周会记错了。[这台 M1 Max 上的六道题](./product-film-everyday.md)，0.6B 平均每题约 334 毫秒，4B 约 492 毫秒。每题各跑一次，证据还不够，我决定先不换。
