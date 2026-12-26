# 邀请你用自己的设备复测 / Test on your own hardware

在你的电脑上，两份收据同时交给小模型，等多久能拿到正确答案？我们想找出设备、系统和推理环境带来的真实差异。即使只走到启动失败，也欢迎告诉我们卡在哪一步。

**[提交复测或改进建议](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/new?template=device-feedback.yml)**。也可在你所在代码平台的项目反馈区直接贴下方格式。反馈会公开，发送前请自行检查隐私。

**只想复测一条旧错？** 可以跳过负载测试，使用[四条会议通知](../examples/model-switch/README.md)。反馈时区分首次尝试、实际换模和应邀演练。[复测与署名](./community-testing.md)

## 选一条最适合你的路径

- Apple Silicon 用户可试不同代际 MacBook Air / Pro、Mac mini、Mac Studio、不同统一内存、供电与外置盘。可以只测命令行，也可以测试完整工作台。
- Windows、Linux、Intel Mac、WSL 与容器用户可先试独立命令行。欢迎 CPU、NVIDIA、AMD 等配置反馈。请注明模型实际运行在哪里。跨系统命令行目前征集验证中，完整桌面版的支持范围另算。
- 已有大内存设备的用户可以选择能安全运行的 20–39B MoE 或同基座两份量化。记录完整型号、激活参数、量化、上下文、引擎和是否截断。先测一项，资源不足时停止，不必下载新权重。

## 只用已有本机服务

从同一个源码版本取得 [local-device-check.mjs](../scripts/local-device-check.mjs)。脚本只依赖 Node.js 22 的标准库。在仓库根目录运行以下命令。单独下载脚本时，把命令中的 scripts/local-device-check.mjs 换成本地文件名。无需安装完整工作台。请使用自己已经安装的模型和可信本地服务，服务自身的上游转发与计费配置由你控制。

**Ollama 简短自测**。替换模型名称。脚本先预热一次，每档四个请求，累计十二个计时请求。

```sh
node scripts/local-device-check.mjs --model qwen3:0.6b --out summary.json
```

**复跑本次 96 项实测**。先确认本地推理，模型名和端口按实际情况修改。每次使用尚不存在的输出文件名。Ctrl+C 可以中止，失败保留原因。

```sh
node scripts/local-device-check.mjs --model qwen3:0.6b --levels 1,2,4 --requests 8 --windows 3 --rate 2 --local-execution --out summary-96.json
```

**对照两次运行**。在同一台或两台机器上各运行一次。只有确认本机执行时才加 `--local-execution`。每次换一个输出文件名。请使用与本机目录完全一致的模型名。此处每次 36 个计时请求。

```sh
node scripts/local-device-check.mjs --model qwen3:0.6b --levels 1,2,4 --requests 4 --windows 3 --local-execution --verify-artifact --out run-a.json
```

选用 `--verify-artifact` 时，脚本在测试前后读取本机 Ollama 的 `/api/tags` 和 `/api/version`。它只保留目标模型的制品摘要、量化和引擎版本，不记录目录清单。请检查这些字段是否适合公开。模型名经过哈希仍可能被猜出，敏感场景请只描述现象。进入自测页，依次选「导入自测摘要」「导入第二份对照」。重复文件不计新运行，旧摘要仍可单看。目录信息无法证明实际执行位置或硬件性能。请另注明实际系统版本，摘要中的 release 是内核版本。

**自己定通过条件**。先在「评测 → 设备与并发自测」生成命令，或使用下方示例。确认模型在当前机器执行后再加上本机声明。每次使用新文件名，第二轮把 goals-a.json 改为 goals-b.json。设备内存有限或模型较大时，先用 `--levels 1`，两轮保持相同设置。

```sh
node scripts/local-device-check.mjs --model qwen3:0.6b --levels 1,2,4 --requests 8 --windows 3 --deadline-ms 5000 --min-goodput 80 --max-miss-pct 0 --first-p50-ms 250 --local-execution --verify-artifact --out goals-a.json
```

