# Which day is the meeting? · 周会到底改到哪天？

[Chinese pack · 中文题包](./meeting-notices.zh-CN.json) · [English pack · 英文题包](./meeting-notices.en.json) · [中文操作](#中文操作)

Four fictional notices test whether a model can track a change of date, recognize a cancellation and ignore an unrelated meeting. Both packs use the same four sources. The English translation has been checked for import and scoring only.

## Run the four tasks

1. [Start the app](../../README.md#quick-start) and open [Evaluate an upgrade](http://127.0.0.1:3011/benchmarks/upgrade). Choose two different configurations. Under **Choose tasks → Import a local JSON pack**, select one of the files above from your checkout. Leave the unused-material confirmation unchecked.
2. In **Sampling and budget**, choose **Stratified selection** and **All, including holdout**. Set holdout to **0%**, rounds to **3**, seed to `reliability-80` and the call limit to **24**. In a new project the preview should show **4 tasks × 2 models × 3 rounds**.
3. Check the destinations and call count. **Save comparison plan** saves without running. **Start evaluation** sends the tasks to the selected endpoints. A one-round check takes eight calls.
4. For a failed task, review the answers, record why it matters and choose **Add to regression cases**. Next time use **Reuse tasks with a new model → Retest failures only**. Keep the same project and pack lineage. One saved failure takes two calls for a single round.

**Just want to paste a question?** Open **Paste one task or a list**, paste the sentence below, then choose **Check and use tasks**. This gives you one answer pair to review by hand. Use file import to keep the automatic JSON checks.

> The weekly meeting has moved from Tuesday to Thursday. The location is unchanged. Which day is the meeting now?

## Answer key · 参考答案

| Task · 题号 | What changed · 情况 | 中文 | English |
|---|---|---|---|
| `time-1` | Rescheduled · 改期 | `{"day":"周四"}` | `{"day":"Thursday"}` |
| `time-2` | Canceled, no new date · 取消，日期待定 | `{"day":null}` | `{"day":null}` |
| `time-3` | Two meetings · 干扰会议 | `{"day":"周一"}` | `{"day":"Monday"}` |
| `time-4` | Second correction · 再次更正 | `{"day":"周六"}` | `{"day":"Saturday"}` |

Each answer must be a JSON object with only the `day` field. A quoted `"null"` fails. In [one Chinese run](../../docs/continuation-50-r31-r80-2026-12-27.md) on an M1 Max, MLX Qwen3.5 0.8B and 4B (both 4-bit) each scored **6/12**. Both failed `time-1` and `time-3` every round. The settings were a 4,096-token context, 96 output tokens per task and standard reasoning. Your output may differ. With no fresh holdout, expect **insufficient evidence**. Add independent, unseen tasks before deciding to switch.

## 中文操作

1. [启动应用](../../README.zh-CN.md)，打开[模型选型页](http://127.0.0.1:3011/benchmarks/upgrade)，选择两份不同配置。在「选择任务 → 从本机导入 JSON 题包」选择上方中文或英文文件。保留默认的已见材料状态。
2. 展开「抽样与预算」，选择「分层选题」和「全部（含留出）」。留出比例填 **0%**，每份配置重复 **3 轮**，种子填 `reliability-80`，调用上限填 **24**。新项目应预览 **4 题 × 2 份配置 × 3 轮**。
3. 核对接收地址和调用量。「保存评测方案」只保存设置，点击「开始正式评测」才发送题目。只想先试一轮时需要 8 次调用。
4. 展开错题原答，填写原因，选择「保存原答并加入错例库」。下次从「沿用题包换模型」进入，保持相同项目和题包系列，选「仅复测旧错」。一条旧错跑一轮只需 2 次调用。

**想直接粘贴试一道题？** 展开「粘贴自己的任务 · 一题或批量导入」，粘贴下方问题，选择「检查并使用这些题」。这条题需要人工比较。要保留自动判分规则，请导入 JSON 文件。

> 原定周二的周会改到周四，地点不变。周会现在定在哪一天？

每题只接受含 `day` 一个字段的 JSON 对象。未定日期用 `null`，加引号会判错。在[这次中文实测](../../docs/continuation-50-r31-r80-2026-12-27.md)中，一台 M1 Max 上的 MLX Qwen3.5 0.8B 和 4B 均使用 4-bit 量化、4,096 上下文、每题最多输出 96 个 token 和标准思考模式。两者均为 **6/12**，第 1、3 题连续三轮答错。英文题包只验证了导入和判分。两个题包共用四份模拟材料，重复作答或翻译都不会增加独立来源。没有新留出材料时，预期结论为**证据不足**。正式换模前请补充此前没用过的独立任务。

## Offline test · 离线检查

From the repository root after `npm ci`, check both imports, answer rules and retest plans without calling a model. 在仓库根目录安装依赖后运行下列命令，无需调用模型。

```sh
npx --no-install tsx --test tests/model-switch-example.test.ts
```
