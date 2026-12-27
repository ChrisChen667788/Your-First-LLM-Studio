# 再次换模时，从已有记录开始

下面是同一工作区中按用户可执行操作划分的开发版本。各行说明对应能力与检查方法。版本号只用于定位本轮源码，尚未分别发行。历史列表只读取本机索引，核对旧答卷需要用户主动操作。固定记录不会改变复测规则或启动推理。

- 从「历史评测」固定一份计划，或在最近项目直接固定。固定顺序只保存在当前浏览器。更换浏览器、设备、站点或端口时需重新设置。
- 调整「排序、日期与调用预算」，点「查找」。计划调用量按冻结方案计算，日期按 UTC 计算。记录的运行状态可能滞后，恢复前须打开对应记录核对。
- 报告中展开某个场景，再打开「旧错复测」。可先「与上次候选对照」，再打开「复核清单」。这张清单只整理当前页需要核对的题目。若要重新运行，仍需在原项目选择「继续换模」并确认计划。
- 隐藏题号和题目仅作用于该列表。整页其他位置仍可能显示私有内容。若需分享，可选中仅含计数的摘要，检查后再自行复制。

下表实现路径相对 `features/benchmark/`。测试路径相对 `tests/`。浏览器检查使用受控数据和本地接口替身，不能据此推断真人复访率。

