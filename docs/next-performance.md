# 设备自测与多次复核

在「评测 → 设备与并发测试」中，先展开「配置负载与估算预算」。导入一份摘要后，打开「复核负载与复测结果」选择要查的问题。所有试算都在浏览器内执行。生成命令不会启动服务或调用模型。

以下是本次合并开发的 50 个开发版本标识。每一行对应当前代码可检查的行为，工程验证基于合并后的源码。未分别打包、打标签或在 50 台设备上测试。现有摘要仍可单独阅读。

文中的实现文件位于 [features/benchmark](../features/benchmark/)。验证列标出 [单元测试](../tests/device-insights.test.ts) 的用例名开头或 [浏览器测试](../tests/device-insights.browser.ts) 的操作。测试数据取自历史摘要和[构造的协议样例](../tests/fixtures/device-insights.ts)。后者只用于测试逻辑和页面。

## 规划一次负载自测

| 开发版本 | 可用行为 | 实现 | 验证 |
|---|---|---|---|
| v2.10.0-dev.1 | 按内存条件将上限设为两个在途请求，从单请求逐级启动 | DeviceSizing.tsx、device-sizing.ts | custom sizing，命令含 1,2 |
| v2.10.0-dev.2 | 自选每窗 4 至 120 个请求，覆盖短测与 P99 样本量 | DeviceSizing.tsx、DeviceGoalPanel.tsx | 浏览器选择 100 题，核对命令 |
| v2.10.0-dev.3 | 独立选择 3、4、5 个窗口，无需随题数联动 | device-sizing.ts、DeviceSizing.tsx | custom sizing，4 窗 × 100 题 |
| v2.10.0-dev.4 | 以每秒 0.1 至 20 项规划定时投递，并允许零排队 | DeviceSizing.tsx、device-sizing.ts | custom sizing，核对 CLI 解析后的速率与队列 |
| v2.10.0-dev.5 | 同金额的四种干扰条件可沿用本次目标与档位，兼容现有三种收据语言 | DeviceGoalPanel.tsx、device-sizing.ts | custom sizing，解析 control 配方 |
| v2.11.0-dev.1 | 分开估算固定档、定时档与预热的请求预算 | device-sizing.ts、DeviceSizing.tsx | custom sizing，核对不同上限的预算 |
| v2.11.0-dev.2 | 定时投递本身足以耗尽总预算时阻止复制，调整后恢复命令 | device-sizing.ts、DeviceGoalPanel.tsx | budget guards，浏览器调低再恢复速率 |
| v2.11.0-dev.3 | 按允许失误比例算出每窗必须按时答对的整数题数 | device-sizing.ts、DeviceSizing.tsx | budget guards，8 题允许 1% 仍要全对 |
| v2.11.0-dev.4 | 根据目标吞吐反推全部通过时每窗最长可用时间，标明样本可支持的分位 | device-sizing.ts、DeviceSizing.tsx | custom sizing、budget guards |
| v2.11.0-dev.5 | 单独保存逐题计时，自动关闭保留失败原答的选项 | DeviceSizing.tsx、DeviceGoalPanel.tsx | custom sizing，确认 keepAnswers 关闭 |

## 解释已有结果