每个窗口都要达到每分钟至少 80 项、5 秒内全部答对、首个可见文字 P50 不超过 250 ms。只关注完整答复可省略 `--first-p50-ms`。不要事后编辑摘要里的目标。选用自己的阈值时，两份文件的全部配方参数须保持一致。请在反馈中注明目标、首次未达标的档位和窗口，以及你希望优化的地方。[看两次实测的完整示例](./development-updates-2026-12-13-followup.md)

**本机 OpenAI 兼容服务**。指向正在监听的本机端口，使用服务实际返回的模型 ID。下例从单请求起步。服务返回的是整段答案或模拟流时加上 --timing buffered。

```sh
node scripts/local-device-check.mjs --api openai --base http://127.0.0.1:1234/v1 --model MODEL_ID --levels 1 --requests 4 --out local-openai.json
```

本版仅连接回环地址，不接收密钥，不跟随重定向，不会自动提交结果。容器、端口转发或执行位置不确定时，省略 --local-execution。部分模型可能拒绝关闭思考、返回别名或不支持流式接口，欢迎报告具体失败步骤。需要鉴权的服务请保持原有保护设置。

完整工作台可从 **评测 → 设备与并发自测** 打开 `/benchmarks/device-check`，在浏览器内导入摘要。也可以先看[开发机的公开样例](./assets/local-check-2026-12-13/ollama-summary.json)。回放摘要本身不产生推理。本测试只覆盖短金额 JSON 抽取，负载档代表在途请求上限。每分钟达标量由短窗口折算，不能推断长期容量、同时在线人数或模型综合能力。

## 欢迎回报以下内容

```text
代码版本 / commit、测试日期
执行机芯片、内存、系统、Node、引擎及版本
是否使用容器、独立 GPU、外置盘、转发或其他后端
模型、量化与上下文（可用匿名代号）
配方摘要、在途档、每窗请求数、窗口数和时限
实际结果、最早失败步骤、预期结果
建议如何改进、如何确认问题解决
若被采纳，希望使用的公开署名（可留空）
```

**只分享你愿意公开的信息。** 默认摘要包含硬件、系统、时间、随机运行号和模型名哈希。哈希可能被猜出原模型名。可仅提交上面几行文字。不要上传私有复跑包、完整日志、账号、原答、密钥、服务地址、目录、主机名或设备序列号。

| 层级 | 会记录什么 | 结论范围 |
|---|---|---|
| L1 协议验证 | 模拟请求、缺字段、取消和出错路径 | 确认程序如何处理这些条件 |
| L2 开发机实测 | 维护者在指定机器上新生成并记录结果 | 仅限该配置 |
| L3 用户设备自测 | 用户在自己的设备产生新运行并声明实际环境 | 仅限这次自报的设备、模型与引擎 |
| L4 独立复现 | 另一位操作者对指定修订、相同制品与冻结配方进行复跑，维护者核对差异 | 确认该测试在注明条件下能否复现 |

维护者按复现步骤和可核实结果人工复核。导入文件、相同芯片名称或一份截图都不会自动提升支持等级。失败也有价值。

## 共同贡献者

复现问题、优化建议、设备测试、文档与代码都可以成为贡献。建议被采纳、有对应修改或已确认的验证记录后，我们会按本人意愿在[项目贡献者名单](../CONTRIBUTORS.md)中注明公开昵称、贡献内容和对应链接。无需先写 PR。留空不额外署名，可要求更正或撤下署名。项目署名不授予仓库写权限，各平台自动生成的贡献统计由平台决定。

**English** · Run the standalone Node 22 script with an existing local model. Report the revision, hardware, runtime, workload, failure or observed result and a proposed improvement through the [feedback form](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/new?template=device-feedback.yml). Never post private data. Accepted suggestions and verified reproductions qualify for opt-in project credit, including non-code contributions.
