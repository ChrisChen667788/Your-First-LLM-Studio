# 5.24.0-dev.6 · 首次安装与可信复测

[上一轮复盘](./version-retrospective.md) · [启动故障恢复](./desktop-startup-recovery.md)

本轮保留一个开发预览版本。目标是让用户能安装、能复查同一批私题，遇到结果不一致时能判断哪一步出了问题。源码、安装包自测和独立用户反馈分开记录。

## 使用时有哪些变化

- **首次启动**　复制安装后如遇短暂的服务未就绪，启动器继续等待。连续两次就绪才打开工作台。重试成功后仍能找回上一次失败阶段、退出码和等待时间。见[排查步骤](./desktop-startup-recovery.md)。
- **私题发送**　启用仅本机后，先核验两侧模型。运行中复查本侧制品，遇到文件被替换、缺失、代理目标或重定向即中止。大型模型初次核验可能需要额外读盘时间。见[支持范围](./private-scope.md)。
- **模型目录**　区分目录标签、手动选择的变体和服务实际加载的量化。只有兼容接口时，提示去哪里核实。五种界面的标签已比对，仍需母语用户解释自己看到的含义。
- **再次换模**　导入回访记录后，按文件序号逐份核实用户是否确实遇到下一次选择。显示有无前后两次运行的关联记录。修改批次需重新确认。主动回来、提醒后回来、有人协助和放弃使用分别统计。未遇到机会、失联和内部测试不计入机会。至少五位不同参与者各有一次已核实的机会，才显示主动复用率。用户自述和可关联复测记录仍分开报告。
- **跨机复现**　改动运行编号或硬件标签后再次导入同一观测，不再增加独立样本数。重复检查只能发现可识别的重复记录，不能证明设备或操作者彼此独立。
- **开放题评审**　同一道题改名后也要检测是否跨越校准集和留出集。排除重复票，按输入与输出语种、地区和判据拆分。对来源等权计算，避免同一来源占据多数。独立人评须另行收集。
- **LoRA 恢复**　修复 Node 与 Python 对小学习率的数字编码差异。两端对同一训练配方计算一致的摘要，实际改动参数仍会触发阻断。

## 历史缺口逐项复测

下面的文件均位于 [tests](../tests/)。版本列沿用原开发编号。一个测试可以复核同一用户流程中的多个条件，历史二进制包没有逐包重跑。

| 开发编号 | 新增或强化的断言 | 测试文件 |
|---|---|---|
| 2.24.0-dev.5 | 8题筛6题，多页切换、余量排序、恢复原始执行位置 | [context-planning.browser.ts](../tests/context-planning.browser.ts) |
| 2.25.0-dev.5 | 输出空间 255、32 可降额，31、1、0 无应用按钮 | [context-planning.browser.ts](../tests/context-planning.browser.ts) |
| 2.29.0-dev.2 | 下载真实 TSV，读回并再次下载，保留数字、问号、原始题号 | [context-planning.browser.ts](../tests/context-planning.browser.ts) |
| 2.29.0-dev.5 | 完整和不完整计数各下载 JSON，核对预览与完整字段白名单 | [context-planning.browser.ts](../tests/context-planning.browser.ts) |
| 3.11.0-dev.1 | 项目不变，父级或祖父级系列变化，在读取对应原答前停止 | [switch-trail.test.ts](../tests/switch-trail.test.ts) |
| 3.13.0-dev.3 | JSON 属性及规则字段顺序变化仍匹配，期望值变化则停止复用 | [retest-history.test.ts](../tests/retest-history.test.ts) |
| 3.16.0-dev.5 | 最慢100.2毫秒显示 ≤101，错误轮缺计时无上界 | [switch-trail.browser.ts](../tests/switch-trail.browser.ts) |
| 3.17.0-dev.4 | 三种优先级下并列项按风险、模式及原始题号排列，未知时长排后 | [switch-trail.test.ts](../tests/switch-trail.test.ts) |
| 3.17.0-dev.5 | 8题展开后仅筛1题，重置恢复首6题且隐藏原文 | [switch-trail.browser.ts](../tests/switch-trail.browser.ts) |
| 3.19.0-dev.5 | 实等12秒超时后手动重读，第一份迟到数据不替换新结果 | [switch-trail.browser.ts](../tests/switch-trail.browser.ts) |
| 3.26.0-dev.5 | 五语保留当前输入按钮及原值核验 | [tool-replay.browser.ts](../tests/tool-replay.browser.ts) |
| 3.28.0-dev.5 | 五语逐侧核对 Chat Completions、Ollama、SSE、NDJSON 标签及调用数、正文状态 | [tool-replay.browser.ts](../tests/tool-replay.browser.ts) |
| 3.38.0-dev.1 | 切换 32、64、32 tokens，核对两侧总等待的有效样本数同步变化，整窗筛选与分组不混用 | [device-cache.browser.ts](../tests/device-cache.browser.ts) |
| 3.39.0-dev.2 | 不同运行的明细被拒绝，旧明细、已选长度、筛选及分享预览保留。随后接受正确明细并重置 | [device-cache.browser.ts](../tests/device-cache.browser.ts) |
| 3.42.0-dev.3 | 模拟页面隐藏再恢复，收起再展开。底层在中止后仍返回旧压力读数时，界面不得覆盖新状态 | [pressure-recheck.browser.ts](../tests/pressure-recheck.browser.ts) |
| 3.46.0-dev.3 | 准备独立复测期间换另一份报告。旧读数迟到时，新报告保留其预算，不生成旧配方、确认或下载 | [pressure-recheck.browser.ts](../tests/pressure-recheck.browser.ts) |
| 4.6.0-dev.4 | 单侧结束原因缺失不分胜负，工具请求可用 Enter 打开检查面板，焦点移至摘要，输入和请求不携带原文 | [response-view.browser.ts](../tests/response-view.browser.ts) |
| 4.16.0-dev.3 | 区分目录量化、所选变体及未经核实的实际运行量化。兼容接口仅显示路径，五语提示查加载记录 | [catalog-view.browser.ts](../tests/catalog-view.browser.ts) |
| 5.3.0-dev.2 | 已确认的运行在中文、英文、日文间切换任务语言，旧票据必须被准确撤回。重新选择并确认，界面语种不变，零次推理启动 | [trial-profile.browser.ts](../tests/trial-profile.browser.ts) |

