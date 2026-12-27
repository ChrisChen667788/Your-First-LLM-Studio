# 逐轮复查 · 答卷交付

在模型选型报告中展开场景和「逐轮复查」。查看当前与候选各自保存了多少可核实正文，再筛选新丢失、恢复或共同失败的轮次，跳回原题。计数预览覆盖整个场景，不随筛选缩小。盲评和题面未对齐的记录不进入此面板。

这里统计的是每题每轮最终留存的答卷。重试历史没有完整正文，复用的答卷单独标记。归档缺少服务原始事件时，无法证明流正常结束、推断思考过程或重新计算服务可用率。正文可用也不保证答对或模型配置一致。原有评分和建议保持不变。

文件均在 `features/benchmark/`。参见[行为测试](../tests/delivery-review.test.ts)和[界面测试](../tests/delivery-review.browser.ts)。浏览器数据为固定历史样例。

| 开发标识 | 行为 | 文件 | 验收 |
| --- | --- | --- | --- |
| v4.7.0-dev.1 | 分析全部规则题次 | archive-review.ts | 多轮按题序合并，排除偏好盲评与未对齐的题 |
| v4.7.0-dev.2 | 比较双侧原因 | delivery-review.ts | 同一轮可同时显示一侧超时、另一侧内存不足 |
| v4.7.0-dev.3 | 区分未知错误 | delivery-review.ts | 已发出但失败原因不明计失败，未确认发出计未知 |
| v4.7.0-dev.4 | 识别归档截断 | delivery-review.ts | 已知生成上限计未交付，单纯存档截断或旧上限歧义计未知 |
| v4.7.0-dev.5 | 区分短答与无正文 | delivery-review.ts | 单个选项和数字有效，空白正文失败，未留正文未知 |
| v4.8.0-dev.1 | 只看未交付 | DeliveryReview.tsx | 至少一侧确认失败，另一侧可未知 |
| v4.8.0-dev.2 | 按原因交叉筛选 | DeliveryReview.tsx | 选项标明双侧数量，再与变化筛选取交集 |
| v4.8.0-dev.3 | 只看新丢失 | delivery-review.ts | 当前有正文且候选确认未交付时入选 |
| v4.8.0-dev.4 | 按题序翻页 | ArchiveReviewControls.tsx | 每页五条，切换筛选回首页 |
| v4.8.0-dev.5 | 定位原答 | UpgradeAnswerRows.tsx | 跨原答目录的分页，展开并聚焦指定题次 |
| v4.9.0-dev.1 | 区分新恢复 | delivery-review.ts | 当前未交付且候选有正文，重试记录不会重复贡献 |
| v4.9.0-dev.2 | 两侧均未交付 | delivery-review.ts | 双侧失败单列，原因允许不同 |
| v4.9.0-dev.3 | 标出有效分母 | DeliveryReview.tsx | 分别报告两侧已知数、双侧可比数和正文缺结束标记数 |
| v4.9.0-dev.4 | 保存前预览 | ArchiveReviewControls.tsx | 预览和下载逐字节相同，筛选后仍含全场景计数 |
| v4.9.0-dev.5 | 匿名汇总 | delivery-review.ts | 固定字段和非负整数，不带题文、样本编号、响应、模型名和错误原文 |
