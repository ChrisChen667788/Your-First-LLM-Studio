# First LLM Studio

[English + 简体中文 README](./README.md)

**新出的模型，值得换掉你 Mac 上现在用的那个吗？拿你常做的事比一轮。**

![Release](https://img.shields.io/github/v/release/ChrisChen667788/Your-First-LLM-Studio?label=release)
![License](https://img.shields.io/github/license/ChrisChen667788/Your-First-LLM-Studio)
![Apple Silicon](https://img.shields.io/badge/platform-Apple%20Silicon-0f172a)
![MLX](https://img.shields.io/badge/local%20runtime-MLX-06b6d4)

<p align="center">
  <a href="https://raw.githubusercontent.com/ChrisChen667788/Your-First-LLM-Studio/main/docs/assets/product-tour/everyday/first-llm-studio.mp4">
    <img src="./docs/assets/product-tour/everyday/first-llm-studio.gif" alt="First LLM Studio · 用日常任务对比两套本地模型，检查代码和群聊原答" width="800">
  </a>
</p>

**[默认用哪一个？ · 观看 36 秒短片 · 中文配音](https://raw.githubusercontent.com/ChrisChen667788/Your-First-LLM-Studio/main/docs/assets/product-tour/everyday/first-llm-studio.mp4)** · [实机原答回放](./docs/assets/product-tour/everyday/review.gif) · [六题结果与字幕](./docs/product-film-everyday.md)

新模型修好了代码里的报错，却和旧模型一样，把改到周四的周会记成了周三。你会把它设成默认吗？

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

- **换模型时沿用上次题单。** 旧错例、新私题和公开题分开看。缺少新材料时，先算出补测需要多少次调用。
- **查清哪道题改变了结果。** 并排看原答、首字和整题等待。只调上下文窗口时，逐题核对模型实际读到了什么。
- **验证 LoRA 的收益。** 对照基座、挂载和卸载后的回答，区分格式错误和业务值错误。

[重要更新与版本选择](./CHANGELOG.md) · [10 张实机截图](./docs/local-evaluation-2026-12-26.md) · [在自己的设备上复测](./docs/device-feedback.md) · [反馈与贡献者署名](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/19)

源码基线 `1.5.1` · [正式发布 v0.4.0](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v0.4.0) · [Mac 预览版 v1.1.0-rc.2](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v1.1.0-rc.2)

---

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
| `/retrieval` | 本地知识导入、chunk 检查、权限过滤、引用与 grounded query 验证。 |
| `/experiments` | 统一查看 session/run 时间线、产物来路、跨模块跳转与证据门禁。 |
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

**2026-12-21 · [18 项中英对照复查](./docs/competitive-review-2026-12-21.md)**（[12 月 14 日](./docs/competitive-review-2026-12-14.md) · [12 月 2 日](./docs/competitive-review-2026-12-02.md)）。模型名相同，实际版本也可能不同。12 月 15 日起，既有项目请求 [Gemini Argon](https://aistudio.google.com/docs/models/gemini-4-argon) 会转到 Carbon，新项目不能调用 Argon。[DeepSeek](https://api-docs.deepseek.com/updates/) 也更新了 `deepseek-flash` 背后的版本。复用旧成绩前请核对实际版本；这些是厂商公告，不代表本机已通过兼容性验证。

[响应生命周期方案](./docs/v6.6.0-v6.6.4-provider-response-lifecycle-plan-2026-10-08.md) · [响应验证](./docs/release-evidence/v6.6.0-v6.6.4-provider-response-lifecycle-2026-10-08.md) · [API、取消与 URL 安全验证](./docs/release-evidence/v6.6.5-v6.6.9-compat-safety-2026-11-02.md)。分发 `HOLD`，生产 `BLOCKED`。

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

- `Local Qwen3.5 0.8B 4-bit`
- `Local Qwen3.5 4B 4-bit`
- 本机安装 Gemma 4 E4B IT QAT 4-bit 后，网关会自动发现该模型。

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

**多等 2.737 秒，换来一个完整答案，值得吗？**

同一份交接记录，两个模型都找到了原句，只有 4B 返回了要求的两个字段。下一题里，两边都把器材室当成了档案室。实测设备为 M1 Max 32 GiB，模型为 Qwen3.5 0.8B 和 4B。

[![同一条交接记录的原答、字段差异和等待时间](./docs/assets/local-evaluation-2026-12-26/case-3-zh.png)](./docs/local-evaluation-2026-12-26.md)

[查看 10 张实机截图、测试条件和复测步骤](./docs/local-evaluation-2026-12-26.md) · 2026-12-26

<details>
<summary>本机负载自测</summary>

![本机 96 次短收据请求，按在途数与固定到达率分别统计](./docs/assets/local-check-2026-12-13/device-check.png)

[本机负载自测与可导入摘要](./docs/development-updates-2026-12-13-followup.md)

</details>

以下界面导览于 2026-10-06 从 `v1.5.1` 本地独立构建抓取，使用全新隔离数据目录，尺寸为 `1920 x 1200`。导出前仅替换了 UI 文本中的本机绝对路径。这些图展示的是**界面与空白/入门状态**，不是新训练、新评测、远端 Provider 实测或生产结果。[逐路由清单与摘要](./docs/assets/product-tour/2026-10-06/manifest.json)。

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

### 打开换模评测

从源码运行请使用 Node 22.13 及以上的 22.x 版本。还没有模型也可以先看离线示例。

```bash
npm ci
npm run doctor:local
npm run dev:local
```

打开[换模评测](http://127.0.0.1:3011/benchmarks/upgrade)。

- **还没有模型**　先看离线示例。已有一个模型时，在服务中添加第二个模型后刷新。
- **已有本机服务**　在页面连接服务并选择两款模型。启动网页前可运行 `npm run doctor:local -- --endpoint http://127.0.0.1:11434/v1`，端口按本机配置修改。这一步只检查目录。Ollama 已在 Apple Silicon 上实测，LM Studio 连接器已做协议测试。
- **使用 Apple Silicon 和 MLX**　按下方说明[启动本地模型网关](#启动本地模型网关)，启动网页前可用 `npm run doctor:local -- --mlx` 检查网关。

<details>
<summary>沿用已有数据或指定数据目录</summary>

在终端设置 `LOCAL_AGENT_DATA_DIR`，或在自检和启动命令后都加上 `-- --data-dir "原数据目录"`。参数优先，以上两步选择目录时不读取 `.env`。首次使用时，`local-agent-lab/observability` 位于 macOS 的 `~/Library/Application Support`、Windows 的 `%LOCALAPPDATA%` 或 Linux 的 `$XDG_DATA_HOME`（默认 `~/.local/share`）下。检测到旧记录时沿用原目录，两处均有文件时请指定其中一处。数据目录应放在 `public` 和构建缓存之外。[离线恢复](./scripts/recover-upgrade-history.mjs)时也选择同一目录。

</details>

可直接粘贴自己的任务，或展开**查找公开题库**，搜索“日语”或 `日本語`，按需选一个同题对照语言，点击**下载并选用**。先预览原题，再决定是否运行。目录离线可查，下载或核对来源时会访问 Hugging Face。两套题库共 30 份固定版本文件。公开题用于初筛，个人换模建议需要另测未见过的私题。

[使用说明与开发验证](./docs/implementation-50-2026-12-18.md) · [设备自测](./docs/device-feedback.md)

### 使用 MLX 的环境要求

- Apple Silicon macOS
- Node `>=22.13 <23`
- Python `3.12`
- 可运行 MLX 的本地环境

### 安装

```bash
nvm install 22
nvm use 22
npm ci
cp -n .env.example .env.local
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
- [http://localhost:3011/admin](http://localhost:3011/admin)

### 启动本地模型网关

```bash
python3.12 -m venv .venv
source .venv/bin/activate
pip install -U pip
pip install mlx mlx-lm
python scripts/local_model_gateway_supervisor.py
```

网关健康检查：

- [http://127.0.0.1:4000/health](http://127.0.0.1:4000/health)

## 验证

```bash
npm run typecheck:changed
npm run smoke:routes
npm run smoke:screenshots
```

## 发布与同步

- GitHub: [https://github.com/ChrisChen667788/Your-First-LLM-Studio](https://github.com/ChrisChen667788/Your-First-LLM-Studio)
- [ModelScope](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio)

ModelScope 打包脚本会导出已提交的 Git tree，因此每次同步都可以让 GitHub 和 ModelScope 保持同一份文件快照。

## 安全和隐私

- 敏感本地操作默认需要确认。
- Secret 应保存在 `.env.local`。
- 公开仓库默认配置已经做过脱敏。
- 见 [SECURITY.md](./SECURITY.md)。
