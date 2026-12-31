# 继续上次的选型 · 本机验收

[9.79.0-dev.1 开发明细](./next-continuity-100.md) · [上一轮本机结果](./selection-100-validation.md) · [原始运行的范围](./stock-acceptance-validation.md)

## 一、换台设备继续出题

[模型选型](http://127.0.0.1:3011/benchmarks/upgrade) → 选择任务 → 字段抽取题 → 草稿备份。新添一道还没填完的题，或让一次修改停在半途。确认明文下载后再打开文件。查看语言、场景、来源、已保存题数、重复项与在编题。仅同场景、无未决编辑且答案口径相符时合并，替换已有工作需要另外确认。刚恢复时可以撤销，后续编辑会结束该撤销机会。

文件包含题面、来源代号、期望值等私密信息，请存放在可信位置。格式检查和敏感信息提示不能保证识别全部隐私。练习回答和成绩不进入文件。恢复不会主动运行模型。

[文件校验](../features/benchmark/draft-backup.ts) · [导入交互](../features/benchmark/DraftBackup.tsx) · [行为测试](../tests/draft-backup.test.ts) · [界面回归](../tests/draft-backup.browser.ts)

## 二、两款模型在一天里要等多久

[设备自测](http://127.0.0.1:3011/benchmarks/device-check) → 导入冷、暖摘要 → 启动检查 → 冷启动与驻留复测 → 另选一款模型的两份摘要。先阅读配方、设备、制品和质量提示，再试算一天的使用量。

当每天串行请求 N 次，其中 K 次冷启动，估计总等待为 K × 冷启动探测耗时 + (N − K) × 驻留探测耗时。首字和完整响应使用不同的观测值。对应的次数区间按整数计算。超过一天的顺序用量会告警。四份摘要各来自一次运行，无法估计等待分布、缓存命中概率、对话负载变化或并发容量。摘要中相同设备和运行配置的声明也不构成独立证明。

[比较条件和计算](../features/benchmark/startup-cost.ts) · [估算界面](../features/benchmark/StartupCost.tsx) · [区间穷举与时序](../tests/startup-cost.test.ts) · [界面回归](../tests/startup-cost.browser.ts)

## 三、只补测两道题

设备自测 → 本机并发测试 → JSON 核对 → 双答卷 → 按编号核对 → 用这批题再换一次模型。选中原始行 1 和 3，按原条件另取两份补测答卷，再点「核对选中题的补测结果」。按原 custom_id 提交，行序可以不同。

每行一个 JSON 对象，示例数据只用于了解格式。

```json
{"custom_id":"task-3","status":"complete","output":{"units":21}}
```

重复或题外编号会阻止确认。缺答、中断与格式问题保留在明细中。原题编号和文件行号分别显示。仅有充分历史、补测可判且三次基准判定一致时，才区分候选的短期转好、退步、持续错误与持续通过。错误字段消失也可能源于上层结构改变。选择下一轮待查题后，可撤销选题，清空的补测原答需重新读取。保存期望行会包含原题标识和期望内容，导出补测统计仅含计数。

[判定和预算](../features/benchmark/sparse-retest.ts) · [回填](../features/benchmark/SparseRetest.tsx) · [结果](../features/benchmark/RetestFindings.tsx) · [行为测试](../tests/sparse-retest.test.ts) · [界面回归](../tests/sparse-retest.browser.ts)

## 四、旧分数为什么变化

模型选型 → 打开含旧版个人 JSON 判分的选型报告。基于完整历史原答重建旧规则，核实后再按现行规则重判。旧标记、身份、题目、输入长度和冻结设置出现冲突时需补证。单侧可核对也不一定能推断两侧相对变化。原答经过第三方数值转换后丢失的精度无法恢复。原报告和正式结论始终不变。

[历史判分入口](../lib/agent/benchmark-personal-json.ts) · [证据判定](../features/benchmark/grade-migration.ts) · [旧报告界面](../features/benchmark/GradeMigration.tsx) · [行为测试](../tests/grade-migration.test.ts) · [界面回归](../tests/grade-migration.browser.ts)

## 本机复查方法

在 Node 22 中运行以下命令。浏览器用例需有本机生产服务、Chromium 和 WebKit，端口按实际服务调整。界面回归使用受控文件和答卷，未调用付费推理。

```sh
node --import tsx --test tests/{draft-backup,startup-cost,sparse-retest,grade-migration}.test.ts
export BENCHMARK_BROWSER_BASE_URL=http://127.0.0.1:3011
for engine in 0 1
do
  CONTINUITY_WEBKIT=$engine node --import tsx --test --test-concurrency=1 tests/{draft-backup,startup-cost,sparse-retest,grade-migration}.browser.ts
done
```

五语范围为简体中文、繁体中文、英语、日语、韩语。浏览器检查含 320 px、键盘、焦点及 axe 面板检查，不覆盖真人读屏、其他设备或独立复现。

## 核验记录 · 2026-12-29

- Apple M1 Max 32 GiB，Node 22.22.2。隔离副本的生产构建、类型、Lint、架构边界、持久化边界、发布元数据和项目扫描通过。全库测试 2,234 通过，0 失败，2 跳过。缺少本机 .env 及 .dockerignore 时按测试条件跳过，未用用户的密钥做比对。
- 直接取 b3dc11d 存档的 1.1 代码，八种规则各配 21 个合成输入。168 组逐字段与本次回放逻辑一致。152 组可判，其中 9 组在 1.2 改判，另有 16 组需人工核对。独立预期表穷举六份答卷各通过、失败、中断的 729 种组合，分类和请求预算符合预期。两组验证都不估计模型准确率。
- 用既有实测冷暖记录重复导入为候选时拦截成功。将同批历史答卷的原始库存题 3、4 回填第 1、3 行。第 3 题一侧带围栏，仍待查。第 4 题候选答案通过。再次双跑剩余题预计 2 个请求，全量 3 题为 6 个。这里重复使用历史答卷只检验页面与映射，不能证明模型已稳定。
- 本轮在禁止网络的进程中尝试加载已缓存的 0.8B 快照。加载后系统再次报告内存压力，首题生成前退出，未接着加载 4B。无新增推理成绩。两款模型的四份计时摘要使用受控样例，真实设备性能比较另验。
- 尚缺真人第二次换模、跨设备记录、独立操作者、真实读屏、LM Studio 和 vLLM 实例、20B–35B MoE、新桌面包验收。保持至少 5 次真实机会的统计条件。本轮没有替用户发布、联系他人或修改远端。
- 生产页面在 WebKit 和 Chromium 分别通过 18 个场景，每个引擎各保存 72 张面板截图。早期导入焦点与禁用选项检查已修正。Chromium 首次与全库回归并行时两处超时，改用新的同源页面验证重新打开，串行重跑 18 项通过。高负载下的延迟仍值得单独观察。两引擎还分别通过了调整后的草稿流程。
- 下轮从 [9.80 · 个人题单与外部核对预览](./continuity-follow-up.md)开始。优先确认原题号、规则和私密信息范围，再推进外部答卷格式兼容。
