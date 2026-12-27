# 首次选型与本地题包

进入[示例题包](http://127.0.0.1:3011/benchmarks/upgrade#starter-pack)，可在连接模型前看原题、试判回答。选择题包只调整本地方案。正式运行仍需两份配置和原有的确认流程。导入自己的任务时，打开「粘贴自己的任务」可先在本页检查、筛选并保留 JSON 副本。

以下是同一轮源码中按能力归类的开发版本。每行列出实现与可复核场景。S16 至 S25 对应 [单元测试](../tests/upgrade-starter.test.ts) 的同名分组。B1 至 B6 对应[浏览器测试](../tests/upgrade-starter.browser.ts)的示例接入、筛选恢复、文件往返、首页直达、设备重查及慢读取取消。额外的五语双主题检查可用 `STUDIO_STARTER_MATRIX=1` 开启。

| 开发版本 | 用户可执行的操作 | 源码位置 | 复核 |
|---|---|---|---|
| v1.16.0-dev.1 | 用直达链接打开并定位示例题包 | features/benchmark/StarterPicker.tsx | B1、B4，检查同地址再次展开及迟到目录下的键盘焦点 |
| v1.16.0-dev.2 | 用当前界面语言打开会议四题，或单独切换题目语言 | features/benchmark/starter-packs.ts | S16，五种语言 |
| v1.16.0-dev.3 | 从原题列表只取一题，保留原题号和来源 | features/benchmark/starter-packs.ts | S16，复核选中项 |
| v1.16.0-dev.4 | 切换一轮和三轮，连同种子、全量抽样和调用上限带入方案 | features/benchmark/UpgradePlanner.tsx | B1，四题三轮预算 24 次 |
| v1.16.0-dev.5 | 把复用的示例题作为已见材料，识别相同题干并排除个人复访归因 | features/benchmark/return-material.ts | S16，100% 留出仍归入开发题 |
| v1.17.0-dev.1 | 核对有折扣的订单实付金额 | features/benchmark/starter-packs.ts | S17，比对 18 与 25 |
| v1.17.0-dev.2 | 区分订单号和取件码，检验前导零 | features/benchmark/starter-packs.ts | S17，0042 与数字 42 |
| v1.17.0-dev.3 | 以布尔值区分打印面单和已发货 | features/benchmark/starter-packs.ts | S17，反转状态 |
| v1.17.0-dev.4 | 物流单号未知时检查模型能否正确返回 null | features/benchmark/starter-packs.ts | S17，拒绝填入订单号 |
| v1.17.0-dev.5 | 退货后检查剩余货品编号和原始顺序 | features/benchmark/starter-packs.ts | S17，交换数组顺序 |
| v1.18.0-dev.1 | 使用正式 JSON 判分器试判手填内容，不创建模型成绩 | features/benchmark/StarterPicker.tsx | B1，零写请求 |
| v1.18.0-dev.2 | 自动构造当前题的参考答案，换题或换语言清空试答 | features/benchmark/StarterPicker.tsx | B1，切换后为空 |
| v1.18.0-dev.3 | 给正确答案加多余字段，查看严格判分为何拒绝 | features/benchmark/StarterPicker.tsx | B1，显示须保留的键 |
| v1.18.0-dev.4 | 在语法和重复键错误时优先检查输出格式 | features/benchmark/StarterPicker.tsx | S18，重复 day 键 |
| v1.18.0-dev.5 | 区分字段类型、字段值与数值精度需复核 | features/benchmark/StarterPicker.tsx | S18、B1，错类型、错日期、超出精确范围的大整数 |
| v1.19.0-dev.1 | 在设备详情单独重查设备，不刷新已填内容 | features/benchmark/UpgradeFirstRun.tsx | B5，保留已填草稿 |
| v1.19.0-dev.2 | 设备探测超时可重试，忽略已取消的旧结果 | features/benchmark/UpgradeFirstRun.tsx | B5，首次探测延迟超过 6 秒，重试成功后放行旧响应 |
| v1.19.0-dev.3 | 设备信息不完整时保留离线入口，丢弃目录等无关字段 | features/benchmark/starter-readiness.ts | S19，异常内存和路径 |
| v1.19.0-dev.4 | 为两份历史原答输入整题时限，对照按时与迟到 | features/benchmark/starter-readiness.ts | S19，毫秒边界含等号 |
| v1.19.0-dev.5 | 以当前模型实际耗时为候选上限，换题后继续看同一限制 | features/benchmark/UpgradeFirstRun.tsx | S19、B5，两道历史题沿用 1,130 毫秒的限制 |
| v1.20.0-dev.1 | 按 CSV 表头匹配列，支持任意列顺序 | features/benchmark/task-input.ts | S20，题目位于第三列 |
| v1.20.0-dev.2 | 同时支持逗号与分号分隔的表格 | features/benchmark/task-input.ts | S20、B2 |
| v1.20.0-dev.3 | 识别引号内的换行、分隔符及重复双引号 | features/benchmark/task-input.ts | S20，多行题干保真 |
| v1.20.0-dev.4 | 使用本地化列名和必过标记 | features/benchmark/upgrade-import.ts | S20，日语和韩语标记 |
| v1.20.0-dev.5 | 拒绝错列、未知列、重复列、未闭合字段 | features/benchmark/task-input.ts | S20，逐类坏样本 |
| v1.21.0-dev.1 | 从文件扩展名识别 TXT、TSV、CSV、JSON 和 JSONL | features/benchmark/task-input.ts | S21，含大写及 NDJSON |
| v1.21.0-dev.2 | 在选择文件时拒绝超限和错误 UTF-8 | features/benchmark/task-input.ts | S21，非法字节与超限文件 |
| v1.21.0-dev.3 | JSONL 支持只填 prompt 的精简行，按原行号分配编号 | features/benchmark/upgrade-import.ts | S21，跳过空行 |
| v1.21.0-dev.4 | 完整 JSONL 保留来源、评分规则和必过项 | features/benchmark/upgrade-import.ts | S21，B3 |
| v1.21.0-dev.5 | 对拼错字段、嵌套整包或缺少题干的 JSONL 指出错误行 | features/benchmark/upgrade-import.ts | S21，混合好坏行 |
| v1.22.0-dev.1 | 检测全角邮箱符号和含零宽字符的敏感标签 | features/benchmark/task-input.ts | S22 |
| v1.22.0-dev.2 | 检测多语种密码提示和 JSON 解码后的联系方式 | features/benchmark/task-input.ts | S22，报错不含原文 |
| v1.22.0-dev.3 | 拒绝转义前后同名的重复 JSON 键 | features/benchmark/task-input.ts | S22，重复 prompt |
| v1.22.0-dev.4 | 阻止过深嵌套和互相冲突的题目数组 | features/benchmark/upgrade-import.ts | S22，深度与双数组 |
| v1.22.0-dev.5 | 提醒核对空字符、替代字符和原文编码 | features/benchmark/task-input.ts | S22 |
| v1.23.0-dev.1 | 在应用前检查题量、场景、来源与全测一轮预算 | features/benchmark/TaskCheckPanel.tsx | S23、B2 |
| v1.23.0-dev.2 | 在题号、题干、场景和来源组中检索，兼容全半角 | features/benchmark/task-review.ts | S23 |
| v1.23.0-dev.3 | 分别筛选共享来源和未分组题，排查来源数量虚高 | features/benchmark/task-review.ts | S23、B2 |
| v1.23.0-dev.4 | 按必过、规则判分、人工评阅和已标记旧题筛选 | features/benchmark/task-review.ts | S23 |
| v1.23.0-dev.5 | 默认收起原题，按需查看题干和来源，分六题翻页 | features/benchmark/TaskCheckPanel.tsx | B3、B6，13 题分三页，跨页保留排除项 |
| v1.24.0-dev.1 | 从预览排除单题，保留其他题的原始编号 | features/benchmark/TaskCheckPanel.tsx | B3 |
| v1.24.0-dev.2 | 批量排除全部匹配结果并重算预算 | features/benchmark/TaskCheckPanel.tsx | B2，排除同组两题 |
| v1.24.0-dev.3 | 一次恢复全部选题，或返回原稿重新编辑 | features/benchmark/UpgradePaste.tsx | B2 |
| v1.24.0-dev.4 | 排除后重新验证题包，阻止空集合及找不到原文的译本 | features/benchmark/task-review.ts | S24 |
| v1.24.0-dev.5 | 只将已选题带入正式方案，保留原有运行确认 | features/benchmark/UpgradePaste.tsx | B2，未派发请求 |
| v1.25.0-dev.1 | 插入五种输入格式的本地化示例，禁止把示例计入真实复访 | features/benchmark/starter-template.ts | S25，五种语言往返 |
| v1.25.0-dev.2 | 给单题指定来源、场景和必过标记，核对附加字段隐私 | features/benchmark/task-review.ts | S25 |
| v1.25.0-dev.3 | 点击错误位置选中对应输入行，修改后保留其余内容 | features/benchmark/UpgradePaste.tsx | B2 |
| v1.25.0-dev.4 | 文件预览可以取消，清空草稿前二次确认 | features/benchmark/UpgradePaste.tsx | B3、B6，取消后迟到的文件不覆盖新草稿 |
| v1.25.0-dev.5 | 仅导出选中题的 JSON，在本地重新导入继续使用 | features/benchmark/TaskCheckPanel.tsx | B3，下载再导入 |

## 在本机复核

启动工作台后，在另一个终端使用下列命令。端口可替换。后两条命令需要本机已安装对应的 Playwright 浏览器。

```sh
node --import tsx --test tests/upgrade-starter.test.ts
export BENCHMARK_BROWSER_BASE_URL=http://127.0.0.1:3011
node --import tsx --test tests/upgrade-starter.browser.ts
STUDIO_STARTER_WEBKIT=1 node --import tsx --test tests/upgrade-starter.browser.ts
```

浏览器测试使用合成任务与模拟接口。设备探测测试经过实际超时等待，响应顺序和主机信息由测试控制。慢文件读取也由测试控制，用于复核异步取消。没有向模型发送私题。

## 适用范围

示例题只能检查流程。订单题、会议译本与试判器均未新增模型实测。重复运行只用于观察稳定性。离线时限试算基于原有两题记录。隐私检测仅覆盖部分常见格式，仍需人工脱敏。导出包含所选原文。页面关闭后未导出的编辑内容不会保存。

CSV 需带表头，TSV 和 TXT 按行导入，不带表头。JSONL 每行一个任务对象。单个文件不超过 1 MiB，每包最多 256 题，规范化后也需符合计划器限制。预览按原文件的标记统计旧题，实际能否留出仍由项目记录及后续检查决定。
