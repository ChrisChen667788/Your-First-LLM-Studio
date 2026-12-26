---
license: MIT
language:
  - zh
  - en
  - ja
  - ko
tasks:
  - llm-evaluation
tags:
  - local-llm
  - model-comparison
  - multilingual-evaluation
  - regression-testing
  - ollama
  - mlx
---

# First LLM Studio

用自己的任务比较本地模型、量化和 LoRA，逐题查看正确性、等待时间和旧错复测结果。这里提供评测工作台源码，仓库不含模型权重。模型在你选择的推理服务上运行。

[四道示例题](../examples/model-switch/README.md) · [实测与截图](../docs/model-switch-walkthrough.md) · [版本与下载](../CHANGELOG.md) · [文档导航](../docs/README.md) · [English](#english)

## 哪些题改变了选择

同一台 M1 Max，Qwen3.5 0.8B 和 4B 各答四条中文会议通知，每条三轮。两个模型都答对了 6/12，也都在相同的两题上连续出错。没有独立留出材料，报告给出**证据不足**。再跑一遍同样的题可以检查稳定性，判断是否换模还需要新材料。

![另一轮单题复测，周会改期题没有修好](../docs/assets/model-switch/history-replay-zh-CN-light.png)

<a id="quick-start"></a>
## 快速开始

准备 Git 和 Node.js 22.x（最低 22.13）。请从 ModelScope 克隆整个仓库，保留源码目录结构。首次安装依赖需要网络或本地缓存。

```sh
git clone --depth 1 --branch master https://www.modelscope.cn/haozi667788/First-LLM-Studio.git
cd First-LLM-Studio
npm ci
npm run doctor:local
npm run dev:local
```

1. 启动后先看[离线示例](http://127.0.0.1:3011/benchmarks/upgrade?example=1)，无需下载模型或填写密钥。
2. 在[换模评测](http://127.0.0.1:3011/benchmarks/upgrade)连接本机服务，选择两个配置。从本机导入[中文 JSON 题包](../examples/model-switch/meeting-notices.zh-CN.json)，检查调用次数，再保存方案并开始评测。
3. 想试其他语言，在公开题库查找 Belebele 或 MMMLU，逐份下载所需文件，核对样本和学科分布后选用。下载会访问题库源站，私题可以单独保存在本机。

![桌面预览从已安装的日语 MMMLU 抽取十题，覆盖十门学科](../docs/assets/model-switch/real-zh-CN.png)

## 本地模型与 API

| 已有环境 | 可用路径 |
|---|---|
| Ollama、LM Studio | 从换模评测连接本机服务。先检查目录，再用一题验证可见回答。 |
| Apple Silicon | 可启用 MLX 网关，加载兼容权重或适配器。首次使用预设可能下载模型。 |
| 已有云端账号 | 7 家服务商、8 个预设。OpenAI Codex 和 GPT、Claude、DeepSeek、MiniMax、Kimi、GLM、Qwen。 |

换模只选本地目标。私题使用前请核对服务是否向外转发。云端对话与常规评测可能发送内容并计费。[接入指南与实测限制](../docs/benchmark-lane-comparison.md)

<details>
<summary>36 秒中文演示与字幕</summary>

<a href="https://raw.githubusercontent.com/ChrisChen667788/Your-First-LLM-Studio/main/docs/assets/product-tour/everyday/first-llm-studio.mp4"><img width="800" src="../docs/assets/product-tour/everyday/first-llm-studio.gif" alt="Python 修复和会议改期的两次比较"></a>

[查看字幕和结果](../docs/product-film-everyday.md)

</details>

## English

First LLM Studio helps you decide whether to switch local models. Clone the source above and run the three npm commands with Node 22.13+ in the 22.x series. Explore the [offline example](http://127.0.0.1:3011/benchmarks/upgrade?example=1) or import the [English worksheet](../examples/model-switch/meeting-notices.en.json). Check failed tasks again when the next model arrives. This repository ships software without model weights.

## Local models and APIs

| What you have | Where to start |
|---|---|
| Ollama, LM Studio or MLX | Connect a local service or start the Apple Silicon gateway. Upgrade comparisons use local targets. Check the server's forwarding policy. |
| A provider account | 8 presets across 7 providers. OpenAI Codex and GPT, Claude, DeepSeek, MiniMax, Kimi, GLM and Qwen. Remote features may send data and incur charges. |

[Runtime matrix](../docs/benchmark-lane-comparison.md) · [Device feedback / 设备复测](../docs/device-feedback.md) · [Privacy / 隐私](../SECURITY.md) · [GitHub Releases](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases)

这里的 `master` 保留 ModelScope 站内文档与下载地址，`main` 对应上游源码。旧版 Mac 预览包不含最新的换模功能。设备复测与第二次换模体验欢迎在本平台反馈区或 [GitHub #19](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/19) 分享，请去掉原题、原答、密钥和个人路径。
