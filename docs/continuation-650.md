# 从真实提问开始选型 · 5.14.0-dev.5

这是合并验证的源码预览。从 4.19.0-dev.5 往后，前 100 项覆盖重跑和启动，扩展 50 项覆盖从日常对话选题。下表中的 dev 号定位改动和复核方法，未逐项发行或分别构建。开发标识、公开版本、桌面安装包和用户验收分别记录。

## 先做一次完整操作

1. 在新建评测的「任务与预算」里打开本地对话选题，先用示例。检查单条追问，选择可独立作答的问题。先核对草稿，再补充答题要求或判分标准。请勿将私人原文直接提交给未经许可的服务。
2. 选择已验证可用的本地目标。若只想检查模型能否启动，在设备页另行试跑公开金额题。等待超时时展开启动诊断，区分加载慢、正式请求超时与内存保护。
3. 回到原题单，复测同一组问题。打开报告定位同一侧出现不同判分的题，查看原答和参数，选出值得下次重跑的旧错。复用的历史答卷不会增加独立尝试次数。
4. 只想请别人帮助定位时，先预览计数，确认后导出。不要附上原始聊天文件。计数无法核实对方身份或硬件。

## 逐项复核

| 开发范围 | 项数 | 用户可检查的变化 |
|---|---:|---|
| 4.20–4.24、4.29 首项 | 26 | [生成参数和示例](./sampling-review.md) |
| 4.25–4.26、4.28 | 15 | [定位翻转题、保存后续复测、撤销](./stability-review.md) |
| 4.27 | 5 | [单并发对照](./concurrency-control.md) |
| 4.29 余项 | 4 | [复访原答与计数交接](./reproducibility-tasks.md) |
| 4.30–4.34 | 25 | [启动诊断和预算试算](./startup-check.md) |
| 5.0–5.4 | 25 | [模型选择及网页客户端迁移](./trial-profile.md) |
| 5.5–5.9 | 25 | [读取聊天导出并保留来源分组](./conversation-input.md) |
| 5.10–5.14 | 25 | [筛选、遮盖和交给题单编辑器](./conversation-view.md) |

[重复性研究](./next-reproducibility.md) · [启动与加载研究](./next-local-trial.md) · [会话和隐私研究](./next-conversation.md)

后续研究见[私题与比较前提](./next-private-context.md)。候选计划不计入本轮。

## 如何验证

Node 22 环境下运行 `npm test`、`npm run lint`、`npm run typecheck`、`npm run validate:release-truth` 及 `npm run build`。用隔离数据目录启动本机服务，设置 `BENCHMARK_BROWSER_BASE_URL` 指向该服务，运行 `npm run test:analysis-ui`。在已安装两套浏览器的环境中，还可用以下命令复查新增面板。

```bash
CONTINUITY_WEBKIT=1 node_modules/.bin/tsx --test --test-concurrency=2 \
  tests/{sampling-review,stability-review,concurrency-control,startup-check,trial-profile,conversation-view}.browser.ts
```

浏览器自动化使用可控样例检验交互。协议模拟、浏览器间交接和单台机器的实测均不能替代另一位用户的复现。独立设备、至少五次真实换模机会、实际复访率、原生读屏和大模型持续负载仍单独验收。对话文件仅支持列明的数据形状，遮盖与风险提示不能保证完整脱敏。
