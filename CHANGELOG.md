# 重要更新 / Changelog

<a id="downloads"></a>
## 选哪个版本 / Which version should I use?

| 目标 / Goal | 入口 / Get it | 包含内容 / What you get |
|---|---|---|
| 试最新功能 / Try the current features | [运行源码 / Quick start](./README.md#quick-start) | 基线 `1.5.1`，请同时记录提交号。Current source, including the changes below. Record the Git revision for a retest. |
| 固定正式版本 / Pin the public release | [v0.4.0](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v0.4.0) · 2026-06-12 | 源码归档，未附安装包。Source archives only. |
| 查看早期 Mac 预览 / Inspect the older Mac preview | [v1.1.0-rc.2](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v1.1.0-rc.2) · 2026-07-16 | Apple Silicon 预发布包，未经 Apple 公证。Does not contain the current retest workflow. |

[全部公开发布 / All releases](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases) · [分发状态 / Distribution status](./release-state.json) · [发布规则 / Version policy](./docs/release-process.md)

## 源码更新，尚未发布 / Unreleased

### 2026-12-27 · 上次答错的题，这次修好了吗？ / Did the fix stick?

- **检查旧报告。** 上次和本次的候选结果可逐题核对。重复行、派发不明和失效判定不再算通过。判分规则或生成条件发生变化时，多轮结果标记为待核。依赖旧报告做过决定的用户，请先用新版打开原记录，检查缺口后再决定是否补跑。
- **匿名比较。** 人评提交后隐藏可能暴露模型归属的结论，处理完待评题目后主动揭盲。提交过程中暂停保存判定版本。已经见过的题与独立材料分开统计。
- **调整时限和选题。** 已保存逐题耗时的报告可离线试算时限。公开题按语言、学科和独立来源预览，抽样条件改变后需要重新确认。

**Who should recheck?** If a decision depended on duplicate rows, uncertain dispatch or mixed grading settings, reopen the saved report first. Inspect the individual rounds before paying for another run. Blind comparisons now keep verdicts hidden until you reveal them. Try a different deadline on saved timings or preview a multilingual draw without running a model.

[复测实录 / Worked example](./docs/model-switch-walkthrough.md) · [四题样例 / Try four tasks](./examples/model-switch/README.md) · [开发记录 / Engineering notes](./docs/continuation-50-r31-r80-2026-12-27.md)

### 2026-12-26 · 换模复测 / Model retesting

- 从模型管理或并排对比回到上次评测。先复测旧错，再用新材料确认。跨环境恢复时，先核对配置差异与私题范围。
- 可用中英等多语种题包做同题对照。公开题、历史错例和新留出题分列，避免把同一份材料的多种变体当作多份独立证据。
- 将上下文窗口、按时答对数和 LoRA 卸载复原放回具体样本中核对。历史索引写入遇到锁冲突时，仍可读取原始记录。

Resume a comparison, retest saved failures and check fresh examples separately. Compare context settings, correct answers within a deadline and LoRA results before and after unloading.

[模型与 API 实测 / Runtime checks](./docs/benchmark-lane-comparison.md) · [实机图解 / 10 screenshots](./docs/local-evaluation-2026-12-26.md) · [续测与恢复 / Resume and restore](./docs/continuation-w06-2026-12-20.md) · [W07–W14 开发与验证 / Development notes](./docs/continuation-w07-w14-2026-12-26.md)

### 2026-12-13 · 逐题核对 / Per-task diagnostics

**曾因超时或 LoRA 调用失败而放弃一个模型？** 先打开原报告，检查哪些题实际答错、哪些根本没拿到回答，再决定是否重跑。

- **修复 MLX 预热后第一题偶发失败。** 加载、生成和释放模型现在使用同一工作线程。遇到过 `There is no Stream` 的用户，请重启更新后的本机网关，再用原设置重测。历史失败记录会保留。
- **评测报告、导出和自动检查统一计数。** 严格通过数以全部计划规则题为分母。成功、失败、未派发与复用分列，失败等待计入请求耗时。老记录缺少派发或计时信息时会显示未知。新版仍能读取旧摘要。使用旧版导入新摘要时，严格校验可能拒绝新增字段，请先更新接收端。
- **逐题比较 MATH-500。** 用题号对齐两次答卷，筛选改对、退步和缺答，查看两次原答。已判分数量决定正确率和统计功效的分母。题面或评分条件无法核实时，保留回看并暂停自动判断。
- **核对 LoRA 的实际收益。** 在相同基座上分开检查 JSON 格式和字段值。原答被截断、配置不一致或只有格式要求时，明确提示哪些结论仍缺证据。

[实测和截图](./docs/decision-report-2026-12-13.md) · [怎样在自己的设备复测](./docs/device-feedback.md)

## 桌面预览

### [v1.1.0-rc.2](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v1.1.0-rc.2) · 2026-07-16

Apple Silicon 用户可以用原生启动器启动内置 Node，无需打开终端。Apple 公证和独立设备安装验证仍待完成，详见[分发状态](./release-state.json)。

## 正式发布精选

| 版本和发布日期 | 对日常使用的影响 |
| --- | --- |
| [v0.4.0](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v0.4.0) · 2026-06-12 | 常用的微调、模型管理与评测迁到前台，管理员可集中查看运行情况和配置。此标签提供源码。 |
| [v0.3.0](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v0.3.0) · 2026-04-11 | 启用 First LLM Studio 品牌，改进多模型对比工作区，方便并排复查回答。 |
| [v0.2.3](https://github.com/ChrisChen667788/Your-First-LLM-Studio/releases/tag/v0.2.3) · 2026-04-04 | 修复评测进度偶发误报失败和 Qwen3.5 4B 直答问题。 |

[版本规则](./docs/release-process.md) · [历次说明](./docs/releases/README.md) · [开发档案 12 月 3 日](./docs/development-updates-2026-12-03.md) · [12 月 13 日](./docs/development-updates-2026-12-13.md) · [设备与负载复测](./docs/development-updates-2026-12-13-followup.md)
