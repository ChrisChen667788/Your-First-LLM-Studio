# First LLM Studio

**下一次换模型、换量化或换 LoRA，先让它做你每天真正要做的事。**

[English](https://github.com/ChrisChen667788/Your-First-LLM-Studio#readme) · [观看中文讲解](https://cdn.jsdelivr.net/gh/ChrisChen667788/Your-First-LLM-Studio@d93f2cf8908c170fe099b66729295447cdc425a5/docs/media/personal-evaluation/film.mp4) · [查看实测原答](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio/file/view/master/docs/personal-evaluation-evidence.md) · [下载六题中文样例](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio/resolve/master/docs/media/personal-evaluation/data/chinese-device-comparison.json)

First LLM Studio 是面向 Apple Silicon 的本地大模型工作台，集成模型管理、并排对比、微调和评测。它的 **Local LLM Lab 个人换模评测预览**围绕一个具体决定：在你的设备、任务和等待预算下，新配置值不值得换？你可以打开影响判断的样本，看两侧到底答了什么，再把这次踩过的坑留给下一位候选自动复测。

想先验证效果，只需下载原答和 Python 脚本。下方安装命令启动的是已公开的工作台。

[![中文讲解封面，长文引用、采购错例和 LoRA 的三次实机比较](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio/resolve/master/docs/media/personal-evaluation/poster.jpg)](https://cdn.jsdelivr.net/gh/ChrisChen667788/Your-First-LLM-Studio@d93f2cf8908c170fe099b66729295447cdc425a5/docs/media/personal-evaluation/film.mp4)

[在线播放 76 秒中文讲解](https://cdn.jsdelivr.net/gh/ChrisChen667788/Your-First-LLM-Studio@d93f2cf8908c170fe099b66729295447cdc425a5/docs/media/personal-evaluation/film.mp4) · [下载 MP4 原片](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio/resolve/master/docs/media/personal-evaluation/film.mp4) · [中文字幕](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio/resolve/master/docs/media/personal-evaluation/film.zh-CN.srt) · [阅读讲解文字稿](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio/file/view/master/docs/media/personal-evaluation/transcript.md)

## 一台 Mac 上的三个换模决定

| 想解决的问题 | 实机看到了什么 | 这批材料给出的判断 |
| --- | --- | --- |
| 中文长文引用，从 Qwen3 0.6B 换到 4B Instruct 4-bit 值吗？ | 四份材料各把依据放在开头、中段、末尾，或完全不提供答案。每篇 12 段和 160 段两档均为 **0.6B 通过 0/4，4B 通过 4/4**。两档共用四组独立来源。 | **这项任务采用 4B。** 有依据时能逐字引用；无依据时，编号和引文都返回空值。 |
| 上次答错的 79 元采购题，新候选修好了吗？ | 这次只导入一张 36 元的新收据，系统自动带回 79 元旧题。4B 两题都返回合规的 JSON 对象，0.6B 两题都多了 Markdown 围栏。 | **旧错例已通过，整体仍证据不足。** 只有一份独立新材料，当次实际思考模式的回执也不完整。 |
| 给同一 0.6B 基座加 LoRA，能改善金额抽取吗？ | 适配器让三份回答都成为可解析的 JSON，却把三个金额都写成字符串。其中一张实付 110 元的单据被写成 `"10"`。两侧严格通过数均为 **0/3**。 | **双方均未满足要求。** 下游入账需要类型和值都正确的数字。 |

讲解片展示三份归档、18 份原答；公开逐题数据还收录了另一档长文。实测日期为 **2026 年 12 月 3 日**。题目由作者自拟，回答由本机模型生成。两档长文、采购复测和 LoRA 共四次对照，公开了 26 份原答。可用 Python 在本机重算每条 JSON 规则，无需模型。[实测方法与结果](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio/file/view/master/docs/personal-evaluation-evidence.md) · [机器可读原答](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio/resolve/master/docs/media/personal-evaluation/data/answers.json)

## 从自己的任务开始

1. **先写清楚怎样才值得换。** 选定日用基线和一个候选，导入材料，把同一来源的改写放在一组，留出新材料。事先定好必过题、场景权重和本轮愿意投入的时间或调用次数。
2. **按任务选判法。** 做采购抽取，看整段 JSON、字段类型和金额；读长文，看引文是否逐字、能否在无依据时留空；给熟人写回复，则匿名盲选更合口味的一侧。报告保留原答、耗时和当次能核实的运行配置。
3. **让上次的错误跟着下一次换模走。** 从历史或 Compare 收录错例。下次比较同场景的候选会自动复测，旧题命中和新材料通过数分别显示。要协作可以导出汇总摘要，自己复判则选包含原文的私有包。

![实机操作动图，打开一次换模比较并查看影响结论的样本](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio/resolve/master/docs/media/personal-evaluation/walkthrough.gif)

## 谁能从中获得价值

| 使用者 | 可以解决的实际问题 |
| --- | --- |
| 定期尝鲜模型的个人用户 | 在自己的 Mac 上，同时考虑中文任务质量、可等的时间和能给权重留出的空间，决定哪个模型值得留下。 |
| 独立开发者 | 把曾让解析器出错的单据保存下来。下次换后端或适配器时，先看类型和值能否同时过关，再决定是否接入应用。 |
| 售前与交付团队 | 售前可向客户展示“为什么这套配置适合这一类材料”，交付可沿用双方约定的规则，在模型升级后复测同一批问题。 |

一次已配置好的回放中，Lab 和 Promptfoo 用同样的四份原答得到相同判分，两端都无需手工重贴原答。Lab 在加入新材料时自动带入旧错例，具体省下了一次选题清单编辑。团队采用率、节省工时和收入贡献仍有待实际使用验证。

## 界面与实测数据

**准备评测。** 先确定基线、候选和这次要测的材料，再投入推理时间。

![换模设置实机截图，显示所选配置、材料或评测计划](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio/resolve/master/docs/media/personal-evaluation/setup.png)

**查看换模依据。** 展开一条代表样本，可在同一处核对两侧原答和评分规则。

![中文长文引用的实测报告，基线与候选原答并排显示](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio/resolve/master/docs/media/personal-evaluation/decision.png)

**复测旧错例。** 79 元旧题和 36 元新留出各有自己的分母，报告保留仍然缺失的证据。

![采购复测，界面呈现旧错例、新留出与证据不足的原因](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio/resolve/master/docs/media/personal-evaluation/regression.png)

**检查 LoRA。** 一份回答已经能解析，金额仍可能是错误类型。展开样本即可定位。

![本机基座与 LoRA 对照，展示金额类型的具体失败原因](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio/resolve/master/docs/media/personal-evaluation/lora.png)

**权衡等待成本。** 在上述两道采购题上，0.6B 与 4B 的总延迟中位数分别为 276.5 毫秒和 439.5 毫秒。每侧各两次，只代表这台 Mac 上这一轮运行。

![本机采购比较的正式评测结果与运行开销](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio/resolve/master/docs/media/personal-evaluation/performance.png)

工作台还提供 Agent、检索、实验管理与运行监控。[模型管理界面](../docs/assets/product-tour/2026-10-06/models.png) · [Compare 界面](../docs/assets/product-tour/2026-10-06/compare.png) · [微调界面](../docs/assets/product-tour/2026-10-06/fine-tune.png) · [工作台全貌](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio/file/view/master/docs/product-tour-and-positioning-2026-10-06.md)

## 现在可以怎么试

**先复核原答。** 将 `answers.json` 和 `verify.py` 下载到同一目录，运行 `python3 verify.py`；已克隆仓库可从根目录运行下面的命令。另附的六题入门包专测报价更正、日常票据和金额缺失，可把题面和规则换成自己的业务材料。[复核脚本](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio/resolve/master/docs/media/personal-evaluation/data/verify.py) · [六题中文任务包](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio/resolve/master/docs/media/personal-evaluation/data/chinese-device-comparison.json)

```sh
python3 docs/media/personal-evaluation/data/verify.py
```

**运行公开源码中的工作台。** 在 Apple Silicon Mac 安装 Node.js 22，启动后访问终端显示的地址，默认端口 3011。从「模型」选择目标，可进入「对比」和「评测」。本地 MLX 推理还需要 Python、MLX 和已安装的模型权重；远程供应商按需配置。[本地网关安装与配置](https://github.com/ChrisChen667788/Your-First-LLM-Studio/blob/1ec43611d305c21d2c4c1a5af756554895cd88dc/README.zh-CN.md#启动本地模型网关)

```sh
git clone https://www.modelscope.cn/haozi667788/First-LLM-Studio.git
cd First-LLM-Studio
npm ci
npm run dev
```

本页换模截图来自**本机开发预览**。本次公开提供实测原答、样例题包和演示媒体。公开仓库源码版本为 **1.5.1**，GitHub 最新下载版为 **v0.4.0**。20–39B 的 dense/MoE 及同基座 Q4/Q5 对照已验证协议路径，实际速度、内存和质量仍待相应设备运行。[发布状态](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio/file/view/master/release-state.json) · [GitHub Releases](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases) · [历史版本与此前实测](https://github.com/ChrisChen667788/Your-First-LLM-Studio/blob/1ec43611d305c21d2c4c1a5af756554895cd88dc/README.zh-CN.md#大版本核心功能) · [MIT 许可证](https://www.modelscope.cn/models/haozi667788/First-LLM-Studio/file/view/master/LICENSE)