| 开发版本 | 可用行为 | 实现 | 验证 |
|---|---|---|---|
| v2.12.0-dev.1 | 从配方重建全部计划请求，区分完整窗口与中断窗口 | device-insights.ts、DeviceInsights.tsx | planned requests |
| v2.12.0-dev.2 | 分列尚未开窗和已开窗未派发的请求，防止漏计 | device-insights.ts、DeviceInsights.tsx | planned requests，80 项未开窗 |
| v2.12.0-dev.3 | 将派发失败、所有错答、正确迟到、按时答对分开，逐项相加可还原总数 | device-insights.ts、DeviceInsights.tsx | planned requests，合计 96 |
| v2.12.0-dev.4 | 对照已经消耗的时间与硬上限，计算从预热重新开始的完整调用量 | device-insights.ts、DeviceInsights.tsx | planned requests，重启至多 97 次 |
| v2.12.0-dev.5 | 生成同语言、同计时方式的最小串行检查，压力异常或制品不符时隐藏 | device-insights.ts、DeviceInsights.tsx | small recovery probe，2、3、5 次含预热 |
| v2.13.0-dev.1 | 按各档总用时计算有效吞吐，未达到预定负载或缺窗时跳过该档 | device-insights.ts、DeviceInsights.tsx | scaling uses |
| v2.13.0-dev.2 | 量化相邻档位的每分钟增减，跳档不插值 | device-insights.ts、DeviceInsights.tsx | scaling uses，缺 2 档时不给 4 档增量 |
| v2.13.0-dev.3 | 以串行为基准计算吞吐倍数和每路效率，零基准保留空值 | device-insights.ts、DeviceInsights.tsx | zero goodput |
| v2.13.0-dev.4 | 分列最慢窗口的整题和首字 P50 倍数，首字要求相同来源 | device-insights.ts、DeviceInsights.tsx | scaling uses，混合时钟与旧格式 |
| v2.13.0-dev.5 | 对照最低单窗吞吐和最慢 P50、P95、P99，各分位独立处理缺失 | device-insights.ts、DeviceInsights.tsx | scaling uses，稀疏分位留空 |
| v2.14.0-dev.1 | 按原始题号还原连续窗口的结果序列，缺少逐题标记时不推算 | device-insights.ts、DeviceInsights.tsx | same task order |
| v2.14.0-dev.2 | 按档位筛出结果不稳定的题，识别反复变化的错误类型 | device-insights.ts、DeviceInsights.tsx | same task order，第 8 题 |
| v2.14.0-dev.3 | 分别查找从未按时答对、答错、正确迟到的题 | device-insights.ts、DeviceInsights.tsx | same task order，第 3 题 |
| v2.14.0-dev.4 | 按题与串行结果核对通过轮数，分别检索退步和恢复 | device-insights.ts、DeviceInsights.tsx | 浏览器筛选退步，定位第 4 题 |
| v2.14.0-dev.5 | 按原题号和预期金额分批核对，每页六题，改变筛选回到第一页 | DeviceInsights.tsx、device-tasks.ts | 浏览器任务筛选与原始金额 |
| v2.15.0-dev.1 | 试算另一组最低吞吐、允许失误和可选首字目标，保持原始答卷及结论 | DeviceTargetReplay.tsx、device-insights.ts | independent target replay |
| v2.15.0-dev.2 | 标出相对原设定改变达标状态的具体窗口与方向 | DeviceTargetReplay.tsx、device-insights.ts | independent target replay，第 2 窗变化 |
| v2.15.0-dev.3 | 以最慢窗口反推整档能承受的最大整数吞吐要求 | DeviceTargetReplay.tsx、device-insights.ts | independent target replay，87 与 88 的边界 |
| v2.15.0-dev.4 | 根据最差未达标比例反算整数容差，超过可设范围时标出不可达 | DeviceTargetReplay.tsx、device-insights.ts | independent target replay，37.5% 向上取整 |
| v2.15.0-dev.5 | 推算首字上限，计时欠缺时区分未测和失败，可取消首字门槛再算 | DeviceTargetReplay.tsx、device-insights.ts | independent target replay，2 窗与 3 窗分母 |
| v2.16.0-dev.1 | 独立核算固定速率的计划、实际派发与队列拒绝 | device-insights.ts、DeviceInsights.tsx | arrival accounting，21 / 24 |
| v2.16.0-dev.2 | 显示曾经排队的任务量和最慢窗口的排队中位数 | device-insights.ts、DeviceInsights.tsx | arrival accounting，6 项与 12 ms |
| v2.16.0-dev.3 | 汇总排空耗时及其占比，缺测时保留空值 | device-insights.ts、DeviceInsights.tsx | arrival accounting，1,500 ms |
| v2.16.0-dev.4 | 同时列出按投递时长折算和包含排空的有效吞吐 | device-insights.ts、DeviceInsights.tsx | arrival accounting，分母 12 秒与 13.5 秒 |
| v2.16.0-dev.5 | 逐窗定位拒绝和排空，队列满时提示先降速，缺窗时停止整档推断 | DeviceInsights.tsx、device-insights.ts | arrival accounting，删除末窗 |

