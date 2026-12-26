# First LLM Studio

[English](./README.md#english) · [模型与 API 接入指南](./docs/benchmark-lane-comparison.md)

**哪款本地模型值得换？** 用自己的任务在本机跑一轮，逐题核对答案和等待时间。把踩过的坑留下，下次换模型时再测。

![Release](https://img.shields.io/github/v/release/ChrisChen667788/Your-First-LLM-Studio?label=release)
![License](https://img.shields.io/github/license/ChrisChen667788/Your-First-LLM-Studio)
![Node 22](https://img.shields.io/badge/Node-22.13%2B%20%2822.x%29-0f172a)
![MLX on Apple Silicon](https://img.shields.io/badge/MLX-Apple%20Silicon-06b6d4)

<p align="center">
  <a href="https://raw.githubusercontent.com/ChrisChen667788/Your-First-LLM-Studio/main/docs/assets/product-tour/everyday/first-llm-studio.mp4">
    <img src="./docs/assets/product-tour/everyday/first-llm-studio.gif" alt="First LLM Studio · 用两款本地模型解决代码报错和会议改期问题" width="800">
  </a>
</p>

**[Your Daily Model / 默认用哪一个？ · Watch the film · 36s / 观看中文配音版](https://raw.githubusercontent.com/ChrisChen667788/Your-First-LLM-Studio/main/docs/assets/product-tour/everyday/first-llm-studio.mp4)** · [UI replay / 实机回放](./docs/assets/product-tour/everyday/review.gif) · [Results & captions / 六题结果与字幕](./docs/product-film-everyday.md)

新模型修好了代码里的报错，却和旧模型一样，把改到周四的周会记成了周三。你会把它设成默认吗？

## 用自己的任务试模型

选几件上周做过的事，比如从群聊里找改期通知、核对退款金额、修一处代码报错。放入一道旧模型答错过的题，提前标好哪些题必须通过。跑完看哪一题改变了结果、慢了多久、新材料够不够支持换模。

**一次实测**　Qwen3.5 4B 补齐了 0.8B 漏掉的字段，这一题多等了 2.737 秒。删去目标编号后，两边都认错了房间。同一份材料改写四次，仍然只有一个来源。先留住这个错例，再找新材料复测。[看原答与判分](./docs/local-evaluation-2026-12-26.md)

## 最近更新 · 主分支源码

- **换模型时沿用上次题单。** 旧错例、新私题和公开题分开看。缺少新材料时，先算出补测需要多少次调用。
- **查清哪道题改变了结果。** 并排看原答、首字和整题等待。只调上下文窗口时，逐题核对模型实际读到了什么。
- **验证 LoRA 的收益。** 对照基座、挂载和卸载后的回答，区分格式错误和业务值错误。

[重要更新与版本选择](./CHANGELOG.md) · [10 张实机截图](./docs/local-evaluation-2026-12-26.md) · [在自己的设备上复测](./docs/device-feedback.md) · [反馈与贡献者署名](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/19)

源码基线 `1.5.1` · [正式发布 v0.4.0](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v0.4.0) · [Mac 预览版 v1.1.0-rc.2](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v1.1.0-rc.2)

## 快速开始

在仓库根目录使用 Node 22.13 及以上的 22.x 版本。没有模型或云端账号也能先看离线示例。

```bash
npm ci
npm run doctor:local
npm run dev:local
```

打开[换模评测](http://127.0.0.1:3011/benchmarks/upgrade)，选择「连接本机推理服务」，或使用下方 MLX 网关。选好两份配置和题目，核对接收地址与调用预算。点「保存评测方案」，再点「先试跑一题」（额外 2 次调用）。只有一个可见模型时可检查连接，配对比较还需第二份配置。

可以粘贴私题、导入 JSON，也可以点「查找公开题库」，按语言搜索 Belebele 和 MMMLU。选择另一种语言可做同题对照。逐份点击「下载」，再点「选用本地题库」。搜索在本机完成，下载和核对来源会访问 Hugging Face。公开题与新的私人留出题分开计分。

<details>
<summary>可选 · 启动本地 MLX 网关</summary>

此步骤适用于 Apple Silicon Mac。建议单独使用 Python 3.12 环境。连接已有本机服务可跳过此步骤。自定义数据目录时请在两个终端设置相同的 `LOCAL_AGENT_DATA_DIR`。网关启动后，在另一终端先执行 `npm run doctor:local -- --mlx`，再启动工作台。工作台已占用 3011 时，自检命令末尾加 `--port 3012` 或另选空闲端口。

### 启动本地模型网关

```bash
python3.12 -m venv .venv
source .venv/bin/activate
pip install -U pip
pip install mlx mlx-lm
python scripts/local_model_gateway_supervisor.py
```

网关健康检查

- [http://127.0.0.1:4000/health](http://127.0.0.1:4000/health)

</details>

<details>
<summary>沿用已有数据或指定数据目录</summary>

在终端设置 `LOCAL_AGENT_DATA_DIR`，或在自检和启动命令后都加上 `-- --data-dir "原数据目录"`。参数优先，以上两步选择目录时不读取 `.env`。首次使用时，`local-agent-lab/observability` 位于 macOS 的 `~/Library/Application Support`、Windows 的 `%LOCALAPPDATA%` 或 Linux 的 `$XDG_DATA_HOME`（默认 `~/.local/share`）下。检测到旧记录时沿用原目录，两处均有文件时请指定其中一处。数据目录应放在 `public` 和构建缓存之外。[离线恢复](./scripts/recover-upgrade-history.mjs)时也选择同一目录。

</details>

<a id="当前支持的-target"></a>

## 本地模型与 API

**内置两个 MLX 预设，实际可选模型由本机动态发现。** 同一个模型也可因量化、运行时和挂载的 LoRA 不同而成为多份配置。[完整支持矩阵、环境变量和接入限制](./docs/benchmark-lane-comparison.md)

| 你已有的环境 | 怎么接入 |
| --- | --- |
| Apple Silicon 与 MLX | 内置 Qwen3.5 0.8B、4B 两份 4-bit 预设，首次加载可能下载权重。网关还会扫描 Hugging Face 缓存、LM Studio 模型目录、额外目录及已挂载的适配器。一台 Mac 上还成功加载了 Gemma 4 E4B IT QAT 4-bit，答对两道短题。其他版本需单独验证。 |
| Ollama 或 LM Studio | 在换模页连接本机服务。常用地址分别为 `http://127.0.0.1:11434/v1` 和 `http://127.0.0.1:1234/v1`。可选符合条件的文本模型做并排对比和评测。两者均有本机实测。优先用原生目录过滤嵌入模型，再用短题确认输出完整。 |
| GGUF 或其他推理服务 | 用对应运行时加载。llama.cpp、LocalAI、vLLM、SGLang 等若在本机回环地址提供无需服务密钥的 `/v1/models` 和流式 `/v1/chat/completions`，可尝试兼容模式，按实际服务和模型验证。 |
| 已有云端账号 | 7 家服务商、8 个预设。OpenAI Codex 和 GPT、Claude、DeepSeek、MiniMax、Kimi、GLM、Qwen。按账号配置地址、密钥和实际模型 ID。 |

**不同入口的能力有区别。** 换模评测只接受本地配置。并排对比和常规评测可选远端。聊天可用原生 Anthropic Messages，远端常规评测和连接检查要求 Chat Completions。Claude 默认地址为占位符，Kimi 旧默认型号在聊天时会被拦截。自管服务只用于文本对比和评测，训练需选兼容的 MLX 基座。

**大模型与 MoE**　先确认内存、实际上下文和短题能否完整答完。20B–35B MoE 需要考虑驻留权重和缓存，不能只看激活参数。单台 Mac 的成绩不代表其他设备。

## 产品入口

| 要做的事 | 从哪里开始 |
| --- | --- |
| 决定要不要换 | `/benchmarks/upgrade` 沿用上次题单，查看哪些答案变了，保存错例，再补新题。 |
| 尝试新模型 | `/models` 检查安装与硬件适配，`/compare` 并排看原答，`/agent` 体验对话与支持的工具。 |
| 测质量和速度 | `/benchmarks` 查看判分，`/benchmarks/device-check` 看限时内答对几题。网页直接开测需手动启用，使用固定 Ollama 配方，其他负载设置见 [CLI](./scripts/local-device-check.mjs)。 |
| 验证微调收益 | `/fine-tune` 训练或检查 MLX LoRA。保留已完成作业的原始文件，可复测基座、挂载和卸载后的答复。 |
| 查结果来源 | `/retrieval` 核对引用，`/experiments` 回看运行记录，`/admin` 查看服务状态和配置。 |

## 截图

**多等 2.737 秒，换来一个完整答案，值得吗？**

同一份交接记录，两个模型都找到了原句，只有 4B 返回了要求的两个字段。下一题里，两边都把器材室当成了档案室。实测设备为 M1 Max 32 GiB，模型为 Qwen3.5 0.8B 和 4B。

[![同一条交接记录的原答、字段差异和等待时间](./docs/assets/local-evaluation-2026-12-26/case-3-zh.png)](./docs/local-evaluation-2026-12-26.md)

[查看 10 张实机截图、测试条件和复测步骤](./docs/local-evaluation-2026-12-26.md) · 2026-12-26

<details>
<summary>历史界面与实测 · 2026 年 7–12 月</summary>

**本机负载自测**

![本机 96 次短收据请求，按在途数与固定到达率分别统计](./docs/assets/local-check-2026-12-13/device-check.png)

[本机负载自测与可导入摘要](./docs/development-updates-2026-12-13-followup.md)



以下界面导览于 2026-10-06 从 `v1.5.1` 本地独立构建抓取，使用全新隔离数据目录，尺寸为 `1920 x 1200`。导出前仅替换了 UI 文本中的本机绝对路径。这些图展示的是**界面与空白/入门状态**，不是新训练、新评测、远端 Provider 实测或生产结果。[逐路由清单与摘要](./docs/assets/product-tour/2026-10-06/manifest.json)。

**Agent：** 本地/远端目标目录、会话工作区与运行时侧栏。

![历史隔离环境的 Agent 工作台](./docs/assets/product-tour/2026-10-06/agent.png)

**Compare：** 对齐提示词、目标 lane 与审阅控制项。

![历史隔离环境的 Compare Studio](./docs/assets/product-tour/2026-10-06/compare.png)

**Fine-tune：** 入门配方与训练控制；隔离环境没有已完成新作业。

![历史隔离环境的 Fine-tune Studio](./docs/assets/product-tour/2026-10-06/fine-tune.png)

**Benchmark：** 协议目录与运行控制。

![历史隔离环境的 Benchmark Studio](./docs/assets/product-tour/2026-10-06/benchmarks.png)

**其他当前界面：** [模型生命周期](./docs/assets/product-tour/2026-10-06/models.png) · [知识工作区](./docs/assets/product-tour/2026-10-06/retrieval.png) · [实验证据](./docs/assets/product-tour/2026-10-06/experiments.png) · [后台监控](./docs/assets/product-tour/2026-10-06/admin.png)。

### 历史本地运行证据

以下图片属于归档运行/抓图记录，**不是** 2026-10-06 新跑出的指标。[2026-08-30 抓图报告](./docs/release-evidence/v3.1.4-high-resolution-live-machine-capture-2026-08-30.md)记录尺寸、验证和限制。

**2026-07-01 Qwen3 4B LoRA：** save/eval 标记与最佳 checkpoint。[完整归档](./docs/release-evidence/finetune-qwen4b-lora-2026-07-01/README.md)。

![历史 Qwen3 4B LoRA 曲线](./docs/assets/screenshots/fine-tune-qwen4b-lora-chart.png)

**2026-08 MATH-500 本地运行：** 学科/难度分层、判分器重放和延迟/token 视图。[评测记录](./docs/release-evidence/v1.6.4-official-evaluators-2026-08-10.md)。

![历史 MATH-500 可复现性与性能](./docs/assets/screenshots/math500-reproducibility-performance.png)

**2026-08-30 Runtime Fabric / Local Server：** [运行时性能](./docs/assets/screenshots/runtime-fabric-live-performance.png) · [Ollama 验收](./docs/assets/screenshots/local-server-live-acceptance.png)。[Workflow Graph](./docs/assets/screenshots/workflow-graph-studio.png)和[MCP 验收](./docs/assets/screenshots/extension-ecosystem-acceptance.png)也保留为历史界面截图。另有早于本宣传片的 [Agent 动态演示](./docs/assets/demo/agent-workbench.mp4)。

## 历史本地运行证据（2026-08-30）

2026-08-30 的归档保留了当时运行应用生成的高清本地材料：

- Runtime Fabric：真实 MLX、Ollama、llama.cpp 3/3 后端通过，adapter contract 6/6，标准化操作 42/42。
- Local Server：真实 Ollama 0.31.1 + Qwen3 0.6B 通过 15/15 项，完成 6 个请求、95 tokens，平均延迟 169 ms。
- Benchmark smoke：Local Qwen3 0.6B 完成 3/3 次运行，首 token 192.67 ms，总延迟 504.67 ms，吞吐 234.02 tokens/s。
- MATH-500：完整 500 题输出全部判分，官方等价判分器决定 500/500 重放一致，本地准确率 32%。
- Fine-tune：真实 Qwen3 4B LoRA 归档保留 816 steps、save/eval 事件和 step 800 最佳 checkpoint。

完整指标、摘要、截图尺寸与证据边界见：[`v3.1.4-high-resolution-live-machine-capture-2026-08-30.md`](./docs/release-evidence/v3.1.4-high-resolution-live-machine-capture-2026-08-30.md)。已通过的项目仅代表本地源码/实机验收；缺少独立外部证据的生产晋级继续保持 `HOLD` 或 `BLOCKED`。

</details>

## 配置与隐私

本地推理可以留在本机。下载模型或题库会访问来源站点。远端请求可能带上提示词、检索片段和工具结果，连接检查也可能计费。使用私题前请确认本机服务是否向外转发。

按需从 [`.env.example`](./.env.example) 复制所需配置到 `.env.local`，重启后生效。请勿提交密钥或含私题的导出文件。[安全政策](./SECURITY.md)

## 参与项目

[贡献者快速上手](./docs/chinese-contributor-quickstart.md) · [设备实测与换模反馈](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/19) · [ModelScope](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio)

<details>
<summary>技术核对与发行范围</summary>

竞品和上游变化的历史快照　[2026-12-21](./docs/competitive-review-2026-12-21.md) · [2026-12-14](./docs/competitive-review-2026-12-14.md) · [2026-12-02](./docs/competitive-review-2026-12-02.md)

[W07–W14 开发与实测](./docs/continuation-w07-w14-2026-12-26.md) · [开发路线](./docs/development-roadmap.md) · [设备复测](./docs/device-feedback.md)

[Provider response plan](./docs/v6.6.0-v6.6.4-provider-response-lifecycle-plan-2026-10-08.md) · [Response checks](./docs/release-evidence/v6.6.0-v6.6.4-provider-response-lifecycle-2026-10-08.md) · [API, cancellation and URL checks](./docs/release-evidence/v6.6.5-v6.6.9-compat-safety-2026-11-02.md)

分发状态 `HOLD`，生产状态 `BLOCKED`。当前源码可供本地验证。Windows、Linux 和其他 Mac 的完整工作流仍待独立复现。

</details>
