# First LLM Studio

**新模型还会犯上次那个错吗？** 用自己的任务，在自己的设备上比较模型、量化或 LoRA。看清哪道题改变了选择，把错题留给下一次换模。

[English](./README.md) · [快速开始](#快速开始) · [四道示例题](./examples/model-switch/README.md) · [模型与 API](./docs/benchmark-lane-comparison.md) · [版本与下载](./CHANGELOG.md#downloads) · [文档导航](./docs/README.md)

<p align="center">
  <a href="https://raw.githubusercontent.com/ChrisChen667788/Your-First-LLM-Studio/main/docs/assets/product-tour/everyday/first-llm-studio.mp4">
    <img src="./docs/assets/product-tour/everyday/first-llm-studio.gif" width="800" alt="两款模型分别修复 Python 报错、读取会议改期通知，点击播放 36 秒短片">
  </a>
</p>

[播放 36 秒中文短片](https://raw.githubusercontent.com/ChrisChen667788/Your-First-LLM-Studio/main/docs/assets/product-tour/everyday/first-llm-studio.mp4) · [字幕和原答](./docs/product-film-everyday.md) · [查看本机实测](./docs/model-switch-walkthrough.md)

## 一道总答错的改期通知

> 原定周二的周会改到周四，地点不变。

在一台 M1 Max 上，Qwen3.5 0.8B 和 4B 读取四条中文通知，每条跑三轮。两个模型都答对了 **6/12**，也都连续三次错在相同的两条通知上。用另一次单轮记录复测这道改期题，候选模型上次和这次均为 **0/1**。

![旧错复测，周会改期题两次都没有通过](./docs/assets/model-switch/history-replay-zh-CN-light.png)

这批题没有独立留出材料，报告给出**证据不足**。下一步先补没用来调试过的新通知，再决定是否替换当前模型。[获取原题、设置和判分说明](./docs/model-switch-walkthrough.md)

## 快速开始

使用 Git 和 Node.js 22.x，最低 22.13。下列功能随当前源码提供。[正式发布和 Mac 预览包](./CHANGELOG.md#downloads)较早。看离线示例无需模型权重、Python 或云端密钥。

```sh
git clone --depth 1 https://github.com/ChrisChen667788/Your-First-LLM-Studio.git
cd Your-First-LLM-Studio
npm ci
npm run doctor:local
npm run dev:local
```

1. 服务启动后打开[离线示例](http://127.0.0.1:3011/benchmarks/upgrade?example=1)，先看两份原答和判分理由。
2. 打开[换模评测](http://127.0.0.1:3011/benchmarks/upgrade)，连接本机推理服务，选择当前配置和候选配置。用「从本机导入 JSON 题包」打开[示例题包](./examples/model-switch/README.md)或粘贴自己的任务，核对调用次数后点「保存评测方案」「开始正式评测」。
3. 收录一条不能再犯的错。下次打开同一系列，先检查它有没有修好，再用新材料核对。报告会按场景解释建议替换、保留当前配置或证据不足的原因。

## 本地模型与 API

| 已有环境 | 使用方式 |
|---|---|
| Ollama 或 LM Studio | 先启动服务，再从换模评测连接。先确认模型能返回可见文字，再运行整份题单。 |
| Apple Silicon 与 MLX | [启动网关](./CONTRIBUTING.md#optional-mlx-gateway-on-apple-silicon)。内置两款 Qwen3.5 4-bit 预设，还可发现已安装的兼容权重及挂载的适配器。 |
| GGUF 或其他本机服务 | 先用对应引擎加载模型。llama.cpp、LocalAI、vLLM、SGLang 等需实际核对本机模型目录与流式回答。 |
| 已有云端账号 | 7 家服务商、8 个预设。OpenAI Codex 和 GPT、Claude、DeepSeek、MiniMax、Kimi、GLM、Qwen。可用性取决于账号和功能入口。 |

**换模评测仅接受本地目标。** 本机服务也可能转发请求，导入私题前请检查服务设置。远端对话和常规评测可能发送内容并产生费用。[完整接入指南与实测范围](./docs/benchmark-lane-comparison.md)

## 还可以验证什么

- **能否按时答对**。回放已保存的四次 Ollama 请求。四条都答对，限时 300 毫秒却全部迟到。[如何试算时限](./docs/model-switch-walkthrough.md#deadline)
- **不同语言下是否稳定**。在 Belebele 或 MMMLU 中查找题目，下载所需文件，先查看语言、学科和独立来源，再选用。[查看抽样](./docs/model-switch-walkthrough.md#sampling)
- **主观题和微调有没有改善**。写作、翻译可先核事实再盲评。验证 LoRA 时分别对照基座、加载和卸载后的结果，区分格式与内容。[查看案例](./docs/decision-report-2026-12-13.md)

## 参与复测

[提交设备反馈](./docs/device-feedback.md) · [提问](https://github.com/ChrisChen667788/Your-First-LLM-Studio/discussions/categories/q-a) · [报告故障](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/new?template=bug_report.yml) · [中文贡献指南](./docs/chinese-contributor-quickstart.md) · [ModelScope](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio) · [MIT](./LICENSE)

第二次换模型时，你沿用了哪些题，又有哪些步骤需要重做？欢迎在 [#19](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/19) 留下脱敏反馈。请去掉原题、原答、路径和密钥。[安全问题请私下报告](./SECURITY.md)。
