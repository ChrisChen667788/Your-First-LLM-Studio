# First LLM Studio 中文贡献指南

想帮忙验证设备兼容性，可以直接看[跨设备复测步骤](./device-feedback.md)。安装失败也欢迎在 [#19](https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/19) 反馈。提交代码前请看[贡献规则](../CONTRIBUTING.md)。

第一次贡献可以从[四题示例](../examples/model-switch/README.md)开始。对照参考答案找出一条可以改进的规则，或在[问答区](https://github.com/ChrisChen667788/Your-First-LLM-Studio/discussions/categories/q-a)说明安装卡在哪一步。想参与多语或跨设备验证，请看[社区复测计划](./community-testing.md)。

## 1. 准备环境

在仓库根目录运行以下命令。使用 Node.js 22.x，最低 22.13。查看离线示例无需下载模型或配置密钥。

```bash
npm ci
npm run doctor:local
```

已有 `.env.local` 请保留。需要额外配置时，从 `.env.example` 复制所需字段。不要把本地配置、密钥、私有地址或模型路径提交进仓库。

## 2. 启动前端

```bash
npm run dev:local
```

打开[离线示例](http://127.0.0.1:3011/benchmarks/upgrade?example=1)，先读两份原答，再看判分理由。要运行自己的题目，请在「换模评测」点「连接本机推理服务」，参考[运行环境与适用范围](./benchmark-lane-comparison.md)。

| 路由 | 主要职责 |
| --- | --- |
| `/benchmarks/upgrade` | 导入题单、比较原答、复测旧错例 |
| `/benchmarks/device-check` | 核对并发、首字等待、超时和按时答对率 |
| `/benchmarks/upgrade/portable` | 恢复归档、核对原始记录 |
| `/agent` | 对话、工具调用与会话回放 |
| `/compare` | 并排查看多个模型的回答，保存对比设置 |
| `/fine-tune` | 管理数据、训练 LoRA、复测与导出适配器 |
| `/models` | 安装和校验模型 |
| `/benchmarks` | 运行评测、查看历史、基线和问题摘要 |
| `/retrieval` | 导入文档、检查权限与引用 |
| `/experiments` | 查看运行时间线、产物和关联记录 |
| `/workflows` | 工作流编辑、断点与执行状态 |
| `/release` | 版本计划、发布条件与待验证项 |
| `/admin` | 监控、配置与诊断 |

## 3. 可选的 MLX 网关

在 Apple Silicon Mac 上另开终端，使用 Python 3.12。

```bash
python3.12 -m venv .venv
source .venv/bin/activate
pip install -U pip mlx mlx-lm
python scripts/local_model_gateway_supervisor.py
```

本机服务尚未启动时，页面应提示不可用并说明如何恢复。

## 4. 开发与验证

先运行与改动相关的测试。例如，第一条命令只验证历史答卷。运行路由检查时请保持前端运行。

```bash
node --import tsx --test tests/upgrade-history-answers.test.ts
npm run typecheck:changed
npm run smoke:routes
```

修改 UI 时再运行：

```bash
npm run screenshots:release
npm run validate:screenshots
```

修改 Agent 演示流程时运行：

```bash
npm run video:release -- --flow agent-workbench
```

改变评测行为时，请附一条真实运行记录。远端服务、云端密钥管理、签名和高可用能力只能按已核实的范围说明。

### 界面改动

对照[界面验收清单](./interface-acceptance.md)，用相同数据、语言、外观和窗口宽度保留前后截图。首次运行请执行 `npx playwright install chromium`。启动工作台后，在另一终端运行 `npm run test:analysis-ui`。新增面板要补键盘路径和空态或失败恢复测试。分享截图只用合成记录，不能包含私题、令牌或本机路径。

## 5. 提交 PR

1. 从最新 `main` 创建功能分支。
2. 只修改与 issue 直接相关的边界。
3. 在 PR 中写清行为变化、验证命令和仍未覆盖的外部门槛。
4. UI 变化附高清截图；动态交互变化附 MP4 回执。
5. Benchmark 回归使用 `/benchmarks` 每条历史记录的 **Issue summary** 导出。

报告问题时写明复现步骤、预期和实际行为、系统、运行时、模型与上下文。公开前检查日志和截图，去掉私题、原答、用户目录和凭据。请勿上传私有复跑包。安全问题请按[安全说明](../SECURITY.md)私下报告。


## 提交前的专项检查

- 浏览器用例及其数据文件也要运行 `./node_modules/.bin/tsc --noEmit`，与 GitHub CI 使用同一配置。
- 首页、题包、发布说明和平台卡片按[页面检查步骤](./github-repository-setup-checklist.md#publishing-the-project-pages)核对。改动判分规则时说明旧报告是否能用原答重判，有哪些题需要重新调用。
- 仅分享自拟示例或脱敏摘要。保留完整原答、运行日志和本机路径，避免把它们提交到代码平台。
