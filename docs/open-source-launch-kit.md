# Open Source Launch Kit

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
