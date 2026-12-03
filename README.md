# First LLM Studio

**Should you switch the model on your Mac? Decide with the tasks you actually do.**

[简体中文](./README.zh-CN.md) · [Watch the narrated demo](https://cdn.jsdelivr.net/gh/ChrisChen667788/Your-First-LLM-Studio@d93f2cf8908c170fe099b66729295447cdc425a5/docs/media/personal-evaluation/film.mp4) · [Read the measured results](./docs/personal-evaluation-evidence.md) · [Get the six-task Chinese starter pack](./docs/media/personal-evaluation/data/chinese-device-comparison.json)

First LLM Studio is a local-first workbench for Apple Silicon. Use Models, Compare, Fine-tune and Benchmarks to try configurations side by side. The **Local LLM Lab personal evaluation preview** adds a decision for each task: whether to keep the baseline or adopt the candidate, which answers drove that judgment, and which mistake to test automatically the next time you change a model, quantization or LoRA.

You can inspect the preview today with only the public answers and a Python interpreter. The installation commands below start the existing public workbench.

[![Chinese walkthrough of a model switch, a repeated receipt error and a LoRA comparison](./docs/media/personal-evaluation/poster.jpg)](https://cdn.jsdelivr.net/gh/ChrisChen667788/Your-First-LLM-Studio@d93f2cf8908c170fe099b66729295447cdc425a5/docs/media/personal-evaluation/film.mp4)

[Play the 76-second Chinese walkthrough](https://cdn.jsdelivr.net/gh/ChrisChen667788/Your-First-LLM-Studio@d93f2cf8908c170fe099b66729295447cdc425a5/docs/media/personal-evaluation/film.mp4) · [Download MP4](https://raw.githubusercontent.com/ChrisChen667788/Your-First-LLM-Studio/main/docs/media/personal-evaluation/film.mp4) · [Chinese subtitles](https://raw.githubusercontent.com/ChrisChen667788/Your-First-LLM-Studio/main/docs/media/personal-evaluation/film.zh-CN.srt) · [Read the transcript](./docs/media/personal-evaluation/transcript.md)

## Three decisions on one Mac

| Question | What happened on the author’s Apple Silicon Mac | Decision in the saved report |
| --- | --- | --- |
| Switch from Qwen3 0.6B to 4B Instruct 4-bit for Chinese document citations? | Place the evidence at the beginning, middle, end, or leave it out. At **both** 12 and 160 paragraphs, 0.6B passed **0/4** and 4B passed **4/4**. The same four source groups were reused at both lengths. | **Adopt 4B for this task.** It returned the exact quote when present and two nulls when the source had no answer. |
| Did a new candidate fix a previous receipt error? | Import a new ¥36 receipt. The preview brings back last time’s ¥79 case. The 4B model returned two valid JSON objects; 0.6B wrapped both answers in Markdown fences. | **The old case passed; overall evidence was insufficient.** There was one fresh holdout and incomplete evidence about the effective thinking mode in that run. |
| Is a local LoRA worth keeping for amount extraction? | With the same 0.6B base, the adapter produced parseable objects on all three receipts. It returned strings for all three amounts and read a payment of 110 as `"10"`. Both configurations passed **0/3** strict checks. | **Neither meets the requirement.** The consuming system needs a numeric amount with the right value. |

The film replays three archived reports (18 answers); the downloadable records also include the second document length. Captured **3 December 2026** using author-written Chinese material and real local generation. Inspect all 26 original answers across the four runs, including both document lengths. The verification script recomputes the JSON checks without a model. [Evidence and method](./docs/personal-evaluation-evidence.md) · [Original answers](./docs/media/personal-evaluation/data/answers.json)

## How the personal evaluation works

1. **Bring a baseline, a candidate and a task.** Choose a known model and change one thing. Import your own cases, group related rewrites by source and reserve fresh material. Declare must-pass cases, scenario weights and a time or call budget before generation.
2. **Inspect the answer that moves the decision.** Use strict JSON types and values for extraction, exact quotes and abstention for documents, or a blind vote for tone. Compare quality with latency and available runtime measurements. Missing configuration evidence stays visible.
3. **Keep the mistake.** Collect a failed answer from history or Compare. The next candidate inherits relevant cases. The report counts old failures separately from fresh holdouts. A private export preserves the original text for offline rescoring; a shareable summary contains aggregate counts.

![Recorded interaction opening a real comparison and inspecting its deciding samples](./docs/media/personal-evaluation/walkthrough.gif)

## Where it earns its keep

| Who is choosing | A practical use |
| --- | --- |
| Local-model enthusiasts | Choose which model or quantization deserves space on your machine. Try your own document lengths and record the wait you can tolerate. |
| A solo developer shipping structured output | Save a receipt that broke your parser. Check that the next model returns the right type **and** value before replacing the backend. |
| A team evaluating models for a delivery | Put the acceptance rule and the deciding examples in the same report. Sales engineering can show why a configuration fits a workflow; delivery can rerun the same cases after an upgrade. |

In one configured replay, Lab and Promptfoo reached the same four judgments on the same saved replies. Lab automatically selected the old case when the new task was added, saving one case-list edit in that workflow. Both reused the original answers. Team adoption, financial returns and labor savings have yet to be measured.

## Inside the workbench

**Set up the comparison.** Choose the two targets and the material before spending inference time.

![Preview of the selected targets, task pack and run configuration](./docs/media/personal-evaluation/setup.png)

**Read a decision alongside its evidence.** Open a representative row to see both original answers, the failing rule and the source.

![Measured citation result and original responses from the baseline and candidate](./docs/media/personal-evaluation/decision.png)

**Retest an old failure.** The old receipt and new holdout each have their own denominator.

![Receipt comparison showing the regression case, fresh holdout and insufficient evidence](./docs/media/personal-evaluation/regression.png)

**Review the adapter.** A valid JSON object can still contain an unusable amount.

![Measured base versus LoRA output on a Chinese receipt](./docs/media/personal-evaluation/lora.png)

**Price the extra wait on your own hardware.** In this two-receipt run the median total latency was 276.5 ms for 0.6B and 439.5 ms for 4B. Each figure summarizes two answers on this Mac.

![Local runtime costs for the two configurations in the receipt comparison](./docs/media/personal-evaluation/performance.png)

The broader workbench also includes Agent, Retrieval, Experiments and runtime monitoring. [Models UI](./docs/assets/product-tour/2026-10-06/models.png) · [Compare UI](./docs/assets/product-tour/2026-10-06/compare.png) · [Fine-tune UI](./docs/assets/product-tour/2026-10-06/fine-tune.png) · [Full product tour](./docs/product-tour-and-positioning-2026-10-06.md)

## Try it

**Start with the evidence.** Download `answers.json` and `verify.py` into the same directory and run `python3 verify.py`. From a repository checkout use the command below. The separate six-task starter pack covers revised quotes, ordinary receipts and missing amounts; replace the materials and acceptance rules with your own. [Verification script](./docs/media/personal-evaluation/data/verify.py) · [Task pack](./docs/media/personal-evaluation/data/chinese-device-comparison.json)

```sh
python3 docs/media/personal-evaluation/data/verify.py
```

**Run the public workbench.** On an Apple Silicon Mac with Node.js 22, clone the source and start the web app. Open the address printed by Next.js (default port 3011), then use **Models → Compare → Benchmarks**. Local MLX generation also requires Python, MLX and compatible model weights. Remote providers are optional. [Gateway setup and configuration](https://github.com/ChrisChen667788/Your-First-LLM-Studio/blob/1ec43611d305c21d2c4c1a5af756554895cd88dc/README.md#start-the-local-model-gateway)

```sh
git clone https://github.com/ChrisChen667788/Your-First-LLM-Studio.git
cd Your-First-LLM-Studio
npm ci
npm run dev
```

The personal upgrade screens shown here were captured in the **local development preview**. This documentation update publishes the media, sample tasks and answer records. The public source reports **1.5.1**; the latest downloadable GitHub Release is **v0.4.0**. The 20–39B dense/MoE and Q4/Q5 paths have protocol tests; hardware speed, memory and quality at those sizes still need real-device measurements. [Release status](./release-state.json) · [GitHub Releases](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases) · [Version history and earlier results](https://github.com/ChrisChen667788/Your-First-LLM-Studio/blob/1ec43611d305c21d2c4c1a5af756554895cd88dc/README.md#major-version-story) · [MIT license](./LICENSE)
