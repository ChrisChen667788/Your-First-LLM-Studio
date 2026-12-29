# First LLM Studio · Documentation / 文档导航

[无需模型复查一组真实原答与补测结果 / Replay a saved comparison without a model](../examples/stock-replay/README.md) · [界面与演示素材 / Screenshots and demos](./media-kit.md)

[9.20–9.29 · 中断诊断、成对补测与旧错复查 / Recover interrupted inventory runs](./stock-recovery.md)

[8.20–9.19 · 双答卷、关键题和反向复测 / Paired answers, critical cases and repeated runs](./continuation-1350.md)

[7.30–8.19 · 换模复核、离线批查与等待预算 / Rechecking a switch and reviewing batches](./continuation-1200.md)

[7.20–7.29 · 两次复测与多字段校验 / Repeated runs and field checks](./continuation-1050.md)

[6.35–7.19 · 复查决定、并发选档与 JSON 同题试验 / Review, capacity and schema tests](./continuation-1000.md)

[6.26–6.34 · 短测重跑、逐题对照与复访 / Retry and compare](./continuation-900.md)

[6.25 · 停测恢复与原始计划 / Recovery plan](./next-load-recovery.md)

[6.15–6.24 · 重复请求、服务失败与 LoRA 复核 / Repeatability](./continuation-850.md)

[5.25–6.14 · 首次与再次换模、并发、复测与盲评 / Repeat comparisons](./continuation-800.md)

[5.24.0-dev.6 · 首次启动与可信复测 / Startup and repeat comparisons](./maturity-524.md)

[Private task checks / 私题比较与试评](./continuation-700.md)

[Personal questions, repeatability and local trials / 提问选题、结果波动与本机试跑](./continuation-650.md) · [Trial protocol 2 / 试跑协议迁移](./trial-profile.md)

[Recovery, replies and identity / 中止恢复、答复与模型核对](./continuation-150.md) · [Receipt migration / 收据迁移](./receipt-migration.md)

[Retest history and offline checks / 连续复测与离线检查](./continuation-300.md) · [Tool replay / 工具请求回放](./continuation-tool-replay.md)

[First trial and retest / 从首次试用到再次换模](./next-200.md) · [Reuse measurement / 复访核对](./next-decision.md)

[Start locally / 本地启动](../README.md#quick-start) · [中文首页](../README.zh-CN.md) · [Choose a version / 版本选择](../CHANGELOG.md#downloads)

## Start with a decision / 从手头的问题开始

| Question | Open first | Then try |
|---|---|---|
| Will the new model fix my old mistake? 新模型能修好旧错吗？ | [Four tasks and an answer key / 四题样例](../examples/model-switch/README.md) | [Retest and repeat runs / 跨次复测](./model-switch-walkthrough.md) |
| Can I use my existing model? 已有模型怎么接？ | [Local servers, MLX and APIs / 支持矩阵](./benchmark-lane-comparison.md) | [Ollama, LM Studio and MLX on one Mac / 本机记录](./local-evaluation-2026-12-26.md) |
| Is the answer worth the wait? 等多久才值得？ | [Replay a deadline / 时限试算](./model-switch-walkthrough.md#deadline) | [Device test and feedback / 设备复测](./device-feedback.md) |
| Can I compare two languages? 如何做同题对照？ | [Preview a sample / 预览抽样](./model-switch-walkthrough.md#sampling) | [Source matching and recovery / 题单恢复](./continuation-w06-2026-12-20.md) |
| Did the adapter improve the answer? 微调对内容有帮助吗？ | [LoRA and sample review / 逐题分析](./decision-report-2026-12-13.md) | [Training data presets / 数据格式](./fine-tune-dataset-presets.md) |

**First visit?** Try the [offline comparison](http://127.0.0.1:3011/benchmarks/upgrade?example=1) after starting the app. **Already have a report?** Open [the evaluation workspace](http://127.0.0.1:3011/benchmarks/upgrade) to revisit a series. Keep private answers and exported history on your own machine.

**第一次使用**可在启动后查看离线示例。**已经测过一次**可从评测历史继续。分享结果时请只提供脱敏摘要，保留完整原答和本地归档。

## Participate / 参与项目

[Contributing](../CONTRIBUTING.md) · [中文贡献指南](./chinese-contributor-quickstart.md) · [Interface review / 界面验收](./interface-acceptance.md) · [Security / 安全反馈](../SECURITY.md)

[Media kit / 演示素材](./media-kit.md) · [Community tests / 社区复测计划](./community-testing.md) · [Contributor credits / 贡献者](../CONTRIBUTORS.md)

## Changes and maintenance / 更新和维护

- [Highlights / 重要变化](../CHANGELOG.md) · [Release policy / 发布流程](./release-process.md) · [Release records / 版本存档](./releases/README.md)
- [Roadmap / 开发路线](./development-roadmap.md) · [R01–R30](./continuation-30-2026-12-27.md) · [R31–R80](./continuation-50-r31-r80-2026-12-27.md)
- [Repository checklist / 仓库管理](./github-repository-setup-checklist.md) · [Source and distribution status / 发行状态](../release-state.json)

<details>
<summary>Research and engineering archives / 调研与研发存档</summary>

Project numbers in these documents describe historical work. Consult the [release table](../CHANGELOG.md#downloads) before choosing a build. 研发批次号只用于追踪工作，下载前请核对发布表。

- [Upstream reviews / 上游复盘](./competitive-landscape.md) · [2026-12-21](./competitive-review-2026-12-21.md) · [2026-12-14](./competitive-review-2026-12-14.md) · [2026-12-02](./competitive-review-2026-12-02.md)
- [Earlier roadmap / 早期计划](./next-10-release-train.md) · [W07–W14](./continuation-w07-w14-2026-12-26.md)
- [Provider response plan / 供应商响应](./v6.6.0-v6.6.4-provider-response-lifecycle-plan-2026-10-08.md) · [Response checks / 验证](./release-evidence/v6.6.0-v6.6.4-provider-response-lifecycle-2026-10-08.md) · [API compatibility and cancellation / 兼容性与取消](./release-evidence/v6.6.5-v6.6.9-compat-safety-2026-11-02.md)
- [Historical MLX training / 历史训练](./release-evidence/finetune-qwen4b-lora-2026-07-01/README.md) · [MATH-500](./release-evidence/v1.6.4-official-evaluators-2026-08-10.md) · [August screenshots / 历史实机截图](./release-evidence/v3.1.4-high-resolution-live-machine-capture-2026-08-30.md)

Distribution `HOLD` · Production `BLOCKED`. See the [current status](../release-state.json) for outstanding checks.

</details>