| 开发版本 | 可用改进 | 实现文件 | 核对场景 |
|---|---|---|---|
| v1.26.0-dev.1 | 从历史及最近项目固定或移除单次评测，只保留记录编号 | `HistoryControls.tsx` | `history-continuity.test.ts` 编号白名单 |
| v1.26.0-dev.2 | 批量固定已显示的记录，排除已有项，超过 20 条整批不改 | `history-pins.ts` | `history-continuity.test.ts` 批量去重与上限 |
| v1.26.0-dev.3 | 查看固定项时按自定优先级排列，支持将目标移到最前 | `UpgradeHistory.tsx` | `history-continuity.browser.ts` 刷新后提升优先级 |
| v1.26.0-dev.4 | 取消所有固定并可撤销上次改动，空清单不会自动展开全部历史 | `UpgradeHistory.tsx` | `history-continuity.browser.ts` 清空、撤销与请求数 |
| v1.26.0-dev.5 | 不可用或损坏的存储降级为页内固定，保留原始数据 | `HistoryControls.tsx` | `history-continuity.test.ts` 非法编号、超长与读取失败 |
| v1.27.0-dev.1 | 按 UTC 起止日期查找，含截止日的最后一条记录 | `upgrade-history.ts` | `history-continuity.test.ts` 23:59:59.999 与非法日期 |
| v1.27.0-dev.2 | 分开检索当前模型、候选模型、系列，忽略模型所在的本机目录 | `upgrade-history.ts` | `history-continuity.test.ts` 角色交叉和路径排除 |
| v1.27.0-dev.3 | 按计划调用上下限找到能在预算内复跑的任务 | `history-filters.ts` | `history-continuity.test.ts` 相同上下限及越界 |
| v1.27.0-dev.4 | 单独筛选补测或原评测，补测可以直接回看对应原评测 | `UpgradeHistory.tsx` | `history-continuity.test.ts` 核对原始记录编号 |
| v1.27.0-dev.5 | 区分已停止、失败、可重试、上次运行中、仅试跑与从未启动 | `upgrade-history.ts` | `history-continuity.test.ts` 六种记录进度 |
| v1.28.0-dev.1 | 从最早保存的记录开始回看项目演变 | `upgrade-history.ts` | `history-continuity.test.ts` 正反向分批读取 |
| v1.28.0-dev.2 | 按计划调用量从少到多或从多到少翻阅重复预算的记录 | `upgrade-history.ts` | `history-continuity.test.ts` 相同调用量连续翻页 |
| v1.28.0-dev.3 | 按题包名称排序，全半角和大小写归一后按保存顺序处理同名记录 | `upgrade-history.ts` | `history-continuity.test.ts` 全角题包与并列排序 |
| v1.28.0-dev.4 | 在完整历史上选择每次 5、10、25 或 50 条，固定项按有界集合读取 | `HistoryControls.tsx` | `history-continuity.browser.ts` 25 条请求及切换 |
| v1.28.0-dev.5 | 固定集合可与项目、系列、模型及其他条件取交集，不返回不在集合内的摘要 | `upgrade-store.ts`、`upgrade-history.ts` | `history-continuity.test.ts` 缺失编号与项目交集 |
| v1.29.0-dev.1 | 按需汇总完整匹配数量与不同项目数量，翻页不改变分母 | `upgrade-history.ts` | `history-continuity.test.ts` 多项目跨页汇总 |
| v1.29.0-dev.2 | 区分可复用、未完成、待正式评测的记录数，排除不适用的补测 | `HistoryControls.tsx` | `history-continuity.test.ts` 草稿与中断混排 |
| v1.29.0-dev.3 | 汇总匹配记录的计划总调用量，单条也能查看预算 | `upgrade-history.ts` | `history-continuity.test.ts` 逐条与总计 |
| v1.29.0-dev.4 | 可回退至最近八次查找，恢复限定系列和高级条件，清除时一并清除查找栈 | `UpgradeHistory.tsx` | `history-continuity.browser.ts` 从第二个候选退回第一个 |
| v1.29.0-dev.5 | 在已应用条件下刷新记录，从失效游标回到第一页 | `UpgradeHistory.tsx` | `upgrade-history.browser.ts` 旧页失败及焦点恢复 |
| v1.30.0-dev.1 | 主动取消读取，保留已有页与上次可用条件 | `UpgradeHistory.tsx` | `history-continuity.browser.ts` 取消慢搜索 |
| v1.30.0-dev.2 | 长时间无响应时中止，沿用条件重试，不接受过期回执 | `UpgradeHistory.tsx` | `upgrade-history.browser.ts` 迟到请求与重试 |
| v1.30.0-dev.3 | 合并分页时按记录编号去重，拦截不前进或与页尾不符的游标 | `UpgradeHistory.tsx` | `history-continuity.browser.ts` 页尾不符与原条件重试 |
| v1.30.0-dev.4 | 在发送请求前提示倒置的日期或预算区间，保留已读结果 | `UpgradeHistory.tsx` | `history-continuity.browser.ts` 非法范围不触发网络 |
| v1.30.0-dev.5 | 其他标签页更新固定项时刷新本页，防止撤销覆盖后续改动 | `HistoryControls.tsx` | `history-continuity.browser.ts` 独立窗口变更后核对列表与撤销状态 |
| v1.31.0-dev.1 | 逐轮指出派发不明、缺答或缺少轮次 | `retest-coverage.ts` | `retest-review.test.ts` 未知派发与漏轮 |
| v1.31.0-dev.2 | 区分输出截断、请求失败和规则未判分 | `retest-coverage.ts` | `retest-review.test.ts` 三种待核原因 |
| v1.31.0-dev.3 | 重复轮次与冲突记录标为需核对，不累加通过次数 | `retest-coverage.ts` | `retest-review.test.ts` 复用同一答卷行 |
| v1.31.0-dev.4 | 标明来自检查点的答卷，当前模型或候选复用时都不认定发生新修复 | `retest-history.ts` | `retest-review.test.ts` 两侧检查点 |
| v1.31.0-dev.5 | 人工盲评隐藏可泄露一侧表现的诊断，计数摘要排除未判轮次 | `retest-coverage.ts` | `retest-review.test.ts` 匿名且派发未核 |
| v1.32.0-dev.1 | 一次查找候选任意轮失分的全部任务 | `retest-review.ts` | `retest-review.test.ts` 单次和多次失分 |
| v1.32.0-dev.2 | 找出有对有错的任务，包含被优先判为退步的波动题 | `retest-review.ts` | `retest-review.test.ts` 混合轮次 |
| v1.32.0-dev.3 | 仅筛出有风险的必过题及缺答项 | `retest-review.ts` | `retest-review.test.ts` 必过题风险 |
| v1.32.0-dev.4 | 聚合待核任务，并按具体记录问题继续缩小范围 | `RetestReview.tsx` | `retest-review.test.ts` 按诊断检索 |
| v1.32.0-dev.5 | 按题号自然顺序、累计错轮或首次失分排序 | `retest-review.ts` | `retest-review.test.ts` 三种排序 |
| v1.33.0-dev.1 | 说明窗口、输出上限、思考模式及更换类型中具体哪些条件已改变 | `RetestHistory.tsx`、`retest-history.ts` | `retest-review.test.ts` 同时改变四项设置 |
| v1.33.0-dev.2 | 对所选范围显示跨次可比题分母，区分修复、反复、复发及波动 | `RetestReview.tsx` | `retest-review.test.ts` 可比计数 |
| v1.33.0-dev.3 | 仅保留前后两次候选所有轮次均失败的记录 | `retest-review.ts` | `retest-review.browser.ts` 复发与持续失败分开 |
| v1.33.0-dev.4 | 复核时从题目直接定位候选首次失分的那一轮 | `RetestReview.tsx` | `retest-review.browser.ts` 首轮失分跳转 |
| v1.33.0-dev.5 | 比较结果绑定记录、答卷、清单和当前场景，撤销或切换后不沿用旧候选结果 | `RetestHistory.tsx` | `upgrade-score-breakdown.browser.ts` 错误来源、取消与重试 |
| v1.34.0-dev.1 | 将单题加入页内复核清单并独立移除 | `RetestReview.tsx` | `retest-review.test.ts` 已标记范围 |
| v1.34.0-dev.2 | 批量选中全部匹配任务，包含尚未展开的页 | `RetestReview.tsx` | `retest-review.browser.ts` 加入筛选所得题目 |
| v1.34.0-dev.3 | 标记复核进度，从清单中继续查看尚未处理的题 | `RetestReview.tsx` | `retest-review.browser.ts` 键盘核对及空态 |
| v1.34.0-dev.4 | 一次移出已复核项，不改变回归错例库或已保存的判分 | `RetestReview.tsx` | `retest-review.browser.ts` 无写入请求 |
| v1.34.0-dev.5 | 隐藏列表题号与题干、清除搜索文本，提供仅含计数的可复制摘要 | `RetestCoverage.tsx`、`retest-review.ts` | `retest-review.browser.ts` 原文、题号与身份排除 |
| v1.35.0-dev.1 | 对照抽样时保留重复任务的真实分母，将多义匹配独立列出 | `retest-coverage.ts` | `retest-review.test.ts` 旧题重复 |
| v1.35.0-dev.2 | 找出上次抽样没有覆盖的本次入选任务，区分新入样与新材料 | `RetestCoverage.tsx` | `retest-review.test.ts` 更换题面 |
| v1.35.0-dev.3 | 单独估算额外入选题的双模型多轮计划调用量 | `retest-coverage.ts` | `retest-review.test.ts` 一题两侧各两轮 |
| v1.35.0-dev.4 | 汇总未确认继续复测的旧错，包括降为普通题的旧错 | `retest-coverage.ts` | `retest-coverage.test.ts` 旧错标记变化 |
| v1.35.0-dev.5 | 在抽样差异中按原因及是否为旧错组合筛选，区分移除、未抽中、更改和降级 | `RetestCoverage.tsx` | `retest-coverage.test.ts` 原因分列，五语渲染 |
