# ModelScope Launch Kit · First LLM Studio

## 魔搭项目简介 / ModelScope summary

**First LLM Studio｜这款本地模型值得换吗？**

拿自己的任务比较模型、量化版本和 MLX LoRA。看看哪道题答得更好，多等了多久，再把影响决定的错题留到下一轮。

**First LLM Studio · Is this local model worth switching to?**

Compare models, quantizations and MLX LoRA checkpoints on your own tasks. Inspect the exact answers, check the wait and keep the failures that matter for your next comparison.

[ModelScope](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio) · [项目说明 / README](../modelscope/README.md) · [版本状态 / Release status](../release-state.json)

## 社区帖 / Community post

### 加了 LoRA，程序就能读出退款金额吗？

我想让本地模型把退款金额放在一段程序能直接解析的 JSON 里。换了随机种子，答案里还能读到 110，可一旦外层多了 Markdown 代码围栏，程序就读不进去了。

在 32 GiB 的 M1 Max 上，我给 Qwen3.5 0.8B 做了一次小规模 MLX LoRA 验证。三道留出题各跑三个种子，基座和挂载后都只有 1 次严格通过。卸载后，9 份原答全部恢复。这一轮看不出收益。我会把格式错误留在题单里，下一个检查点继续测。

[查看训练规模、三组原答与复测步骤](./local-evaluation-2026-12-26.md)。欢迎用自己的设备独立复现，分享[脱敏结果](./device-feedback.md)。保留设备、量化、引擎和配方差异即可，别附上真实财务记录。

### Did LoRA make the refund amount usable?

The model wrote 110, the correct refund. My parser still failed. With one seed, the model wrapped its JSON in a Markdown code block.

I tested a small MLX LoRA checkpoint for Qwen3.5 0.8B on an M1 Max with 32 GiB of memory. Three held-out tasks and three seeds per task gave nine attempts. The base and adapter each passed once under the strict rule. After unloading, all nine answers matched the base again. I’ll keep the formatting failure for the next checkpoint.

[Inspect the setup and all three states](./local-evaluation-2026-12-26.md). If you repeat the recipe independently, please [share a redacted summary](./device-feedback.md) with the hardware, quantization, runtime and any settings you changed. Keep real financial records private.

## 配图顺序 / Image order

1. [格式失败的原答 / JSON wrapped in Markdown](./assets/local-evaluation-2026-12-26/lora-error-en.png)
2. [同题换种子 / Same task with another seed](./assets/local-evaluation-2026-12-26/lora-pass-zh.png)
3. [换模对比中的旧错 / A separate model comparison](./assets/local-evaluation-2026-12-26/case-4-zh.png)
4. [新材料还要测几份 / Plan the follow-up](./assets/local-evaluation-2026-12-26/decision-zh.png)

前两张来自 LoRA 验证。后两张是另一次 0.8B 和 4B 的换模对比，发帖时请另起一组。 / Use the first pair for the LoRA post. The second pair belongs in a separate 0.8B versus 4B comparison.

## 找到模型后 / After finding a model

模型页面可搜索魔搭和 Hugging Face 并下载仓库快照。使用 Apple Silicon 上的 MLX 网关时，先确认权重、分词器和模型架构兼容，再试跑一道题。已有 GGUF 可由支持该格式的本机服务加载，通过 Ollama、LM Studio 或其他兼容服务的回环地址做文本对比。内置微调和挂载使用 MLX 任务生成的检查点。

The Models page can search ModelScope and Hugging Face and download repository snapshots. To run a model on Apple Silicon, check that MLX supports the weights, tokenizer and architecture, then try a prompt. For GGUF, use a local service that can load it. Connect Ollama, LM Studio or a compatible loopback endpoint for text comparison. The built-in adapter workflow uses checkpoints from local MLX training jobs.

[模型接入范围 / Connection options](./benchmark-lane-comparison.md) · [实测图集 / Local screenshots](./local-evaluation-2026-12-26.md)

## Archive / 历史归档

<details>
<summary>2026-10-06 positioning and earlier film copy / 2026-10-06 旧版定位与宣传片文案</summary>

Original copy follows. Release claims, links and image order reflect that campaign only.

下方保留当时的原稿。版本、网址和配图次序均已过时，请勿直接发布。

````text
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
````

</details>
