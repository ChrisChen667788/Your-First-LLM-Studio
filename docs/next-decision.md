# 哪些条件改变了决定，哪些人再次使用

[集成版本说明与统计迁移](./next-200.md) · [单元测试](../tests/switch-cycle.test.ts) · [浏览器测试](../tests/switch-cycle.browser.ts) · [复访门槛](../tests/upgrade-return-threshold.test.ts) · [旧错覆盖与选择](../tests/return-decision.test.ts)

从首页打开旧方案，或在比较报告中展开某个场景。试算只读取原有样本，原始回答、投票和正式判定不会改变。若要核对回访，请在「记录第二次换模」中选择自愿提供的匿名文件。以下路径相对 [features/benchmark](../features/benchmark/)。浏览器测试使用合成记录，不计入真实参试人数。

| 开发版本 | 可检查的行为 | 实现文件 | 核对方法 |
|---|---|---|---|
| v2.0.0-dev.1 | 把有运行凭据但没有说明复用方式的人单列，移出有效机会数 | follow-up.ts | 四人回答加一份无回答的凭据，仍差一人 |
| v2.0.0-dev.2 | 给同一份凭据补回明确回答，重算时只增加一个有效机会 | follow-up.ts | 先导入重复凭据再补充主动复用回答 |
| v2.0.0-dev.3 | 用相同有效分母核对自报复用和含旧错覆盖、最终决定的严格复用 | return-audit.ts | 五人自报无凭据，严格复用为零 |
| v2.0.0-dev.4 | 人数足够后仍须核对去重、真实机会和是否沿用题单或旧错 | FollowUpNotes.tsx | 不勾选不显示比例，换批重置 |
| v2.0.0-dev.5 | 同时查看主动复用率、Wilson 95% 区间和自选样本限制 | ReturnAuditPanel.tsx | 五人均复用时下界仍小于 100% |
| v2.1.0-dev.1 | 一次读取 1 至 100 个文件，按原选择顺序标出空文件、超限、格式及校验问题 | return-audit.ts | 8 KiB 边界、BOM、解析异常 |
| v2.1.0-dev.2 | 单列内容重复的文件，区分首用、复测、内部演练与复访 | return-audit.ts | 同一回答导入两次 |
| v2.1.0-dev.3 | 标出同一人的相互矛盾的反馈，保留其他文件 | return-audit.ts | 同人同时主动复用和放弃 |
| v2.1.0-dev.4 | 同一运行被多位参与者引用时，分别指出受影响的文件 | return-audit.ts | 两个编号共用运行标识 |
| v2.1.0-dev.5 | 批次有冲突时同时暂停首用和复访汇总，避免选择性漏算 | return-audit.ts | 修正前两处汇总皆不可用 |
| v2.2.0-dev.1 | 按问题、重复或全部筛选文件，以序号代替文件名 | ReturnAuditPanel.tsx | 检查错误文件名不外显 |
| v2.2.0-dev.2 | 原位替换有问题的一份反馈，其余已读记录保留 | FollowUpNotes.tsx | 替换第 5 项后达到核对门槛 |
| v2.2.0-dev.3 | 替换后重查整批关系并撤销上次的统计授权 | FollowUpNotes.tsx | 修复后重新确认 |
| v2.2.0-dev.4 | 撤销最后一次替换，恢复问题标记并隐藏旧比例 | FollowUpNotes.tsx | 点击撤销后检查提示 |
| v2.2.0-dev.5 | 清空本批使未完成的读取失效，焦点回到文件选择器 | FollowUpNotes.tsx | 清空后使用键盘重选 |
| v2.3.0-dev.1 | 单独统计首次尝试中独立完成比较的人，去掉内部与复测记录 | return-audit.ts | 同人有初次与后续记录 |
| v2.3.0-dev.2 | 分开说明完成、有人协助和能独立解释结论的人数 | ReturnAuditPanel.tsx | 受助者不计入独立解释 |
| v2.3.0-dev.3 | 逐步核对到达、遇阻和记录止步位置，避免把缺失的记录当作放弃 | return-audit.ts | 有到达但没有下一步记录 |
| v2.3.0-dev.4 | 按同一人的相邻步骤用时计算中位数，另列独立完成比较耗时 | return-audit.ts | 奇偶样本、未到达步骤 |
| v2.3.0-dev.5 | 导出仅有汇总计数、比例、区间和口径的 JSON | ReturnAuditPanel.tsx | 实际下载后检查无编号、文件名和原答 |
| v2.4.0-dev.1 | 有历史时优先显示最近五份记录，首次进入时优先显示示例 | HomeEvaluations.tsx | 对照空列表与多条历史 |
| v2.4.0-dev.2 | 从首页只找能沿用的题单 | home-evaluations.ts | 排除其他状态 |
| v2.4.0-dev.3 | 单列待恢复评测并引导先检查进度 | HomeEvaluations.tsx | 无中断时可回到最近列表 |
| v2.4.0-dev.4 | 按历史页固定顺序查看常用评测，空集合不查询全部 | home-evaluations.ts | 检查固定请求参数与空集合 |
| v2.4.0-dev.5 | 查看计划调用数、保存时间和状态，历史缺项不填猜测值 | HomeEvaluations.tsx | 无效预算不显示 |
| v2.5.0-dev.1 | 可续测项直接沿用题单，其他记录保留原入口，停留时不预取报告 | HomeEvaluations.tsx | 链接带 reuse=1 且请求只读 |
| v2.5.0-dev.2 | 在首次请求之前应用隐藏偏好，写入失败时保留本页选择 | HomeEvaluations.tsx | 刷新和不可写存储检查 |
| v2.5.0-dev.3 | 切回页面、浏览器后退恢复或另一窗口修改偏好时更新列表 | HomeEvaluations.tsx | 返回标签页后复核隐私状态 |
| v2.5.0-dev.4 | 筛选切换取消旧请求，拒绝非法编号、重复项和无效日期 | home-evaluations.ts | 混入非法编号或重复编号 |
| v2.5.0-dev.5 | 读取超过九秒或响应失败后在当前筛选下重试 | HomeEvaluations.tsx | 模拟 503，再次读取固定项 |
| v2.6.0-dev.1 | 在历史示例手填整题毫秒上限，拦截零和超出范围的输入 | OfflineBudget.tsx | 填零后重置 |
| v2.6.0-dev.2 | 一键把时限设为当前示例候选的实际耗时 | OfflineBudget.tsx | 刚好赶上时余量为零 |
| v2.6.0-dev.3 | 区分提前完成和迟到，并给出相差毫秒数 | OfflineBudget.tsx | 首题 1200 ms 时迟到 79 ms |
| v2.6.0-dev.4 | 在同一上限下查看两份历史示例各自按时答对的总题数 | OfflineBudget.tsx | A 虽快但两题均错 |
| v2.6.0-dev.5 | 从示例跳转到四题实践，展开题包后直接获得键盘焦点 | OfflineBudget.tsx | 宽屏和窄屏下检查目标可见 |
| v2.7.0-dev.1 | 复用已准备的场景记录，试算另一整题时限 | upgrade-report.ts | 与完整重算结果逐项比较 |
| v2.7.0-dev.2 | 单独收紧 MLX 峰值内存上限，以 GiB 输入 | decision-preview.ts | 1.25 GiB 与非法零值 |
| v2.7.0-dev.3 | 改变质量权重时同步计算剩余速度权重 | DecisionPreview.tsx | 80% 质量对应 20% 速度 |
| v2.7.0-dev.4 | 单独改变预期节省的毫秒数 | decision-preview.ts | 对照目标 1200 ms |
| v2.7.0-dev.5 | 试算最低通过率变化对候选选择的影响 | decision-preview.ts | 75% 按 0.75 重算 |
| v2.8.0-dev.1 | 调整最小收益并复核原有阈值 | decision-preview.ts | 比较 10% 和原门槛 |
| v2.8.0-dev.2 | 以百分点调整允许的质量下降 | decision-preview.ts | 4 个百分点与越界输入 |
| v2.8.0-dev.3 | 改变独立来源数下限，复核材料不足的影响 | decision-preview.ts | 9 个来源与小数输入 |
| v2.8.0-dev.4 | 确认性评测限制改权重，匿名评审完成前不展示试算 | UpgradeReportPanel.tsx | 权重限制及盲评隐藏检查 |
| v2.8.0-dev.5 | 只重算选定场景，保持原有配对、投票和已见材料划分 | upgrade-report.ts | 核对试算前后输入与正式判分 |
| v2.9.0-dev.1 | 保留最近六个不同试算，每次从原条件出发，可全部清空 | decision-preview.ts | 连续改变八个条件并重复最后一次 |
| v2.9.0-dev.2 | 只看改变结论的试算，找出已试数值中最接近原值的一项 | decision-preview.ts | 未试过的值不能当作临界点 |
| v2.9.0-dev.3 | 逐项查看候选硬限制、增加和解除的证据缺口 | DecisionPreview.tsx | 展开两条不同条件的结果 |
| v2.9.0-dev.4 | 从判分变化或决定性样本定位原答 | DecisionPreview.tsx | 同一题多轮时按配对定位 |
| v2.9.0-dev.5 | 导出试算条件和计数，剔除题目、原答、场景名和标识 | decision-preview.ts | 检查导出字段和内容 |
