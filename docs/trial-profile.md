# 选择一个本机模型试跑 / Choose a local model

在「设备与并发测试」选好题目语言，再读取本机目录，选择模型和等待上限。核对模型、量化与服务版本后确认执行。先预热一次，再串行跑四道公开金额题。单题仍以 5 秒内答对为目标。延长等待有助于观察加载情况，不能用来放宽达标标准。一次四题无法判断持续容量或尾延迟。

服务只应绑定本机回环地址。运行前设置 `FIRST_LLM_WEB_HOST=127.0.0.1`、`FIRST_LLM_DEVICE_CHECK=1`，用同一台机器的 `http://127.0.0.1:3011/benchmarks/device-check` 访问默认端口。关闭此开关仍可离线导入。服务端从 `127.0.0.1:11434` 读目录，不安装、下载或卸载模型。试跑前确认 Ollama 及模型确实由本机提供，且可用内存足够。文件体积不等于推理内存。目录检查不能证明计算位置。

## 从旧网页客户端迁移

Upgrade the server and local web client together. Protocol 2 requires an explicit selection before preparation. Existing CLI flags and offline receipt readers stay available. Use a single local server process. In-memory selections expire after restart. Never retry generation automatically after a network failure.

所有操作均为空体、无查询参数的同源 `POST /api/benchmarks/device-check`。沿用原有操作者和同源校验，发送 `x-studio-lab: device-check`、`x-device-protocol: 2`，并通过 `x-device-action` 依次操作。

1. `available` 返回 `enabled` 和 `protocol`。仅协议为 2 时启用新客户端。旧调用进入准备阶段会收到 409，刷新页面并重选。
2. `catalog` 返回量化、文件大小、名称和限时选项 ID。请勿将目录、选项或票据写入 URL 或共享日志。
3. `prepare` 携带 `x-device-choice`、`x-device-language`（zh、en、ja）和 `x-device-profile`（short、extended）。服务返回一次性票据、版本和有效期。
4. 人工确认后 `start` 携带 `x-device-ticket` 和 `x-device-confirm: local-ollama`。若模型或运行时变化，重新读取目录。收到 412 时先复查内存压力。
5. `stop` 携带 `x-device-ticket` 作废票据或请求中止。确认收到取消请求无法证明推理进程已经退出，先核对实际服务状态。

## 实现与复核

[协议](../features/benchmark/device-launch.ts) · [本机目录](../features/benchmark/trial-catalog.ts) · [约束](../features/benchmark/trial-profile.ts) · [试跑界面](../features/benchmark/DeviceLaunch.tsx) · [服务测试](../tests/trial-profile.test.ts) · [浏览器测试](../tests/trial-profile.browser.ts)

| 开发标识 | 行为 | 验收 |
|---|---|---|
| v5.0.0-dev.1 | 版本协商 | 探测返回协议号，缺版本的旧准备请求被阻止 |
| v5.0.0-dev.2 | 绑定选择 | 缺选项、语言或预算时不核发票据，不允许直接指定外部地址 |
| v5.0.0-dev.3 | 限时选项 | 选项两分钟后失效，准备期间再次检查有效期 |
| v5.0.0-dev.4 | 一次确认 | 票据 45 秒内有效，已消费的票据不能再次启动 |
| v5.0.0-dev.5 | 互斥与取消 | 同进程只允许一次试跑，目录读取期间若已有任务启动则报忙 |
| v5.1.0-dev.1 | 主动取目录 | 打开页面只探测功能开关，用户操作后才读取模型列表 |
| v5.1.0-dev.2 | 排除云端 | 不列出有远程标记或带 cloud 标签的候选 |
| v5.1.0-dev.3 | 消除同名 | 大小写冲突、名称与标签不一致时拒绝歧义项 |
| v5.1.0-dev.4 | 识别文件 | 选择前可见量化与体积，缺少可靠信息的候选排除 |
| v5.1.0-dev.5 | 最小披露 | 选项中没有路径、摘要或原始服务响应，后续请求使用短期 ID |
| v5.2.0-dev.1 | 服务版本 | 读取目录时记录版本，核验时若有变化要求重新选择 |
| v5.2.0-dev.2 | 生成能力 | 核实文本生成能力，拒绝嵌入专用模型、错误对象和矛盾身份 |
| v5.2.0-dev.3 | 启动前复核 | 从预检到确认之间替换模型或量化时不继续 |
| v5.2.0-dev.4 | 派发前复核 | 传入所选制品摘要、量化和版本，由执行器再校验 |
| v5.2.0-dev.5 | 核对结果 | 回传时验证身份与配方，保留中止且身份未知的诊断，不宣称验证成功 |
| v5.3.0-dev.1 | 两种等待 | 短测单次 20 秒、总计 45 秒，慢启动单次 60 秒、总计 100 秒 |
| v5.3.0-dev.2 | 保留题目语言 | 中英日三套题独立于五种界面语言，切换后重新核对 |
| v5.3.0-dev.3 | 明示范围 | 一次预热、一窗四题，单并发，公开任务不带入私人问题 |
| v5.3.0-dev.4 | 运行保护 | 内存读数异常或警告时拒绝启动，运行时保留同等保护 |
| v5.3.0-dev.5 | 人工重试 | 中止后不自动再试，网络不确定时先查看服务状态 |
| v5.4.0-dev.1 | 刷新 | 刷新目录清空旧选择，撤销已准备的票据 |
| v5.4.0-dev.2 | 超时 | 区分选项过期和网络超时，不沿用过期票据 |
| v5.4.0-dev.3 | 迟到响应 | 取消后的旧结果不能替换当前记录 |
| v5.4.0-dev.4 | 复核后再运行 | 获得票据后仍需勾选确认，执行时禁止并行导入 |
| v5.4.0-dev.5 | 五语键盘操作 | 从列表到确认均可用键盘完成，检查窄屏和深色模式 |
