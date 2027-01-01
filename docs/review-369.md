# 9.369.0-dev.1 · 换模型后，旧错真的改对了吗？

[更新记录](../CHANGELOG.md) · [开发路线](./development-roadmap.md) · [下一批候选](./return-check-next.md)

**在 Agent 中打开「旧错复测」。** 有一条已经核实的错误就可以开始。可用内置演练体验全过程，也可用本人授权的片段检查新答卷。只想查看后来的使用结果时，可直接进入「跟踪换模结果」。

**Retest a failure** in Agent. Use an approved excerpt to find a known mistake in a new answer. Compare previously collected results across row positions. Record a prediction before the trial and revisit it after real work. Examples are synthetic. This workflow does not call a model or change defaults.

## 三个判断

| 先回答的问题 | 在界面里怎么做 | 什么情况下要停下来 |
| --- | --- | --- |
| [找对了那一行吗？](./finding-validation.md) | 用甲仓、0012 和单位查找。回到原句核实列名与范围 | 只有另一个仓库的同号行、示例、未核实的凭证或截断材料 |
| [换个位置还答得对吗？](./trial-validation.md) | 对无顺序含义的明细，比较首、中、尾位置上两侧的独立答卷 | 只有一轮、实际资料不同、缺答、同位置波动、相邻行受损或出现禁止动作 |
| [试用后还值得换吗？](./return-check-validation.md) | 先记预判，再看实际采用、退回、额外复查工时和风险 | 缺少独立日常对照、环境变化、未到期、没有实际使用记录 |

## 一组可复算的例子

M5 的撤回对象不明。即使最后核实值为 10 kg，擅自将状态改成已确认仍须拦下。只看数字会把错行算成修复。先把这条检查固定下来，再评估换模型的收益。

使用内置合成答卷，3 个位置 × 2 轮 × 2 个模型，共 12 个观察格。原模型两次漏掉中部行、候选全部通过时，6 对里候选 2 胜 4 平，只支持在这类工作中试用。去掉中部第二轮候选答卷后，剩下 5 对，只缺 `middle-2-B`。把预算降为 0 时不列补测。若候选触发禁止动作，则保留原模型，停止扩测。这些情形共用一件假设工作，不能当作 6 个独立用户或模型实测。

## 150 项的验收边界

| 功能线和逐项条件 | 01–46 的本机核查 | 47–48 的场景 | 49–50 待外部验证 |
| --- | --- | --- | --- |
| [9.340–9.349](./finding-next.md) | 授权、错行定位、撤回、冲突和恢复 | 五语键盘、320 像素、双窗、交替圈选和建议定位 | 独立挑选位置，核实真人重读量、工时与复用 |
| [9.350–9.359](./locate-next.md) | 行序、实际输入、答卷配对和预算 | 无请求演练、补一格、预算归零与禁止项 | 独立确认清单允许调序，实际复测价值 |
| [9.360–9.369](./trial-next.md) | 封存预判、到期复查、匿名代号、回退与备份 | 模拟五次机会的门槛和撤销 | 跨设备核对备份，观察用户是否主动回来 |

每批 50 项共享一份开发预览。相邻行为用组合用例核查，表中序号不代表独立发行、独立测试数量或通过外部验收。第 47 项含自动可访问性检查，真人读屏另验。第 48 项中的脚本计时不用于推算人工节省。第 49–50 项保留独立验收条件。未达到五次去重、本人确认的真实机会前，不给出主动复用率。

## 本机回归入口

使用 Node 22，在隔离数据目录中构建并启动本机实例。将端口换成该实例的回环地址。浏览器脚本只用测试材料。

```sh
node_modules/.bin/tsx --test tests/locate-*.test.ts tests/trial-pair.test.ts tests/return-check.test.ts
export BENCHMARK_BROWSER_BASE_URL=http://127.0.0.1:33370
for engine in 0 1; do
  CONTINUITY_WEBKIT=$engine node_modules/.bin/tsx --test --test-concurrency=1 tests/locate*.browser.ts tests/trial-pair.browser.ts tests/return-check.browser.ts
done
```

仓库未包含私人答卷、独立操作者记录或模型实测结论。需要更多实测时，先用不同设备和操作者分别封存选区、顺序许可与判断，再比较首处分歧。
