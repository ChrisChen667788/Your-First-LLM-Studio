# Community tests / 社区复测计划

[Run four tasks / 试用四道题](../examples/model-switch/README.md) · [Share a setup result / 反馈设备情况](./device-feedback.md) · [Second comparison / 第二次换模](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/19)

We want to know whether a saved failure is useful when you actually try another model. A second question is whether another operator can reproduce the comparison on a different device. Pick one activity. You can contribute even if installation failed. There is no need to buy hardware, call a paid service or post private tasks.

## 下一轮公开复测

下表是可重复使用的四周计划。每周只回答一个问题。如果缺少可复查的结果，就记录仍需验证的条件。没有新版本也可以参加。

| 阶段 | 要回答的问题 | 可直接使用的材料 | 新增结果去哪里 |
|---|---|---|---|
| Week 1 · 首用 | 用户能否独立完成一次对照？ | [四题示例](../examples/model-switch/README.md)和[离线示例](http://127.0.0.1:3011/benchmarks/upgrade?example=1) | 安装障碍进[问答区](https://github.com/ChrisChen667788/Your-First-LLM-Studio/discussions/categories/q-a)，可复现缺陷进[故障表](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/new?template=bug_report.yml) |
| Week 2 · 新配置 | 换量化、上下文或机型后，哪道题发生变化？ | [设备配方与反馈](./device-feedback.md)，每次只变一个条件 | [设备表单](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/new?template=device-feedback.yml)，注明没跑通的步骤 |
| Week 3 · 复访 | 当你自己要换模型时，有没有主动回来？ | 历史题单、旧错和一份新的独立材料 | [#19](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/19) 记录复用或放弃的原因。没有换模机会可以跳过 |
| Week 4 · 复现 | 另一位操作者使用相同配方，能否重现观察？ | [实测方法](./model-switch-walkthrough.md)和公开修订号 | 在原讨论下补充差异。经核实后更新文档，影响用户选择的修复再进[更新说明](../CHANGELOG.md) |

## What to share / 最小反馈

- First run, independent repeat or a genuine later model switch? 首次体验、独立复现，还是后来真要换模？
- Which task changed, and what did you decide? 哪种任务改变了结果？你最后怎么选？
- Did you reuse anything without a prompt? Was the comparison blocked? 主动复用了什么？如果没有，卡在哪里？

Use a public model ID, approximate memory size and OS family when needed. Omit private data, usernames, unique device identifiers, full paths, prompts, outputs and raw logs. Reporting is voluntary. Please post on one platform and link any duplicates.

## 如何解释反馈

- 首次独立完成，指用户自己选好两个目标、跑完一轮并读到结论。离线演示、内部操作和录屏观看另记。
- 只有用户确认后来确有换模机会，且说明是否主动返回，才计入复访分母。同一次换模跨平台去重。未回复、没有换模、被要求参加演练均不计。分子只计未受提示、主动重新打开并沿用历史题单或错题的机会。
- 少于五次已确认的真实机会只列观察，暂不计算复用率。达到五次后同时给出分子、分母和样本限制。不能把自愿反馈外推为所有用户的留存率。
- 设备结果按协议检查、开发机、本机用户和独立操作者分层。保留失败、冲突与未复现案例。单人换端口或重装仍属同一设备。

Accepted improvements and verified reproductions can be [credited](../CONTRIBUTORS.md) under a public name you choose. 采纳的建议和经核实的复测可按本人意愿署名。无需先提交代码。

## 复访核实与设备复测 / Follow-up and reproduction

请先区分「尚未遇到换模机会」和「遇到了，但没再用 Studio」。一次内部演练、同一人重试多次或同一份回执改名，均不能增加独立机会数。收集方在本机逐份核实，保留未复用的反馈。合计至少五位参与者后，再确认整批并查看比例。只在公开帖提供经过检查的文字摘要。

Please distinguish “no later switch opportunity” from “I considered a model but did not come back”. Count each participant once. Keep negative feedback. Share a short summary only. Keep prompts, answers, receipts and logs private.

[本机复核与限制 / Local checks and limitations](./maturity-524.md) · [设备反馈 / Device feedback](./device-feedback.md)