## 在自己的机器上复核

以下命令从源码仓库根目录运行，使用 Node 22 及项目依赖。请先确认机器和模型有足够空闲资源。联网代理和外部推理平台均不参与这些测试。

### 两个独立的网络对照

```sh
node_modules/.bin/tsx scripts/check-private-network.ts
.venv/bin/python scripts/check-private-daemon.py qwen3.5:0.8b
```

1. 第一个命令要求 macOS 上有正在运行的本机 Ollama 和一个不超过 2 GiB 的已安装模型。它给 Studio 测试进程设置本机代理陷阱，只开放到 11434 的回环连接。必须同时看到系统拒绝对照连接、代理请求为零、制品通过验证、合成题有答复。
2. 第二个命令需要 macOS、Python 3.11 以上和 Ollama CLI。替换为本机已有的 `模型名:标签`。脚本仅复制指定模型的清单与层文件，在临时目录启动隔离的 Ollama 和推理子进程，只允许本机 TCP 连接。它校验文件、服务报告的摘要和系统拒绝对照连接，再发送一道合成题。退出时清理临时服务与副本。外置盘复制可能额外需要一个模型的空间。
3. 两个测试分别验证客户端和临时服务。它们不会自动隔离日常使用的后台服务，也无法排除同机其他程序转发流量。受限批次仍要求可信的服务主机和运行环境。脚本未通过时，请勿据此宣称离线隔离已生效。

### 并发请求与答案质量

用服务实际加载的模型 ID 替换示例参数。只在自己的本机服务执行，默认端口依次为 1234、11434、8000。最后一项走兼容协议，执行前应独立确认服务身份。

```sh
node_modules/.bin/tsx scripts/measure-local-load.ts lm-studio MODEL_ID
node_modules/.bin/tsx scripts/measure-local-load.ts ollama MODEL_ID
node_modules/.bin/tsx scripts/measure-local-load.ts vllm MODEL_ID
```

每个服务先单独预热，再分别按 1 和 2 个在途请求跑同一组四道合成算术题。记录端到端耗时、首个输出时间、结束原因、成功数与纯数字严格匹配数。遇到请求失败时保留该组原计划总数并停止加压。浏览器与命令行中的并发数都不能证明推理引擎实际并行度。四题不足以估计尾延迟、持续吞吐或容量上限。

## 本次实测能够说明什么

开发机为 Apple M1 Max、32 GiB。以下是一次开发验证。未安装新版时，旧的公开发布物不会自动获得这些功能。

| 场景 | 结果 | 解释范围 |
|---|---|---|
| 启动故障注入 | 同一就绪探测依次返回 200、503、200、200，旧启动器第二次检查后退出，新版最终成功 | 已复现一种可导致首启失败的时序。历史现场缺日志，原事故原因不明 |
| 网络隔离 | 客户端和独立 Ollama 沙箱均收到系统拒绝，合成题均有答复。代理陷阱收到 0 个请求 | 本机分开的两次实验，未覆盖 MLX 服务端或其他主机 |
| LM Studio 0.4.9，Qwen3 0.6B MLX 6bit | 并发 1、2 各完成 4/4，严格匹配分别为 0/4、0/4 | 只记录匹配结果，无法从日志判断是格式问题还是算术错误 |
| Ollama，Qwen3.5 0.8B Q8_0 | 并发 1、2 各完成 4/4，严格匹配分别为 4/4、4/4 | 模型、量化、运行时和系统负载均不同，不能用这两组成绩排名 |
| 同基座 LoRA | Qwen3 0.6B MLX 6bit，16 条合成训练样本、2 条验证样本、16 步。挂载后，3 个独立留出来源各运行 3 个种子，严格匹配由 1/9 升至 8/9。卸载后各次原答及权重校验一致 | 7 次由无法解析变为结构合规。仅 2 对可比较字段值，未发现可归因的内容改善。判定保留基座，9 次运行不能算 9 个独立任务 |

## 待独立验收

- [招募帖 #19](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/19) 继续收集自然发生的第二次换模。当前没有已核实的真实机会，不能计算复用率。请勿在公开区粘贴私题、原答、回执文件或日志。
- 请另一位操作者在其他 Mac 上使用相同 SHA-256 的安装包复测。Windows、Linux 和 20B–35B MoE 单独记录，Mac 安装包不能用于证明其他平台可安装。按[设备反馈指南](./device-feedback.md)注明运行时与任务版本。
- vLLM 仅验证兼容接口的请求、失败中止和并发统计。需另接真实服务，固定同一制品、上下文、负载和任务再比较。独立母语评审、真实读屏与更大规模的 LoRA 留出复测同样待完成。
