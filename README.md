# First LLM Studio

**Would you switch local models if the new one still made the same mistake?** Run both on your own tasks, inspect the answers that change the decision, and save failures for the next comparison.

[简体中文](./README.zh-CN.md) · [Quick start](#quick-start) · [Four tasks to try](./examples/model-switch/README.md) · [Model support](./docs/benchmark-lane-comparison.md) · [What changed](./CHANGELOG.md) · [Docs](./docs/README.md)

<a id="简体中文"></a>
用自己的任务决定是否换模型、量化或 LoRA。把这次出错的题留下，下次先看它有没有改对。[看实测结果](./docs/model-switch-walkthrough.md)

<a id="english"></a>
<p align="center">
  <a href="https://raw.githubusercontent.com/ChrisChen667788/Your-First-LLM-Studio/main/docs/assets/product-tour/everyday/first-llm-studio.mp4">
    <img src="./docs/assets/product-tour/everyday/first-llm-studio.gif" width="800" alt="Two models debug Python and read a rescheduled meeting. Play the 36-second walkthrough.">
  </a>
</p>

[Watch the 36-second film](https://raw.githubusercontent.com/ChrisChen667788/Your-First-LLM-Studio/main/docs/assets/product-tour/everyday/first-llm-studio.mp4) · [Captions and answers](./docs/product-film-everyday.md) · [See a real retest](./docs/model-switch-walkthrough.md)

## Quick start

Use the **current source** for the features below. The [published release and Mac preview](./CHANGELOG.md#downloads) are older. You need Git and Node.js 22.13 or newer in the 22.x line. The example needs no model weights or API key.

```sh
git clone --depth 1 https://github.com/ChrisChen667788/Your-First-LLM-Studio.git
cd Your-First-LLM-Studio
npm ci
npm run doctor:local
npm run dev:local
```

1. **Explore without inference.** After the server starts, open the [offline example](http://127.0.0.1:3011/benchmarks/upgrade?example=1). Read the two saved answers and the reason for the verdict.
2. **Run your own comparison.** Open [Evaluate an upgrade](http://127.0.0.1:3011/benchmarks/upgrade), connect your local server, and pick two configurations. Use **Import a local JSON pack** for the [meeting tasks](./examples/model-switch/README.md) or paste your own. Check the call count before **Save comparison plan** and **Start evaluation**.
3. **Come back with a new model.** Keep a failed task. Reopen the series, retest that failure, then check fresh examples. The report can recommend switching, keeping your current setup, or collecting more evidence.

## What changed the decision?

On one M1 Max, Qwen3.5 0.8B and 4B each scored **6/12** on four Chinese notices repeated three times. Both missed the same two notices every round. A meeting moved from Tuesday to Thursday kept failing a separate retest. With no independent holdout, Studio reported **insufficient evidence**. [Read the answers and reproduce the run](./docs/model-switch-walkthrough.md).

Speed can change the outcome too. In a separate four-request Ollama run, all four answers were correct. None finished within 300 ms. Replaying the saved timings gives a 352 ms minimum to get three of four on time.

![Saved Ollama timings with a 300 ms deadline and a 75% target](./docs/assets/model-switch/device-budget-en-dark.png)

## Local models and APIs

| What you have | Where to start |
|---|---|
| Ollama or LM Studio | Start the server, then connect from the upgrade page. Check that a model returns visible text before running a worksheet. |
| Apple Silicon and MLX | [Start the gateway](./CONTRIBUTING.md#optional-mlx-gateway-on-apple-silicon). Two 4-bit Qwen3.5 presets, compatible discovered weights and mounted adapters are available when installed. |
| GGUF, llama.cpp, LocalAI, vLLM or SGLang | Load weights in a compatible server. Check loopback discovery and streaming on your setup. |
| A provider account | 8 presets across 7 providers. OpenAI Codex and GPT, Claude, DeepSeek, MiniMax, Kimi, GLM and Qwen. Access varies by account and workflow. |

**Upgrade evaluations accept local targets only.** A local server can forward requests upstream. Check its settings before using private data. Remote chat and benchmark calls can send content off device and incur charges. [Setup, protocols and tested limits](./docs/benchmark-lane-comparison.md)

## Pick a workflow

- **Try another language.** Find Belebele or MMMLU tests, download only the files you need, then preview the languages, subjects and independent sources. [Sample preview](./docs/model-switch-walkthrough.md#sampling)
- **Compare open answers.** Check facts before voting, swap sides and reveal identities when finished. [Blind review and repeat runs](./docs/continuation-50-r31-r80-2026-12-27.md)
- **Validate a LoRA.** Compare the base, adapter and unloaded model on matching inputs. Check values separately from formatting. [Worked example](./docs/decision-report-2026-12-13.md)

## Community

[Ask a question](https://github.com/ChrisChen667788/Your-First-LLM-Studio/discussions/categories/q-a) · [Report a bug](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/new?template=bug_report.yml) · [Test a device](./docs/device-feedback.md) · [Contribute](./CONTRIBUTING.md) · [ModelScope](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio) · [MIT](./LICENSE)

If you tried a second model, [tell us what you reused or why you started over](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/19). Leave out prompts, outputs, private paths and credentials. [Report security issues privately](./SECURITY.md).
