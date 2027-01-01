# First LLM Studio

**Should you switch local models?** Compare two models, quantizations or LoRA adapters on your own tasks. Inspect the exact answer and wait time that changed your decision. Save a failure and test it again when the next model arrives.

[简体中文](./README.zh-CN.md) · [Quick start](#quick-start) · [Replay a run](#replay) · [Answers](#answers) · [Performance](#performance) · [LoRA](#lora) · [Gallery](#gallery) · [Releases](./CHANGELOG.md#downloads)

<a id="简体中文"></a>
<a id="english"></a>

[![Both models counted nine pens. One wrote 12 instead of SKU 0032. A paired retry increased comparable tasks from three to five, with one required task still unscorable.](./docs/assets/stock-replay/replay-en.gif)](./examples/stock-replay/README.md)

**Would you let this answer update your inventory?** Both replies parse as JSON. Both say nine pens. Only one keeps the right SKU. This animation follows a saved run on an M1 Max. [Inspect both replies and replay the retry](./examples/stock-replay/README.md) without loading a model.

[Source preview `9.459.0-dev.1`](./CHANGELOG.md#downloads) · [36-second demo](#demo) · [Screenshots](#gallery) · [Docs](./docs/README.md) · [Media kit](./docs/media-kit.md)

[Start with two replies](./docs/resolve-validation.md) · [Why did the new model win?](./docs/fair-validation.md) · [Compare two chat exports](./docs/excerpt-validation.md) · [Does the fix survive a row shuffle?](./docs/review-369.md) · [Quoted or actually delivered?](./docs/statement-validation.md) · [When should a model ask first?](./docs/movement-validation.md) · [Same 30 kg, different goods](./docs/batch-validation.md) · [One missing row, one duplicate, same total](./docs/basis-validation.md) · [Better model or newer source data?](./docs/revision-validation.md) · [Review your first week](./docs/workload-validation.md) · [Compare chat replies with the work you delivered](./docs/adoption-validation.md) · [Review changes across drafts](./docs/provenance-validation.md) · [Earlier checks](./docs/history-audit-279.md)

**Preview status** — This update ships as source only. Local checks cover the build and 99 routes. Independent testing on other devices, screen reader sessions and repeat use during real model switches are still pending. [Distribution and production limits](./release-state.json)

## Quick start

Start from the **current source**. The [published release and Mac preview](./CHANGELOG.md#downloads) are older. You need Git and Node.js 22.13 or newer in the 22.x line. The example needs no model weights or API key.

```sh
git clone --depth 1 https://github.com/ChrisChen667788/Your-First-LLM-Studio.git
cd Your-First-LLM-Studio
npm ci
npm run doctor:local
npm run dev:local
```

1. **Explore without inference.** After the server starts, open the [offline example](http://127.0.0.1:3011/benchmarks/upgrade?example=1). Read the two saved answers and the reason for the verdict.
2. **Run your own comparison.** Open [Evaluate an upgrade](http://127.0.0.1:3011/benchmarks/upgrade), connect your local server, and pick two configurations. Use **Import a local JSON pack** for the [meeting tasks](./examples/model-switch/README.md) or paste your own. Check the call count before **Save comparison plan** and **Start evaluation**.
3. **Come back with a new model.** Keep a failed task enabled. Reopen the same series in the same project and scenario to retest it alongside fresh examples. The report can recommend switching, keeping your current setup, or collecting more evidence.

Already have the original public run files? Use [Reopen measurements](./docs/observations-validation.md) to inspect first text and completion times offline. Add the optional receipt to compare settings and load states.

<a id="replay"></a>
## Two tasks missing. Why retry three?

In a six-task inventory check, we stopped the second model after task 4. Tasks **5 and 6** had no answer from B. Task **3** had an answer in the wrong format. We added it to the retry and marked it as required for B.

[![Four screens from the app. Open the interrupted run, select the missing tasks, add a format error, and inspect the required task after retry.](./docs/assets/stock-replay/workflow-en.gif)](./examples/stock-replay/README.md)

Both configurations ran the same three tasks again. **Comparable pairs rose from 3/6 to 5/6.** Of those five, A passed zero and B passed two. B still failed the format check on task 3, so the verdict stayed **insufficient evidence**. The original answers remain available.

[Open inventory reports](http://127.0.0.1:3011/benchmarks/device-check#inventory) · [Compare model settings](./docs/stock-identity.md) · [Replay with the included files](./examples/stock-replay/README.md) · [Interrupted run](./docs/assets/stock-replay/live-en-stop.png) · [After retry](./docs/assets/stock-replay/live-en-after.png) · [Separate full run](./docs/assets/stock-replay/live-en-full.png)

### What else can I check?

| Question | Start here |
|---|---|
| I have answers from another tool. Do I need to rerun everything? | [Separate prompts from the answer key](./docs/portable-validation.md), import replies, and check which tasks still need a retest. |
| The scores tied. Did the new model break a working case? | [Compare two JSONL outputs](./docs/dual-batch.md) against the same reference. Follow a regression back to its row. |
| Would one critical failure change my choice? | [Mark a required task](./docs/dual-decision.md) and inspect how the verdict changes when a row is excluded. |
| Did the model call the right tool with the right arguments? | [Inspect a saved reply](./docs/tool-expectation.md) locally. The check never executes the tool. |
| Did the model change or did my criteria change? | [Compare two decisions](./docs/decision-return.md) under both sets of rules. |

### Would you wait 149 ms longer for the correct meeting time?

[![The smaller Qwen3.5 kept Wednesday at 3 pm. The 4B model correctly extracted Thursday at 10 am, taking 149 ms longer.](./docs/assets/model-switch/meeting-en.png)](./features/benchmark/offline-pairs.json)

If the answer goes straight into your calendar, the difference between Wednesday and Thursday matters more than the delay. This saved MLX run used different chat templates as well as different weights. Try your own messages before switching.

[Original prompt and answers](./features/benchmark/offline-pairs.json) · [Four tasks to try](./examples/model-switch/README.md)

<a id="demo"></a>
### 36-second demo · Debug Python and update a calendar

<p align="center">
  <a href="https://raw.githubusercontent.com/ChrisChen667788/Your-First-LLM-Studio/main/docs/assets/product-tour/everyday/first-llm-studio.mp4">
    <img src="./docs/assets/product-tour/everyday/first-llm-studio.gif" width="800" alt="Two models debug Python and read a rescheduled meeting. Play the 36-second walkthrough.">
  </a>
</p>

[Play the film](https://raw.githubusercontent.com/ChrisChen667788/Your-First-LLM-Studio/main/docs/assets/product-tour/everyday/first-llm-studio.mp4) · [Transcript and all 12 answers](./docs/product-film-everyday.md) · [Reproduce a retest](./docs/model-switch-walkthrough.md)

## What changed the decision?

<a id="answers"></a>

### Can the application use this answer?

Give an expense tracker two receipts for 32 and 27 yuan. It needs one numeric JSON field. The 0.6B model put arithmetic inside a code block. The 4B model returned a usable `59`. Across three required tasks the base passed 0/3 and the 4B configuration passed 3/3. Adding a LoRA to the smaller base still gave 0/3. Quantization differed between the two base models, too.

| [Switch models · What improved](./docs/assets/verified-goals-2026-12-13/verified-model.png) | [Try a LoRA · What still failed](./docs/assets/verified-goals-2026-12-13/verified-lora.png) |
|---|---|
| ![The exact answer supporting the model switch on this pack](./docs/assets/verified-goals-2026-12-13/verified-model.png) | ![The same critical task still fails with the adapter](./docs/assets/verified-goals-2026-12-13/verified-lora.png) |

[See the three tasks and configurations](./docs/development-updates-2026-12-13-followup.md)

### One missing field, 2.737 seconds of extra waiting

Extract the archive room code from a handover note. Return both the code in `answer` and the sentence that supports it in `quote`. Both Qwen3.5 configurations ran in MLX at 4-bit on an M1 Max with 32 GiB.

| Model | What came back on task 3 | Full response | Strict passes across four variants |
|---|---|---:|---:|
| 0.8B | The quote alone | 657 ms | 0/4 |
| 4B | Both required fields | 3,394 ms | 1/4 |

[![Original text, the two JSON responses, the missing field and the option to save this failure](./docs/assets/local-evaluation-2026-12-26/answers-en.png)](./docs/assets/local-evaluation-2026-12-26/answers-en.png)

**Task 4 exposed a bigger risk.** Remove the archive room code and both models return the equipment room code. Both fields should have been null. Save this as a must-pass test for the next model.

All four variants came from one note. The report separates familiar tasks, unseen examples and public tests. Here, three fresh sources would cost six more calls at one question per source and one run per model.

| [Wrong room, two wrong answers](./docs/assets/local-evaluation-2026-12-26/case-4-zh.png) | [What the next test will cost](./docs/assets/local-evaluation-2026-12-26/decision-zh.png) |
|---|---|
| ![Both models quote the wrong room](./docs/assets/local-evaluation-2026-12-26/case-4-zh.png) | ![Report separating familiar, fresh and public tasks](./docs/assets/local-evaluation-2026-12-26/decision-zh.png) |

[All ten original screenshots, run settings and reproduction steps](./docs/local-evaluation-2026-12-26.md)

### Did the next model fix the mistake you saved?

On a different test, four Chinese notices repeated three times gave both models **6/12**. Each missed the same two notices every round. Repetition checks consistency. It still leaves only four sources, none held out. Studio reported **insufficient evidence**.

[![Round-by-round results for four notices show which tasks failed consistently](./docs/assets/model-switch/repeat-live-en-dark.png)](./docs/model-switch-walkthrough.md)

In a separate single-round comparison, the meeting moved from Tuesday to Thursday. Save the failed case and keep it enabled. Studio tests it again when you compare the same project, task series and scenario. The candidate still scored **0/1**, just as it did the first time. Open the earlier answer to see what went wrong.

[![A previously failed scheduling task still fails on retest, with a link to the original report](./docs/assets/model-switch/history-replay-zh-CN-light.png)](./docs/model-switch-walkthrough.md)

### Review the answer before revealing the model

Compare writing, translations or code anonymously. Check facts, vote, then reveal identities when you finish. In this recording, inspect a Python fix for an empty list, then check two replies about a rescheduled meeting.

[![A recording of anonymous review for Python and scheduling tasks](./docs/assets/product-tour/everyday/review.gif)](./docs/product-film-everyday.md)

The film and the anonymous review above use a separate Qwen3 0.6B and 4B comparison. Six everyday tasks produced 12 answers with no preference votes during recording. [Read the answers and captions](./docs/product-film-everyday.md)

<a id="performance"></a>
## How much work can your machine handle?

**144 answers were correct and on time. Why start with two requests in flight?** On an M1 Max with 32 GiB, Ollama ran `qwen3:0.6b` Q4_K_M. The preset goals required every answer to be correct within five seconds, at least 80 useful results per minute per window and a median wait of at most 250 ms for the first visible text in every window.

| In flight | Correct on time, both runs | Useful results/min, A / B | Worst window, first text P50 |
|---|---:|---:|---:|
| 1 | 48/48 | 269.4 / 285.6 | 166 ms |
| **2** | **48/48** | **459.8 / 488.6** | **151 ms** |
| 4 | 48/48 | 609.1 / 598.7 | 266 ms, over target |

[![Two runs compared against the same latency, correctness and throughput goals](./docs/assets/verified-goals-2026-12-13/goals-ab.png)](./docs/development-updates-2026-12-13-followup.md)

Four in flight processed more receipts, but window three of run B hit 265.521 ms. For interactive use, start at two. For batch work, set a different latency target and measure again. Each level ran three windows per run, reusing the same eight short receipts. This checks client load on one machine. Sustained capacity and parallel decoding need separate tests.

**Replay without inference.** Save [run A](./docs/assets/verified-goals-2026-12-13/load-a.json) and [run B](./docs/assets/verified-goals-2026-12-13/load-b.json). Import them in [Device testing](http://127.0.0.1:3011/benchmarks/device-check) after startup. [Test your hardware](./docs/device-feedback.md) · [Inspect the slow window](./docs/assets/verified-goals-2026-12-13/goal-b.png)

<details>
<summary>See a separate 96-request run with both fixed concurrency and scheduled arrivals</summary>

A separate Ollama `qwen3:0.6b` run on this Mac measured 24 requests each at one, two and four in flight, then 24 at two arrivals per second. The first three stages keep the client busy. The last lets you inspect queueing when work arrives on a schedule.

[![Load, completion and waiting time across four stages](./docs/assets/local-check-2026-12-13/device-check.png)](./docs/development-updates-2026-12-13.md)

</details>

### What if a correct answer arrives too late?

Four serial Ollama requests all returned correct answers in a separate run. Replay them with a **300 ms** deadline and **0/4** qualify. At **352 ms**, three qualify. The recorded result stays intact.

[![Saved timings with the original five-second deadline and a trial limit of 300 ms](./docs/assets/model-switch/device-budget-en-dark.png)](./docs/model-switch-walkthrough.md#deadline)

| [First text, full answer and cold start](./docs/assets/local-evaluation-2026-12-26/timing-en.png) | [Time spent waiting for a failure](./docs/assets/decision-2026-12-13/failed-wait.png) |
|---|---|
| ![MLX timing and allocator peaks for two models](./docs/assets/local-evaluation-2026-12-26/timing-en.png) | ![Three scored answers passed and one failed request remained in the denominator](./docs/assets/decision-2026-12-13/failed-wait.png) |

The refund test on the right took 617 ms across three successful calls plus 113 ms for a failed request. The report counts all **730 ms** and shows both 3/3 scored and 3/4 planned. [See how the failure was handled](./docs/decision-report-2026-12-13.md)

### Development preview · compare repeat runs

On the same Mac, a separate Ollama test ran `qwen3.5:0.8b` Q8_0 twice. At each load, each run had two windows of four receipt extractions. Both levels produced **16/16** correct within five seconds across the two runs. Four requests per window give too little data for P95 or P99. This screen comes from an unreleased build.

![Two local runs showing 8/8 per run, 16/16 per load and missing item-level records](./docs/assets/model-switch/ollama-recheck-zh-CN.png)

<a id="lora"></a>
## Did the LoRA improve the answer or just the format?

An order cost 86 yuan. The customer received a 16-yuan refund. The base and adapter both returned `{"amount":69}`. Both produced valid JSON on every task. Both missed the correct amount by one yuan.

[![Qwen3 0.6B with and without the adapter passed 4/4 format checks and 3/4 value checks](./docs/assets/decision-2026-12-13/lora-value.png)](./docs/decision-report-2026-12-13.md)

| Same four tasks | Strict passes | Sum of four request times per side |
|---|---|---|
| 0.6B → same base with LoRA | 3/4 → 3/4 | 736 → 506 ms |
| 0.6B → 4B | 3/4 → 4/4 | 565 → 1,564 ms |

The 4B model fixed the refund and took longer. The improvement fell short of the switch criteria, so the report recommended keeping the current setup. [Answers and timings](./docs/decision-report-2026-12-13.md) · [Separate three-seed test before loading, with LoRA and after unloading](./docs/local-evaluation-2026-12-26.md)

**From a training curve to an answer.** On Apple Silicon, train a lightweight MLX LoRA, review validation loss, select a checkpoint and retest it on your tasks. This separate archived Qwen3 4B 4-bit run completed 816 steps. The lowest recorded validation loss was 0.066 at step 800.

[![Training curve with saved checkpoints and the selected step marked](./docs/assets/screenshots/fine-tune-qwen4b-lora-chart.png)](./docs/release-evidence/finetune-qwen4b-lora-2026-07-01/README.md)

## Find tests in your language

Use the interface in English, 简体中文, 繁體中文, 日本語 or 한국어. Import your own tasks locally or find Belebele and MMMLU files by language. Check subjects, independent sources and the call budget before starting a run.

[![Ten questions from ten subjects sampled from a local Japanese MMMLU file](./docs/assets/model-switch/real-en.png)](./docs/model-switch-walkthrough.md#sampling)

The preview above shows ten questions. A separate draw of 100 from 14,041 eligible Japanese records covered all 57 subjects. This tests sampling only. [Budget for five English and five Chinese tasks](./docs/assets/local-evaluation-2026-12-26/catalog-en.png)

**Workspace responsiveness.** In local synthetic tests, median time to reweight 800 pairs fell from 55.10 to 4.06 ms. Drawing 100 items from 14,041 rows fell from 17.60 to 6.33 ms. Both measure local computation and exclude model inference. [Sampling and scoring performance](./docs/continuation-50-r31-r80-2026-12-27.md)

**Archived MATH-500 result.** One local 0.6B run scored 160/500, or 32%. Math-Verify replay agreed with all 500 grading decisions. The older record lacks the information needed for a verified paired comparison.

[![MATH-500 scores by subject and difficulty with replay agreement and timing](./docs/assets/screenshots/math500-reproducibility-performance.png)](./docs/decision-report-2026-12-13.md)

## Local models and APIs

| What you have | Where to start |
|---|---|
| Ollama or LM Studio | Start the server, then connect from the upgrade page. Check that a model returns visible text before running a worksheet. |
| Apple Silicon and MLX | [Start the gateway](./CONTRIBUTING.md#optional-mlx-gateway-on-apple-silicon). Two 4-bit Qwen3.5 presets, compatible discovered weights and mounted adapters are available when installed. |
| GGUF, llama.cpp, LocalAI, vLLM or SGLang | Load weights in a compatible server. Check loopback discovery and streaming on your setup. |
| A provider account | 8 presets across 7 providers. OpenAI Codex and GPT, Claude, DeepSeek, MiniMax, Kimi, GLM and Qwen. Access varies by account and workflow. |

**Upgrade evaluations accept local targets only.** A local server can forward requests upstream. Check its settings before using private data. Remote chat and benchmark calls can send content off device and incur charges. [Setup, protocols and tested limits](./docs/benchmark-lane-comparison.md)

**Large models and MoE.** Check memory for resident weights and cache, effective context, returned model identity and truncation. Active parameters alone cannot size a 20B–35B MoE deployment. Measure on your own device.

<a id="gallery"></a>
## Eight workspaces in pictures

Check the weights in Models, narrow your choices in Compare, then save the tasks that matter for the next evaluation. Revisit the settings and answers in Experiments.

These archived October 2026 views show the layout of a local build with a fresh, isolated workspace. Open a title for the original 1920 × 1200 image. [Capture notes](./docs/assets/product-tour/2026-10-06/manifest.json)

| [Models · Check weights and hardware](./docs/assets/product-tour/2026-10-06/models.png) | [Compare · Try one prompt on both models](./docs/assets/product-tour/2026-10-06/compare.png) |
|---|---|
| ![Models · Check weights and hardware](./docs/assets/product-tour/2026-10-06/models.png) | ![Compare · Try one prompt on both models](./docs/assets/product-tour/2026-10-06/compare.png) |

| [Chat · Try everyday tasks and tools](./docs/assets/product-tour/2026-10-06/agent.png) | [Benchmarks · Pin tasks and scoring rules](./docs/assets/product-tour/2026-10-06/benchmarks.png) |
|---|---|
| ![Chat · Try everyday tasks and tools](./docs/assets/product-tour/2026-10-06/agent.png) | ![Benchmarks · Pin tasks and scoring rules](./docs/assets/product-tour/2026-10-06/benchmarks.png) |

| [Fine-tune · Set up training and checkpoints](./docs/assets/product-tour/2026-10-06/fine-tune.png) | [Retrieval · Check the cited passage](./docs/assets/product-tour/2026-10-06/retrieval.png) |
|---|---|
| ![Fine-tune · Set up training and checkpoints](./docs/assets/product-tour/2026-10-06/fine-tune.png) | ![Retrieval · Check the cited passage](./docs/assets/product-tour/2026-10-06/retrieval.png) |

| [Experiments · Revisit run settings](./docs/assets/product-tour/2026-10-06/experiments.png) | [Admin · Inspect services and configuration](./docs/assets/product-tour/2026-10-06/admin.png) |
|---|---|
| ![Experiments · Revisit run settings](./docs/assets/product-tour/2026-10-06/experiments.png) | ![Admin · Inspect services and configuration](./docs/assets/product-tour/2026-10-06/admin.png) |

More archived results　[96 receipt requests](./docs/development-updates-2026-12-13.md) · [Runtime performance](./docs/assets/screenshots/runtime-fabric-live-performance.png) · [Ollama service checks](./docs/assets/screenshots/local-server-live-acceptance.png) · [Methods and limits](./docs/release-evidence/v3.1.4-high-resolution-live-machine-capture-2026-08-30.md)

## Community

[Ask a question](https://github.com/ChrisChen667788/Your-First-LLM-Studio/discussions/categories/q-a) · [Report a bug](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/new?template=bug_report.yml) · [Test a device](./docs/device-feedback.md) · [Contribute](./CONTRIBUTING.md) · [ModelScope](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio) · [MIT](./LICENSE)

If you tried a second model, [tell us what you reused or why you started over](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/19). Leave out prompts, outputs, private paths and credentials. [Report security issues privately](./SECURITY.md).