## 重复运行及对外反馈

| 开发版本 | 可用行为 | 实现 | 验证 |
|---|---|---|---|
| v2.17.0-dev.1 | 以 A 为基准批量读取最多八份摘要，单个无效或超限文件单独报告 | device-replication.ts、DeviceReplication.tsx | batch import |
| v2.17.0-dev.2 | 合并重复运行编号，隔离同一批内内容冲突的两份副本 | device-replication.ts、DeviceReplication.tsx | batch import，同编号不同耗时 |
| v2.17.0-dev.3 | 按题单、配方、模型目录、量化及引擎版本核对，按文件序号说明排除原因 | device-replication.ts、DeviceReplication.tsx | multi-run verification |
| v2.17.0-dev.4 | 对多次复核要求本机执行声明、压力读数正常、实到负载和一致的首字计时依据 | device-replication.ts、DeviceReplication.tsx | multi-run verification，区分传感器与计时器 |
| v2.17.0-dev.5 | 可限定直接复用 A 配方的完整复测，区分同参数重跑和直接来源 | device-replication.ts、DeviceReplication.tsx | multi-run verification，浏览器筛选 |
| v2.18.0-dev.1 | 计算所有合格运行的共同连续达标档位，预设目标不足时保留未确认 | device-replication.ts、DeviceReplication.tsx | replication exposes |
| v2.18.0-dev.2 | 至少三次可比运行时，逐次移除一个结果试算，并标出影响结论的编号 | device-replication.ts、DeviceReplication.tsx | replication exposes，去掉第 2 份后变化 |
| v2.18.0-dev.3 | 按固定档位显示多次测试的吞吐、最慢窗口分位与按时答对范围 | device-replication.ts、DeviceReplication.tsx | replication exposes |
| v2.18.0-dev.4 | 按题号交叉筛选全部运行、所有窗口都未通过的题 | device-replication.ts、DeviceReplication.tsx | replication exposes，第 3、4 题 |
| v2.18.0-dev.5 | 支持单项移除、取消读取和清空，更换主摘要时丢弃旧状态并阻止迟到结果回填 | DeviceCheckPanel.tsx、DeviceReplication.tsx、device-replication.ts | batch import，浏览器更换主摘要 |
| v2.19.0-dev.1 | 生成专用反馈摘要，仅输出预先列明的汇总字段，移除机器、时间和模型身份信息 | device-replication.ts、DeviceReplication.tsx | sharing defaults |
| v2.19.0-dev.2 | 可独立授权附上公开题类型、语言及接口，默认关闭 | device-replication.ts、DeviceReplication.tsx | sharing defaults，四种选项组合 |
| v2.19.0-dev.3 | 可选加入吞吐、尾部延迟与定时档速率，状态不完整时保留空值 | device-replication.ts、DeviceReplication.tsx | sharing defaults |
| v2.19.0-dev.4 | 提供逐字段预览和复制，剪贴板不可用时选中文本供手动复制 | DeviceReplication.tsx | 浏览器核对预览序列化，模拟禁止复制后检查全文选区 |
| v2.19.0-dev.5 | 下载单独的观察文件，原始运行导入拒绝这种脱敏副本，避免当作独立证据 | DeviceReplication.tsx、device-replication.ts | 浏览器下载后核对 JSON，sharing defaults 验证不可复导 |

每个档位分别展示单次运行的按时答对范围和所有可对照运行的合计。缺少逐题记录时保留未确认状态，未通过核对的文件不计入合计。

## 使用边界

- 单机、协议样例与独立用户的结果应分开记录。本次测试未验证第二位操作者、其他硬件或用户复访。
- 多次复核比历史摘要单独回看要求更高。缺少压力记录、制品核对或目标所需计时依据的文件仍可回看。数字相同不能证明由独立的人在不同设备重复过。
- 正式的档位与原始时限不会被回放改写。定时投递以包含排空的耗时解释，在途数既不代表用户数，也不能直接代替并行解码能力。
- 反馈文件仍含负载、时限和数量。即使不含标识符也应检查后再分享。系统不会主动上传。
