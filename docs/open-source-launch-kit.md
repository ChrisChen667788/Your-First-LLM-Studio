# Open Source Launch Kit

## GitHub About

Compare local LLMs on your own tasks. Retest past failures, check latency and verify MLX LoRA changes. 用自己的任务对比本地模型，复测旧错，核对等待时间与 LoRA 收益。

Suggested topics / 建议主题 · `local-llm` · `llm-evaluation` · `benchmark` · `mlx` · `lora` · `apple-silicon`

## Project introduction / 项目简介

**Would you change your default model for one better answer?** Run your regular tasks on both models. Inspect the answers side by side, check how long you waited and save the failures. When a new model arrives, rerun the same cases and add fresh material to see whether the improvement holds.

**多答对一道题，值得换掉默认模型吗？** 把自己常做的任务交给两款模型，逐题核对原答和等待时间，留下影响决定的错例。下次换模型时先复测旧错，再拿新材料看看改进能否保持。

[GitHub](https://github.com/ChrisChen667788/Your-First-LLM-Studio) · [ModelScope](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio) · [Community posts / 社区帖](./open-source-growth-copy.md) · [ModelScope copy / 魔搭文案](./modelscope-launch-kit.md)

## Four screenshots for a project post / 项目介绍配图顺序

[Local run, 26 Dec 2026 / 2026-12-26 实测与复测步骤](./local-evaluation-2026-12-26.md) · Apple M1 Max · 32 GiB · Qwen3.5 0.8B and 4B · MLX 4-bit

| Order | Image | Caption / 图注 |
| --- | --- | --- |
| 1 | [Answers](./assets/local-evaluation-2026-12-26/answers-en.png) · [中文原答](./assets/local-evaluation-2026-12-26/case-3-zh.png) | Both quoted the right line. Only 4B returned both fields. / 两边都找对原句，只有 4B 返回了两个必填字段。 |
| 2 | [Missing evidence / 缺少依据](./assets/local-evaluation-2026-12-26/case-4-zh.png) | The requested room had no code. Both borrowed another room’s code. / 目标房间没有编号，两个模型都照抄了另一间房的编号。 |
| 3 | [Decision / 换模判断](./assets/local-evaluation-2026-12-26/decision-zh.png) | All four cases came from one synthetic record. Try fresh records before switching. / 四道题来自同一份合成记录，换模前还要补测新材料。 |
| 4 | [Latency / 等待时间](./assets/local-evaluation-2026-12-26/timing-en.png) | Compare time to first text and completion separately. Cold load has its own line. / 首字等待、整题耗时和冷加载分开看。 |

## Model access and evidence / 接入与实测范围

- **MLX** runs on Apple Silicon. Use compatible weights for local inference and MLX LoRA checks. A discovered model still needs a successful load and response. / 在 Apple Silicon 上用兼容权重进行本地推理和 MLX LoRA 验证。模型出现在目录后，还要确认能加载并返回答案。
- **Ollama, LM Studio and compatible servers** can supply text answers for Compare and model evaluation through a local loopback URL. The service manages its own weights and context. Check the [connection guide](./benchmark-lane-comparison.md). / 本机 Ollama、LM Studio 和兼容服务可通过回环地址参与文本对比和换模评测。权重和上下文由服务端管理。见[模型接入说明](./benchmark-lane-comparison.md)。
- **Reproduction** needs a second operator running the same recipe. Share a [redacted device summary](./device-feedback.md) and identify any changed settings. / 独立复现需要另一位操作者按同一配方重跑。请提交[脱敏设备摘要](./device-feedback.md)，标出变更的配置。

Check [release status](../release-state.json) and the [changelog](../CHANGELOG.md) before naming a release. The captures above show a local web preview. / 发布前核对[版本状态](../release-state.json)和[更新记录](../CHANGELOG.md)。上图来自本地网页预览版。

## Archive / 历史归档

<details>
<summary>v0.2.3 launch posts and earlier media guide / v0.2.3 发布帖与旧版配图说明</summary>

Original copy follows. Release claims, links and image order reflect that campaign only.

下方保留当时的原稿。版本、网址和配图次序均已过时，请勿直接发布。

````text
> 2026-10-06 review: the `v0.2.3` posts below are an archive, not ready-to-publish copy. For current positioning, product media, and evidence limits, use [Product Tour and Positioning](./product-tour-and-positioning-2026-10-06.md). Source version, public release, and distribution state must be checked separately in [`release-state.json`](../release-state.json).

For pinned repo copy, profile wording, homepage descriptions, and bilingual launch-post variants, also see:

- `docs/open-source-growth-copy.md`
- `docs/github-repository-setup-checklist.md`
- `docs/chinese-contributor-quickstart.md`
- `docs/benchmark-lane-comparison.md`
- `docs/demo-video-workflow.md`

## One-line pitch

First LLM Studio is a local-first model workbench for Apple Silicon that connects Agent sessions, model comparison, fine-tuning, benchmarks, retrieval, runtime operations, and reviewable evidence.

## GitHub About

### Description

Local-first LLM studio for Apple Silicon: Agent, comparison, fine-tuning, benchmarks, and evidence. / 面向 Apple Silicon 的本地优先 LLM 工作台。

### Topics

- `llm`
- `mlx`
- `qwen`
- `nextjs`
- `benchmark`
- `apple-silicon`
- `coding-agent`

## Short launch summary

Which local model would you use every day? In [*Your Daily Model*](./assets/product-tour/everyday/first-llm-studio.mp4), the 4B model fixed a Python function that failed on empty lists, but both models misread a meeting change. Across [six tasks on one M1 Max](./product-film-everyday.md), the 0.6B and 4B models averaged about 334 and 492 ms per request, respectively. One pass left me unsure, so I kept my default. First LLM Studio lets you compare the answers and save missed cases for the next run.

## Release callout for v0.2.3

Highlights:

- all-local `32K` formal benchmark validated
- all-local `32K` milestone-full benchmark validated: `426 / 426 ok`
- mixed local + remote `32K` compare validated with aligned context settings
- local benchmark progress now exposes explicit prewarm phases and recovery actions
- default local 4B lane is `Qwen3.5 4B 4-bit`

## X / Twitter post

Open sourced First LLM Studio today.

It is a local-first coding agent workbench for Apple Silicon with:

- MLX local runtimes
- local vs remote benchmark compare
- replay + trace review
- patch inspection
- local gateway ops and recovery

v0.2.3 validates:
- all-local 32K formal
- all-local 32K full: 426 / 426 ok
- mixed local + remote 32K compare: 0 failed

Repo: https://github.com/ChrisChen667788/local-agent-lab

## LinkedIn post

I just open sourced First LLM Studio.

The goal was to stop splitting the workflow across separate tools for local inference, benchmark spreadsheets, runtime shell scripts, and agent debugging. The project brings those loops together into one Apple Silicon workbench:

- MLX local models and remote model targets in one UI
- benchmark history, baseline deltas, and mixed compare runs
- replay, trace review, and file-level patch inspection
- local runtime operations including prewarm, gateway recovery, and logs

The latest release validates all-local 32K benchmark runs and mixed local + remote 32K compare runs under aligned context settings.

Repository: https://github.com/ChrisChen667788/local-agent-lab

## Hacker News title ideas

- Show HN: First LLM Studio, a local-first coding agent workbench for Apple Silicon
- Show HN: Compare local MLX models and remote coding agents in one benchmark workbench
- Show HN: An open-source workbench for local MLX agents, replay, and benchmark ops

## Reddit title ideas

- Open source: First LLM Studio for Apple Silicon, with MLX local runtimes and benchmark ops
- I built a local-first coding agent workbench with replay, trace review, and mixed local/remote compare
- First LLM Studio is now open source: benchmark local MLX models against remote APIs in one UI

## Screenshot order for README and social posts

1. [Your Daily Model poster](./assets/product-tour/everyday/poster.jpg) → [Short film](./assets/product-tour/everyday/first-llm-studio.mp4) → [Anonymous answers to the Python and group chat prompts](./assets/product-tour/everyday/review.gif)
2. `docs/assets/product-tour/2026-10-06/agent.png`
3. `docs/assets/product-tour/2026-10-06/compare.png`
4. `docs/assets/product-tour/2026-10-06/fine-tune.png`
5. `docs/assets/product-tour/2026-10-06/benchmarks.png`

Use historical LoRA/MATH-500 captures only with their dates and local-evidence labels. The four October screenshots show an isolated UI state. The film draws on a separate December run.

## Social assets

- `public/oss-cover.svg`: primary wide hero cover
- `public/oss-cover.png`: wide PNG ready for GitHub social preview upload
- `public/oss-social-square.svg`: square social card
- `public/oss-social-square.png`: square PNG ready for social posting
- `public/oss-feature-strip.svg`: feature strip for launch threads and announcement posts

## Manual GitHub social preview suggestion

Upload either:

- a PNG export of `public/oss-cover.svg`
- or a PNG export of `public/oss-social-square.svg`

Recommended alt text:

First LLM Studio, an open-source local-first coding agent workbench for Apple Silicon with MLX runtimes, benchmark ops, replay, trace review, and mixed local-versus-remote comparisons.
````

</details>
