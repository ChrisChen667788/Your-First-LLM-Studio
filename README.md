# First LLM Studio

[English](#english) | [简体中文](#简体中文)

**Is the new model a better fit for your Mac? Compare it with the one you use every day.**

**新出的模型，值得换掉你 Mac 上现在用的那个吗？拿你常做的事比一轮。**

![Release](https://img.shields.io/github/v/release/ChrisChen667788/Your-First-LLM-Studio?label=release)
![License](https://img.shields.io/github/license/ChrisChen667788/Your-First-LLM-Studio)
![Apple Silicon](https://img.shields.io/badge/platform-Apple%20Silicon-0f172a)
![MLX](https://img.shields.io/badge/local%20runtime-MLX-06b6d4)

<p align="center">
  <a href="https://github.com/ChrisChen667788/Your-First-LLM-Studio">
    <img src="./docs/assets/github-hero-data.png" alt="First LLM Studio model training, evaluation, and runtime performance overview" width="100%">
  </a>
</p>

> The dashboard uses illustrative sample telemetry for product presentation; measured workflows and release evidence remain documented separately.

## Product Film / 产品短片

<p align="center">
  <a href="./docs/assets/product-tour/first-llm-studio-promo.mp4">
    <img src="./docs/assets/product-tour/first-llm-studio-promo.gif" alt="First LLM Studio: 3D model sculpture, training data, evaluation and runtime motion graphics" width="760">
  </a>
</p>

**[Watch the 30-second film with original sound / 观看 30 秒原创配乐短片](./docs/assets/product-tour/first-llm-studio-promo.mp4)** · [Current UI gallery / 当前实机截图](./docs/product-tour-and-positioning-2026-10-06.md#current-product-media--当前产品素材) · [Creative review and data sources / 设计复查与数据来源](./docs/product-film-creative-review-2026-10-06.md)

From model choice to reviewable evidence: one local-first workbench for Agent sessions, comparison, fine-tuning, evaluation, and runtime operations. / 从模型选择到可复查证据：用一个本地优先工作台串起 Agent、对比、微调、评测与运行时操作。

Data, not a screenshot collage: a sculptural model fabric, a checkpoint curve, a 500-sample field, and runtime motion graphics. Numeric highlights use **labeled historical local evidence**; animated traces are illustrative. Scorer replay agreement is not model accuracy, and small-sample throughput is not a general performance promise. / 用数据而非截图拼贴讲产品：立体模型结构、训练曲线、500 点评测阵列与运行时动态图形。数字来自**标注日期的历史本地证据**，动态波形为艺术示意；评分回放一致率不等于答题准确率，小样本吞吐量不代表普遍性能承诺。

---

# English

## Try a model on your own tasks

A smaller model might be the one you keep for quick conversations. For meeting notes, you might gladly wait longer for a model that gets every amount and date right. Try a new model size, quantization, or LoRA adapter against a baseline you know. Decide what would earn it a place on *your* machine before you see the answers.

| What matters to you? | What you can try today |
| --- | --- |
| Will it fit my Mac and my usual workload? | In **Models** (`/models`), check hardware-fit hints for a candidate. Then try a document of the length you actually use. A fit estimate is a starting point. |
| Will I prefer its answers? | In **Compare** (`/compare`), give your baseline and a configured candidate the same prompt and settings. For daily chat, judge tone, brevity, and how long you are willing to wait. For extraction, check the values against the source. If “30,000 yuan” comes back as “3 yuan”, that error alone may decide it. |
| Does the result hold across tasks? | In **Benchmarks** (`/benchmarks`), choose built-in evaluation tasks or reuse a prompt set of your own. Repeat runs and review task scores where a scorer exists, completion failures, latency, and throughput. For style, give each answer your own rating for clarity or brevity. |

Start with five prompts from the past week. Include one your current model got wrong. Keep the runtime, prompt, and output limit fixed when testing one change, and note anything else that differs. You may end up keeping different models for chat and document work. [Benchmark task coverage](./docs/benchmark-dimension-coverage.md)

In **Benchmarks → Compare an upgrade** (`/benchmarks/upgrade`), import your tasks, set a call budget and mark must-pass cases. Save a failure to test again next time.

## What’s new on main

- **Count every planned task.** A correct reply and a timeout mean 1 of 2 tasks passed. The report, shared summary and CI show the same counts and keep failed waits visible.
- **Review MATH-500 by problem.** Inspect changed answers, missing results and mismatched scoring rules before comparing totals.
- **Fixed a first-request failure after MLX LoRA warm-up.** Recheck affected tasks and compare JSON structure, field values and strict passes separately.

[Release notes](./CHANGELOG.md) · [Report screenshots](./docs/decision-report-2026-12-13.md) · [Test your hardware](./docs/device-feedback.md) · [Share feedback](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/19)

Source baseline `1.5.1` · [Public release v0.4.0](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v0.4.0) · [Mac preview v1.1.0-rc.2](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v1.1.0-rc.2)

First LLM Studio is a local-first LLM workbench for Apple Silicon. It brings local MLX runtimes, remote API targets, Agent sessions, Compare, Fine-tune, Benchmark, model discovery, runtime recovery, release evidence, and admin monitoring into one operating surface.

It is not another chat shell. It is built for people who need to compare behavior, debug runtimes, run evals, prepare adapters, and keep local and remote model work inside one product loop.

## Product Surfaces

| Route | Core workflow |
| --- | --- |
| `/agent` | Tool-enabled Agent sessions, target selection, runtime state, replay, trace review, and embedded Compare entry. |
| `/compare` | Route-owned Compare Studio for prompt composition, lane preview, recipe persistence, review drawer, and benchmark handoff. |
| `/fine-tune` | Foreground Fine-tune Studio for datasets, recipes, training, evaluation, chat adapter proof loops, export, reports, and artifacts. |
| `/models` | Model discovery and install verification for local/community models plus hardware-fit and risk signals. |
| `/benchmarks` | Benchmark run controls, progress, reports, release evidence, baselines, and regression review. |
| `/retrieval` | Foreground knowledge management, path import, chunk inspection, and grounded retrieval validation. |
| `/experiments` | Unified run/session timeline with artifact lineage, cross-feature navigation, filters, and retention controls. |
| `/admin` | Monitoring/configuration mirror for runtime, queues, benchmark history, provider health, guardrails, and audit timelines. |

## Competitive Position

Reviewed against first-party product and model documentation on 2026-08-31. **Core** means a first-party primary workflow; **integrated** means the capability exists but is not the product's deepest specialization; **ecosystem** means it is normally assembled through adjacent clients or plugins. Vendor benchmark claims are not treated as First LLM Studio evidence.

| Product | Strongest position | Local runtime / Model Hub | Agent / RAG | Fine-tune / LoRA | Evaluation / operational evidence |
| --- | --- | --- | --- | --- | --- |
| **First LLM Studio** | Evidence-driven local model lifecycle | **Core**, MLX and hardware-aware | **Core**, tools + Compare + ACL/citations | **Core**, recipe-to-best-checkpoint-to-adapter lifecycle | **Core**, Benchmark + lineage + fail-closed release gates |
| [LM Studio](https://lmstudio.ai/docs/developer/core/server) | Polished desktop discovery and local serving | **Core**, GUI/CLI load, download, unload and compatible APIs | **Integrated** through API, tools and MCP | Not primary | Runtime/developer inspection |
| [Ollama](https://docs.ollama.com/api/introduction) | Simple model runtime and packaging | **Core**, stable local API and model lifecycle | **Ecosystem**, with native tool calling | Not primary | Ecosystem |
| [Open WebUI](https://docs.openwebui.com/features/) | Self-hosted team AI workspace | **Integrated**, multi-provider | **Core**, hybrid RAG, reranking, tools and MCP | Not primary | **Integrated**, arena/A-B/ELO, analytics and OTel |
| [Jan](https://www.jan.ai/docs/desktop/api-server) | Open-source cross-platform desktop assistant | **Core**, llama.cpp/MLX and configurable local server | **Integrated**, agents/projects/MCP | Not primary | Server logs and developer inspection |
| [AnythingLLM](https://docs.anythingllm.com/) | Workspace RAG and agent automation | **Integrated**, multi-provider | **Core**, workspaces, flows, skills and scheduled jobs | Not primary | Logs and flow runs |
| [Dify](https://docs.dify.ai/en/develop-plugin/getting-started/choose-plugin-type) | Visual AI application and workflow delivery | **Integrated**, provider/plugin catalog | **Core**, workflows, Agent strategies, knowledge and datasource plugins | Not primary | Application/run inspection |
| [LLaMA-Factory](https://github.com/hiyouga/LlamaFactory) | Efficient training breadth and depth | Training/inference tooling | Task-focused tool-use tuning | **Core**, broad LoRA/QLoRA and preference methods | **Core** training monitors and benchmark integrations |
| [ModelScope SWIFT](https://swift.readthedocs.io/en/v3.7/Instruction/Evaluation.html) | China model training and multimodal evaluation breadth | Multi-backend training/inference | Task-focused | **Core**, training and multimodal methods | **Core**, EvalScope/OpenCompass/VLMEvalKit adapters |
| [LocalAI](https://localai.io/) | Modular multi-backend private AI runtime | **Core**, broad hardware/backends and distributed workers | **Core**, agents/MCP/RAG/citations | **Integrated** | Runtime and control-plane operations |

Current official model/Agent watchlist: OpenAI `gpt-5.6-sol`; Anthropic `claude-fable-5` / `claude-opus-5` and Managed Agents; Google `gemini-3.7-flash` and Antigravity; DeepSeek `deepseek-v4-pro` / `deepseek-v4-flash`; MiniMax `MiniMax-M2.7`; Kimi `kimi-k2.6`; Zhipu's `glm-5.2` quickstart; and Qwen3-Coder plus Qwen Code Agent Teams. This is an integration watchlist, not a claim that every model is configured or paid for locally.

Keep a failing example, run it against the next candidate and compare the original answers side by side.

## Who It Helps

| Team | Work to finish | Potential value to validate |
| --- | --- | --- |
| Apple Silicon local-AI builders | Select a feasible local model, inspect runtime pressure, and compare a configured remote target. | Fewer manual handoffs between model manager, shell, and comparison notes. |
| Agent and tooling teams | Inspect sessions, target/tool state and replay, then hand a comparison question into evaluation. | Faster separation of model, provider, tool, and runtime failure causes. |
| Fine-tune practitioners | Keep dataset, recipe, job, checkpoint, report, and adapter relationships traceable. | Less manual reconciliation before choosing or exporting an adapter. |
| Evaluation and platform engineers | Review pinned protocols, scorer replay, baselines, run lineage, and release gates. | More reviewable model decisions and fewer score claims without context. |

These are workflow hypotheses, not measured customer ROI or saved-hours claims. Suggested pilot measures and evidence boundaries are in the [product positioning review](./docs/product-tour-and-positioning-2026-10-06.md).

## Core Value

- **One operating loop:** local MLX and configured API targets connect Agent, Compare, Models, Benchmark, and runtime diagnostics.
- **Training with provenance:** datasets and recipes lead to jobs, reports, checkpoints, adapter proof loops, and export; the real archived LoRA run is linked below.
- **Scores with context:** pinned benchmark datasets/evaluators, run history, scorer replay, baselines, and failure review keep a result inspectable.
- **Grounded work and lineage:** Retrieval, Workflow Studio, and Experiments connect citations, typed flows, session/run artifacts, and review notes.
- **Visible limits:** source/local evidence is shown separately from external acceptance, distribution approval, and production authority.

## Current Targets

These are catalog/selection targets, not proof that a model is installed, a remote account is entitled, or a live run has passed acceptance. Check the target status and your own runtime/provider configuration before relying on one.

### Local

- `Local Qwen3 0.6B`
- `Local Qwen3 4B 4-bit`
- `Local Qwen3.5 4B 4-bit`
- `Local Gemma 3 4B It Qat 4-bit`

### Remote

- `OpenAI Codex`
- `OpenAI GPT-5.5`
- `Claude API`
- `DeepSeek API`
- `Kimi API`
- `GLM API`
- `Qwen API`

Selection and stability guidance: [`docs/benchmark-lane-comparison.md`](./docs/benchmark-lane-comparison.md).

Contributor onboarding: [English](./CONTRIBUTING.md) · [中文快速上手](./docs/chinese-contributor-quickstart.md) · [GitHub setup checklist](./docs/github-repository-setup-checklist.md).

## Archived Local-run Evidence (2026-08-30)

The 2026-08-30 archive preserves high-resolution evidence from the application running at that time:

- Runtime Fabric: real MLX, Ollama, and llama.cpp passed 3/3 backends, 6/6 adapter contracts, and 42/42 normalized operations.
- Local Server: real Ollama 0.31.1 + Qwen3 0.6B passed 15/15 slices, 6 requests, 95 tokens, and 169 ms average latency.
- Benchmark smoke: Local Qwen3 0.6B completed 3/3 runs at 192.67 ms first token, 504.67 ms total latency, and 234.02 tokens/s.
- MATH-500: the complete 500-item run scored 500/500 outputs and replayed 500/500 evaluator decisions with 32% local accuracy.
- Fine-tune: the archived real Qwen3 4B LoRA run preserves 816 steps, save/eval markers, and the selected best checkpoint at step 800.

Full metrics, digests, capture dimensions, and evidence boundaries: [`v3.1.4-high-resolution-live-machine-capture-2026-08-30.md`](./docs/release-evidence/v3.1.4-high-resolution-live-machine-capture-2026-08-30.md). Local source acceptance passes where stated; production promotion remains `HOLD` or `BLOCKED` where independent external evidence is still absent.

## Screenshots

<details>
<summary>Local load check</summary>

![本机 96 次短收据请求，按在途数与固定到达率分别统计](./docs/assets/local-check-2026-12-13/device-check.png)

[Local load checks and sample reports](./docs/development-updates-2026-12-13-followup.md)

</details>

The current gallery was captured on 2026-10-06 from the local `v1.5.1` standalone build with fresh isolated data at `1920 x 1200`. Absolute machine paths in UI text were redacted before capture. These images show **interfaces and empty/starter states**, not new training, benchmark, remote-provider, or production results. [Route-by-route manifest and hashes](./docs/assets/product-tour/2026-10-06/manifest.json).

**Agent:** local/remote target catalog, session shell, and runtime rail.

![Current isolated Agent workbench](./docs/assets/product-tour/2026-10-06/agent.png)

**Compare:** aligned prompt, target-lane, and review controls.

![Current isolated Compare Studio](./docs/assets/product-tour/2026-10-06/compare.png)

**Fine-tune:** starter recipe and training controls; the isolated profile has no completed job.

![Current isolated Fine-tune Studio](./docs/assets/product-tour/2026-10-06/fine-tune.png)

**Benchmark:** protocol catalog and run controls.

![Current isolated Benchmark Studio](./docs/assets/product-tour/2026-10-06/benchmarks.png)

**Models, Retrieval, Experiments, Admin:** [model lifecycle](./docs/assets/product-tour/2026-10-06/models.png) · [knowledge workspace](./docs/assets/product-tour/2026-10-06/retrieval.png) · [evidence timeline](./docs/assets/product-tour/2026-10-06/experiments.png) · [operations desk](./docs/assets/product-tour/2026-10-06/admin.png).

### Archived Local Evidence

The images below are historical local run/capture records, **not** newly measured 2026-10-06 results. The [2026-08-30 capture report](./docs/release-evidence/v3.1.4-high-resolution-live-machine-capture-2026-08-30.md) records dimensions, validation, and limitations.

**Qwen3 4B LoRA, 2026-07-01:** save/eval markers and selected best checkpoint. [Full archive](./docs/release-evidence/finetune-qwen4b-lora-2026-07-01/README.md).

![Archived Qwen3 4B LoRA chart](./docs/assets/screenshots/fine-tune-qwen4b-lora-chart.png)

**MATH-500 local run, 2026-08:** subject/difficulty breakdown, scorer replay, and latency/token view. [Evaluator record](./docs/release-evidence/v1.6.4-official-evaluators-2026-08-10.md).

![Archived MATH-500 reproducibility and performance](./docs/assets/screenshots/math500-reproducibility-performance.png)

**Runtime Fabric / Local Server, 2026-08-30:** [runtime performance](./docs/assets/screenshots/runtime-fabric-live-performance.png) · [Ollama acceptance](./docs/assets/screenshots/local-server-live-acceptance.png). [Workflow Graph](./docs/assets/screenshots/workflow-graph-studio.png) and [MCP acceptance](./docs/assets/screenshots/extension-ecosystem-acceptance.png) remain historical UI captures. The separate [Agent demo](./docs/assets/demo/agent-workbench.mp4) also predates this product film.

## Quick Start

### Requirements

- macOS on Apple Silicon
- Node `22.x`
- Python `3.12`
- MLX-compatible local environment

### Install

```bash
nvm install 22
nvm use 22
npm install
cp .env.example .env.local
```

### Start the web app

```bash
npm run dev
```

Default routes:

- [http://localhost:3011/agent](http://localhost:3011/agent)
- [http://localhost:3011/compare](http://localhost:3011/compare)
- [http://localhost:3011/fine-tune](http://localhost:3011/fine-tune)
- [http://localhost:3011/models](http://localhost:3011/models)
- [http://localhost:3011/benchmarks](http://localhost:3011/benchmarks)
- [http://localhost:3011/retrieval](http://localhost:3011/retrieval)
- [http://localhost:3011/experiments](http://localhost:3011/experiments)
- [http://localhost:3011/admin](http://localhost:3011/admin)

### Start the local model gateway

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -U pip
pip install mlx mlx-lm
python scripts/local_model_gateway_supervisor.py
```

If your preferred Python is outside `PATH`, set `LOCAL_AGENT_PYTHON_BIN` before starting the app or gateway.

Gateway health:

- [http://127.0.0.1:4000/health](http://127.0.0.1:4000/health)

## Verification

```bash
npm run typecheck:changed
npm run smoke:routes
npm run smoke:screenshots
```

## Configuration

Copy `.env.example` to `.env.local` and fill only the providers you want to use.

Important notes:

- `.env.local` is ignored by git.
- Remote providers are optional.
- Several targets use OpenAI-compatible or Claude-compatible endpoints.
- Public defaults in this repository are sanitized placeholders.

## Repository Structure

```text
app/                      Next.js app routes and thin API transports
components/               Shared UI and compatibility shells
features/                 Feature-owned routes, contracts, state, actions, and application ports
lib/agent/                Agent runtime, providers, benchmark, gateway helpers
lib/finetune/             Fine-tune store facade and split operation services
scripts/                  Local gateway, runtime, verification, and release scripts
docs/                     Architecture, release notes, launch notes, roadmap, and assets
modelscope/               ModelScope profile/readme metadata
public/                   Public assets and social cover art
```

## Distribution

- GitHub: [https://github.com/ChrisChen667788/Your-First-LLM-Studio](https://github.com/ChrisChen667788/Your-First-LLM-Studio)
- [ModelScope](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio)

The ModelScope package script exports the committed Git tree so GitHub and ModelScope can stay file-identical for each synced version.

## Security and Privacy

- Sensitive local actions require confirmation.
- Secrets belong in `.env.local`.
- Public repository defaults are sanitized.
- New public commits should use a GitHub noreply address where possible.
- See [SECURITY.md](./SECURITY.md).

## Contributing

Issues and PRs are welcome.

- [CONTRIBUTING.md](./CONTRIBUTING.md)
- [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)
- [docs/open-source-backlog.md](./docs/open-source-backlog.md)

---

# 简体中文

## 用自己的任务试模型

日常聊天，你可能愿意常驻一个回答简短、起答快的小模型。整理会议纪要时，慢几秒也没关系，金额和日期必须抄对。尝试不同尺寸、量化版本或 LoRA 适配器时，先选一个熟悉的配置作为基线，再定好愿意替换它的条件。

| 你关心什么 | 现在可以怎么测 |
| --- | --- |
| 我的 Mac 带得动日常任务吗？ | 在 **Models**（`/models`）查看候选模型的硬件适配提示，再用一份平时会处理的长文实际跑一遍。适配估算只是起点。 |
| 它的回答合我的习惯吗？ | 在 **Compare**（`/compare`）让基线和已配置的候选用相同设置回答同一道题。聊天时看多久开始回答、语气和篇幅是否合意；抽取任务则对照原文核对字段。如果把「3 万元」写成「3 元」，仅这一条就足以影响选择。 |
| 多跑几题，优势还在吗？ | 在 **Benchmarks**（`/benchmarks`）选择内置评测题，或复用自己的提示词集，设置重复次数。有判分器的任务看得分，运行表现看失败、延迟与吞吐；文风、简洁程度可以读完原回答后自己打分。 |

可以从上周真问过的五道题开始，其中放一道旧模型答错过的。想单独看量化的影响，就固定运行时、提示词和输出上限，记下其他有变化的条件。测完以后，聊天和读文档各留一个模型，也是有用的结论。[评测维度与题集](./docs/benchmark-dimension-coverage.md)

到 **评测 → 比较一次升级**（`/benchmarks/upgrade`）导入自己的任务，设好调用预算和必过题。把这次答错的题留下来，下次换模型时一起复测。

## 最近更新 · 主分支源码

- **超时也计入结果。** 两题中一题答对、一题超时，严格通过率是 1/2。报告、分享摘要和自动检查都保留失败等待时间。
- **逐题看模型输在哪。** 在 MATH-500 报告中筛选退步和缺答，核对原答。题面或评分规则不一致时，暂停给出换用建议。
- **修复 MLX 加载 LoRA 后首题偶发失败。** 重新测试时，可分别核对 JSON 格式、金额等业务值和严格通过数。

[重要更新与版本选择](./CHANGELOG.md) · [实测截图](./docs/decision-report-2026-12-13.md) · [在自己的设备上复测](./docs/device-feedback.md) · [反馈与贡献者署名](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/19)

源码基线 `1.5.1` · [正式发布 v0.4.0](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v0.4.0) · [Mac 预览版 v1.1.0-rc.2](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v1.1.0-rc.2)

First LLM Studio 是一个面向 Apple Silicon 的本地优先 LLM 工作台。它把本地 MLX 运行时、远端 API 目标、Agent 会话、Compare 对比、Fine-tune 微调、Benchmark 评测、模型发现、runtime 恢复、发布证据和后台监控统一到一个产品界面里。

它不是另一个聊天壳，而是给真正需要比较模型行为、调试 runtime、跑评测、准备 adapter，并把本地/远端模型工作流收在同一个产品循环里的开发者使用。

## 产品入口

| 路由 | 核心工作流 |
| --- | --- |
| `/agent` | 带工具循环的 Agent 会话、target 选择、runtime 状态、replay、trace review，以及内嵌 Compare 入口。 |
| `/compare` | 前台 Compare Studio，负责 prompt 编排、lane preview、recipe 持久化、review drawer 和 benchmark handoff。 |
| `/fine-tune` | 前台 Fine-tune Studio，覆盖数据集、配方、训练、评估、adapter proof loop、导出、报告和 artifacts。 |
| `/models` | 本地/社区模型发现、安装验证、硬件适配和风险提示。 |
| `/benchmarks` | Benchmark run controls、进度、报告、发布证据、baseline 和回归审阅。 |
| `/retrieval` | 前台知识管理、路径导入、chunk 检查和 grounded retrieval 验证。 |
| `/experiments` | 统一 Session/Run 时间线、artifact lineage、跨功能导航、筛选和保留策略。 |
| `/admin` | Runtime、队列、benchmark 历史、provider health、guardrails 和 audit timeline 的监控/配置镜像。 |

## 竞品定位对比

本表基于 2026-08-31 可查的官方产品与模型文档。**核心**表示产品原生主流程，**已集成**表示具备能力但不是最深的专长，**生态**表示通常依赖相邻客户端或插件组装。厂商自报 benchmark 不直接算作本项目证据。

| 产品 | 最强定位 | 本地运行时 / Model Hub | Agent / RAG | Fine-tune / LoRA | 评测 / 运维证据 |
| --- | --- | --- | --- | --- | --- |
| **First LLM Studio** | 证据驱动的本地模型全生命周期 | **核心**，MLX 与硬件感知 | **核心**，工具 + Compare + ACL/引用 | **核心**，从 recipe、最佳 checkpoint 到 adapter lifecycle | **核心**，Benchmark、lineage 与 fail-closed 发布门槛 |
| [LM Studio](https://lmstudio.ai/docs/developer/core/server) | 成熟的桌面模型发现和本地服务 | **核心**，GUI/CLI 加载、下载、卸载和兼容 API | **已集成**，API、工具和 MCP | 非主线 | Runtime / Developer 检查 |
| [Ollama](https://docs.ollama.com/api/introduction) | 简洁稳定的模型运行时与打包 | **核心**，本地 API 与模型生命周期 | **生态**，原生支持 tool calling | 非主线 | 生态提供 |
| [Open WebUI](https://docs.openwebui.com/features/) | 面向团队的自托管 AI 工作区 | **已集成**，多 provider | **核心**，混合 RAG、reranker、工具和 MCP | 非主线 | **已集成**，Arena/A-B/ELO、分析和 OTel |
| [Jan](https://www.jan.ai/docs/desktop/api-server) | 开源跨平台桌面助手 | **核心**，llama.cpp/MLX 与可配置 Local Server | **已集成**，Agent/Project/MCP | 非主线 | Server 日志与开发检查 |
| [AnythingLLM](https://docs.anythingllm.com/) | Workspace RAG 与 Agent 自动化 | **已集成**，多 provider | **核心**，Workspace、Flow、Skill 和定时任务 | 非主线 | 日志与 Flow Run |
| [Dify](https://docs.dify.ai/en/develop-plugin/getting-started/choose-plugin-type) | 可视化 AI 应用与 workflow 交付 | **已集成**，provider/plugin catalog | **核心**，Workflow、Agent Strategy、Knowledge 与 datasource plugin | 非主线 | 应用与运行检查 |
| [LLaMA-Factory](https://github.com/hiyouga/LlamaFactory) | 高效训练的模型/方法覆盖深度 | 训练与推理工具 | 面向任务的工具调用训练 | **核心**，广泛 LoRA/QLoRA 与偏好训练 | **核心**，训练监控与 benchmark 集成 |
| [ModelScope SWIFT](https://swift.readthedocs.io/en/v3.7/Instruction/Evaluation.html) | 国内模型训练与多模态评测广度 | 多后端训练/推理 | 面向任务 | **核心**，训练与多模态方法 | **核心**，EvalScope/OpenCompass/VLMEvalKit 适配 |
| [LocalAI](https://localai.io/) | 模块化、多后端的私有 AI runtime | **核心**，广硬件/后端和分布式 worker | **核心**，Agent/MCP/RAG/引用 | **已集成** | Runtime 与控制面运维 |

当前官方模型/Agent 雷达包括 OpenAI `gpt-5.6-sol`、Anthropic `claude-fable-5` / `claude-opus-5` 与 Managed Agents、Google `gemini-3.7-flash` 与 Antigravity、DeepSeek V4、MiniMax M2.7、Kimi K2.6、智谱 `glm-5.2` 以及 Qwen3-Coder / Qwen Code Agent Team。它只是 provider 集成雷达，不代表本机已配置或已购买全部模型。

把这次答错的样本留下来，下次换模型时重新测试，并排查看两次原答。

## 对哪些用户有价值

| 面向谁 | 要完成的工作 | 待试点验证的潜在价值 |
| --- | --- | --- |
| Apple Silicon 本地 AI 开发者 | 选择可运行的本地模型，查看运行时压力，并对比已配置的远端目标。 | 减少模型管理器、命令行和对比笔记之间的手工切换。 |
| Agent / 工具链团队 | 检查会话、target/工具状态与回放，再把对比问题交给评测。 | 更快区分模型、Provider、工具与运行时问题。 |
| 微调实践者 | 追踪数据集、配方、作业、checkpoint、报告和 adapter 的关系。 | 决策或导出 adapter 前，减少手工核对产物。 |
| 评测 / 平台工程师 | 检查固定协议、判分器重放、baseline、运行来路与发布门槛。 | 减少脱离上下文的分数宣称，使模型决策更易复核。 |

这些是工作流价值假设，不是已测得的客户 ROI 或节省工时。试点度量方式和证据边界见[产品定位复查](./docs/product-tour-and-positioning-2026-10-06.md)。

## 核心价值

- **一条操作链：** 本地 MLX 与已配置的 API 目标连接 Agent、Compare、Models、Benchmark 和运行时诊断。
- **训练可追溯：** 数据集、配方、作业、报告、checkpoint、adapter 验证与导出相连；历史真实 LoRA 运行证据见下方。
- **分数有上下文：** 固定的评测数据/判分器、运行历史、重放、baseline 与失败审阅共同解释结果。
- **知识与产物有来路：** Retrieval、Workflow Studio 与 Experiments 串起引用、类型化流程、运行产物和审阅记录。
- **限制看得见：** 源码/本地证据与外部签收、分发批准、生产授权分开呈现。

## 当前支持的 Target

以下是目录/选择目标，不代表模型已安装、远端账号已有权限或实机运行通过验收。实际可用性以目标状态及本机运行时/供应商配置为准。

### 本地

- `Local Qwen3 0.6B`
- `Local Qwen3 4B 4-bit`
- `Local Qwen3.5 4B 4-bit`
- `Local Gemma 3 4B It Qat 4-bit`

### 远端

- `OpenAI Codex`
- `OpenAI GPT-5.5`
- `Claude API`
- `DeepSeek API`
- `Kimi API`
- `GLM API`
- `Qwen API`

Target 选择、稳定性与适用任务对照：[`docs/benchmark-lane-comparison.md`](./docs/benchmark-lane-comparison.md)。

贡献者入口：[English](./CONTRIBUTING.md) · [中文快速上手](./docs/chinese-contributor-quickstart.md) · [GitHub 仓库设置清单](./docs/github-repository-setup-checklist.md)。

## 历史本地运行证据（2026-08-30）

2026-08-30 的归档保留了当时运行应用生成的高清本地材料：

- Runtime Fabric：真实 MLX、Ollama、llama.cpp 3/3 后端通过，adapter contract 6/6，标准化操作 42/42。
- Local Server：真实 Ollama 0.31.1 + Qwen3 0.6B 通过 15/15 项，完成 6 个请求、95 tokens，平均延迟 169 ms。
- Benchmark smoke：Local Qwen3 0.6B 完成 3/3 次运行，首 token 192.67 ms，总延迟 504.67 ms，吞吐 234.02 tokens/s。
- MATH-500：完整 500 题输出全部判分，官方等价判分器决定 500/500 重放一致，本地准确率 32%。
- Fine-tune：真实 Qwen3 4B LoRA 归档保留 816 steps、save/eval 事件和 step 800 最佳 checkpoint。

完整指标、摘要、截图尺寸与证据边界见：[`v3.1.4-high-resolution-live-machine-capture-2026-08-30.md`](./docs/release-evidence/v3.1.4-high-resolution-live-machine-capture-2026-08-30.md)。已通过的项目仅代表本地源码/实机验收；缺少独立外部证据的生产晋级继续保持 `HOLD` 或 `BLOCKED`。

## 截图

当前图库于 2026-10-06 从 `v1.5.1` 本地独立构建抓取，使用全新隔离数据目录，尺寸为 `1920 x 1200`。导出前仅替换了 UI 文本中的本机绝对路径。这些图展示的是**界面与空白/入门状态**，不是新训练、新评测、远端 Provider 实测或生产结果。[逐路由清单与摘要](./docs/assets/product-tour/2026-10-06/manifest.json)。

**Agent：** 本地/远端目标目录、会话工作区与运行时侧栏。

![当前隔离环境的 Agent 工作台](./docs/assets/product-tour/2026-10-06/agent.png)

**Compare：** 对齐提示词、目标 lane 与审阅控制项。

![当前隔离环境的 Compare Studio](./docs/assets/product-tour/2026-10-06/compare.png)

**Fine-tune：** 入门配方与训练控制；隔离环境没有已完成新作业。

![当前隔离环境的 Fine-tune Studio](./docs/assets/product-tour/2026-10-06/fine-tune.png)

**Benchmark：** 协议目录与运行控制。

![当前隔离环境的 Benchmark Studio](./docs/assets/product-tour/2026-10-06/benchmarks.png)

**其他当前界面：** [模型生命周期](./docs/assets/product-tour/2026-10-06/models.png) · [知识工作区](./docs/assets/product-tour/2026-10-06/retrieval.png) · [实验证据](./docs/assets/product-tour/2026-10-06/experiments.png) · [后台监控](./docs/assets/product-tour/2026-10-06/admin.png)。

### 历史本地运行证据

以下图片属于归档运行/抓图记录，**不是** 2026-10-06 新跑出的指标。[2026-08-30 抓图报告](./docs/release-evidence/v3.1.4-high-resolution-live-machine-capture-2026-08-30.md)记录尺寸、验证和限制。

**2026-07-01 Qwen3 4B LoRA：** save/eval 标记与最佳 checkpoint。[完整归档](./docs/release-evidence/finetune-qwen4b-lora-2026-07-01/README.md)。

![历史 Qwen3 4B LoRA 曲线](./docs/assets/screenshots/fine-tune-qwen4b-lora-chart.png)

**2026-08 MATH-500 本地运行：** 学科/难度分层、判分器重放和延迟/token 视图。[评测记录](./docs/release-evidence/v1.6.4-official-evaluators-2026-08-10.md)。

![历史 MATH-500 可复现性与性能](./docs/assets/screenshots/math500-reproducibility-performance.png)

**2026-08-30 Runtime Fabric / Local Server：** [运行时性能](./docs/assets/screenshots/runtime-fabric-live-performance.png) · [Ollama 验收](./docs/assets/screenshots/local-server-live-acceptance.png)。[Workflow Graph](./docs/assets/screenshots/workflow-graph-studio.png)和[MCP 验收](./docs/assets/screenshots/extension-ecosystem-acceptance.png)也保留为历史界面截图。另有早于本宣传片的 [Agent 动态演示](./docs/assets/demo/agent-workbench.mp4)。

## 快速开始

### 环境要求

- Apple Silicon macOS
- Node `22.x`
- Python `3.12`
- 可运行 MLX 的本地环境

### 安装

```bash
nvm install 22
nvm use 22
npm install
cp .env.example .env.local
```

### 启动 Web 应用

```bash
npm run dev
```

默认入口：

- [http://localhost:3011/agent](http://localhost:3011/agent)
- [http://localhost:3011/compare](http://localhost:3011/compare)
- [http://localhost:3011/fine-tune](http://localhost:3011/fine-tune)
- [http://localhost:3011/models](http://localhost:3011/models)
- [http://localhost:3011/benchmarks](http://localhost:3011/benchmarks)
- [http://localhost:3011/retrieval](http://localhost:3011/retrieval)
- [http://localhost:3011/experiments](http://localhost:3011/experiments)
- [http://localhost:3011/admin](http://localhost:3011/admin)

### 启动本地模型网关

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -U pip
pip install mlx mlx-lm
python scripts/local_model_gateway_supervisor.py
```

如果 Python 不在 `PATH` 中，可以在启动前设置 `LOCAL_AGENT_PYTHON_BIN` 指向实际解释器。

网关健康检查：

- [http://127.0.0.1:4000/health](http://127.0.0.1:4000/health)

## 验证

```bash
npm run typecheck:changed
npm run smoke:routes
npm run smoke:screenshots
```

## 配置说明

把 `.env.example` 复制成 `.env.local`，只填写你要启用的 provider 即可。

需要注意：

- `.env.local` 已被 git 忽略。
- 远端 provider 是可选的。
- 部分 target 走 OpenAI-compatible / Claude-compatible endpoint。
- 本仓库公开版本已经做过脱敏，占位值需要替换成你自己的 endpoint。

## 仓库结构

```text
app/                      Next.js app routes 与 thin API transports
components/               共享 UI 与兼容 shell
features/                 feature-owned routes、contracts、state、actions、application ports
lib/agent/                Agent runtime、providers、benchmark、gateway helpers
lib/finetune/             Fine-tune store facade 与拆分后的 operation services
scripts/                  本地网关、runtime、验证和发布脚本
docs/                     架构、release notes、launch notes、roadmap 和 assets
modelscope/               ModelScope 主页/readme 元数据
public/                   对外资源和社媒封面图
```

## 发布与同步

- GitHub: [https://github.com/ChrisChen667788/Your-First-LLM-Studio](https://github.com/ChrisChen667788/Your-First-LLM-Studio)
- [ModelScope](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio)

ModelScope 打包脚本会导出已提交的 Git tree，因此每次同步都可以让 GitHub 和 ModelScope 保持同一份文件快照。

## 安全和隐私

- 敏感本地操作默认需要确认。
- Secret 应保存在 `.env.local`。
- 公开仓库默认配置已经做过脱敏。
- 新增公开提交应尽量使用 GitHub noreply 地址。
- 见 [SECURITY.md](./SECURITY.md)。

## 贡献

欢迎 issue 和 PR。

- [CONTRIBUTING.md](./CONTRIBUTING.md)
- [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)
- [docs/open-source-backlog.md](./docs/open-source-backlog.md)
