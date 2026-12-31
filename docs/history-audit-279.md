# 9.279.0-dev.2 · 历史回归与验收边界

本次为源码预览。查看[版本选择](../CHANGELOG.md#downloads)、[上版操作说明](./adoption-validation.md)及[正式分发限制](../release-state.json)。

## 用户可见变化

| 场景 | 当前行为 | 回归入口 |
| --- | --- | --- |
| 聊天含附件、同一请求有多段或副本 | 隔离附件内容。按请求去重后核对实际换回顺序 | [聊天来源](../tests/adoption-sources.test.ts) · [工作记录](../tests/adoption-review.test.ts) |
| 保存补记后重开 | 已有选段仍需与原件匹配。可补未选段，撤回时保留无关任务的待核标记 | [恢复与复测](../tests/adoption-resume.browser.ts) |
| 撤回早先补记，后面还有手动修订或再次确认 | 保留后一次独立确认、后改的人工时间和计时方式。避免旧归因串入新任务、恢复冲突区间或重复累加时间 | [撤回与修订](../tests/adoption-review.test.ts) |
| vLLM 汇总与明细相互矛盾 | 容量报告拒绝矛盾记录。服务日志将可读的上报摘要和无法复算的明细分开。负载分析不再把不明结果当成成功请求。缺少整段耗时也会核实失败列 | [三个入口同一文件](../tests/portable-service-logs.test.ts) · [容量](../tests/vllm-capacity.test.ts) · [预热](../tests/observation-load.test.ts) |
| 本机文件搜索 | 更新路径匹配依赖。通过本机 MCP 标准输入输出测试多语目录、递归、排除规则与扩展名 | [文件搜索](../tests/filesystem-search.test.ts) |

**存档兼容性**　本版可读取上一版日志。新补记在对应修订中记录确认范围和覆盖意图，仅保存布尔值。缺少这组标记的历史修订若无法还原确认意图，会保留原手记并提示冲突。旧程序的严格读取器可能拒绝新版补记。需要回退时应保留升级前的独立副本，避免把新旧程序同时指向同一份记录。

## 核查范围

对照[早期复查](./version-retrospective.md)、[19 项补测](./maturity-524.md)、[开发路线](./development-roadmap.md)与本机保存的历次计划。对 9.20–9.279 和中断诊断共 1,350 个开发条目核对验收依据，补查了原来缺少文件级定位的 600 项。多项可由同一个用户流程覆盖。历史验收记录、协议样例和人工验收有不同适用范围。

- [实例识别](../tests/inventory-environment.test.ts)覆盖旧服务不提供实例信息、明确空列表、异常数据。
- [中断恢复](../tests/stock-recovery.browser.ts)核对静止时的辅助技术状态区域。[身份附档](../tests/stock-comparison.browser.ts)检查保存前预览。[请求时间](../tests/stock-observations.browser.ts)区分缺失排队及首字信息和已知整段时间。
- [私人答卷](../tests/portable-intake.browser.ts)覆盖单条拖放、题号与文件名不一致、重排后的选中状态与焦点。[多语言选题](../tests/desktop-local-picker.browser.ts)分别检查阿拉伯语摘要、题目与输入草稿。

## 9.279.0-dev.2 本机测试

| 检查 | 结果及范围 |
| --- | --- |
| 安装与构建 | 在隔离副本从锁文件安装，Node.js 22 下完成整站构建、类型检查与代码检查。99 个路由检查通过 |
| 单元与契约 | 2,980 项通过，零失败。隔离环境跳过的 1 项本机密钥比对在原工作区另跑通过。Python 35 项通过 |
| 浏览器 | 158 个文件批跑，含子测试共 304 项。首轮 294 通过、10 失败，涉及 8 个顶层场景。模拟评测进程重启的文件另跑通过 |
| 复跑 | 6 个超时场景单独重跑通过，未确定并行超时根因。另 2 个场景更新阿拉伯语预览定位和首页历史查询样例后通过，保留无效编号拒绝及二次重试检查 |

批跑与修复同时进行。最终构建另测了补记、撤回、重新打开、拖放和服务统计等受影响流程。上述结果没有把定向通过累计到首轮通过数中。后续应继续观察批跑时的响应稳定性。

## 仍需独立验收

- 此次验证使用隔离站点、临时工作目录和可重放的样例。没有逐包安装历代二进制，没有把历史答卷算作新推理，未用自动化代表真人读屏或跨设备复现。
- 仍需在不同硬件上核验加载实例、运行时、真实服务负载及大模型表现。按[独立验证说明](./community-testing.md)记录环境和操作范围。
- 获得至少 5 次本人确认的去重换模机会后才计算主动复用率。自动演练、代跑和材料回放均排除。
- 正式分发仍为 hold，生产仍为 blocked。Apple 公证、独立签收、生产基础设施等 12 项限制见[状态文件](../release-state.json)。

## English

This source preview corrects undo and attribution errors, draft recovery and vLLM failure accounting. It reads older journals. New confirmations record explicit choices as flags. Keep a separate copy before upgrading if you plan to return to an older reader. The tests use local fixtures and isolated services. Independent hardware results, screen reader sessions, adoption by returning users and production sign-off remain open.
