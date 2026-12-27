# 复测前，先确认两次结果能否比较 / Can I compare these runs?

当前源码为 `4.19.0-dev.5`。下面的 150 个开发标识分属 30 条次版本线，合入同一份源码。每项都有行为和复核条件。只有集成版本参加完整构建，没有为中间步骤分别制作安装包、打标签或发布。已有发行包见[版本选择](../CHANGELOG.md#downloads)。

## 三条使用路径

1. **昨天的设备自测中途停了。** 在设备自测页导入原始报告，确认停止时已完成多少、还有多少在途、哪一段压力读数缺失。需要重试时先核对环境。缩小负载后得到的是新实验。复访时可自愿关联这次中止的直接重试。
2. **换模型后，服务返回成功却看不到可用答案。** 到换模评测页打开「检查最终答复」，先试样例。再对照两份脱敏后的响应。查看历史时从「逐轮复查」定位缺失的正文。交付状态不决定任务得分。
3. **模型标签没变，结果却变了。** 在模型管理中分别载入更新前后的同协议目录，检查摘要、量化、大小和实际载入的上下文。归档中的运行身份另行核对。目录只说明服务当时的声明，不能证明某个请求实际用了哪套权重。

## 逐项核对

| 批次 | 开发范围 | 行为及复核方法 | 条目 |
| --- | --- | --- | ---: |
| [中止与复访](./next-recovery.md) | 3.40、3.44–3.45、3.47 | [中止位置、冷热与两次运行](./recovery-review.md) | 20 |
| 同上 | 3.41、3.43 | [窗口压力和模型驻留](./recovery-sensors.md) | 10 |
| 同上 | 3.42、3.46 | [重新测压与负载调整](./recovery-recheck.md) | 10 |
| 同上 | 3.48–3.49 | [中止反馈、重试与复访](./recovery-visits.md) | 10 |
| [最终答复](./next-response.md) | 4.0 | [旧版兼容与迁移](./receipt-migration.md) | 5 |
| 同上 | 4.1–4.4 | [三类响应、流、正文和计数](./response-inspector.md) | 20 |
| 同上 | 4.5–4.6 | [单次检查与双侧对照](./response-view.md) | 10 |
| 同上 | 4.7–4.9 | [历史答卷与缺失题定位](./response-history.md) | 15 |
| [模型与配置](./next-identity.md) | 4.10–4.14 | [目录差异与证据限制](./identity-diff.md) | 25 |
| 同上 | 4.15–4.16 | [目录操作与隐私](./identity-view.md) | 10 |
| 同上 | 4.17–4.19 | [归档声明与运行记录](./identity-review.md) | 15 |

## 兼容性与回退 / Compatibility

3.x 的设备分享摘要与 4.x 的设备 CLI 原始收据是两套格式。CLI 的新默认值会导致旧版严格读取器拒绝导入，故采用 4.x。使用旧工具时指定 `--receipt-version 1`，或在新界面检查并下载旧格式副本。原始文件始终自行保留。降级后无法从副本恢复新字段。版本规则见[发布流程](./release-process.md)。

## 复验与证据范围

使用 Node.js 22，按[源码安装说明](../README.md#quick-start)准备依赖。在不含私人环境文件和运行记录的工作副本中执行：

```sh
npm run validate:release-truth
npm run lint
npm run typecheck
npm test
npm run build
```

启动本地生产服务后，设置 `BENCHMARK_BROWSER_BASE_URL` 为该服务地址并执行 `npm run test:analysis-ui`。本阶段新增的八套浏览器测试可通过以下方式单独复验。将环境变量 `CONTINUITY_WEBKIT` 设为 `1` 可复核 WebKit。

```sh
node_modules/.bin/tsx --test --test-concurrency=2 \
 tests/device-recovery.browser.ts tests/pressure-recheck.browser.ts \
 tests/stop-review.browser.ts tests/receipt-migration.browser.ts \
 tests/response-view.browser.ts tests/delivery-review.browser.ts \
 tests/catalog-view.browser.ts tests/identity-review.browser.ts
```

回环服务、合成文件及归档回放分别验证协议、交互和兼容。界面中的合成参与者不计入产品复访。只有确认独立性且至少有五次已确认机会才显示主动复用率。设备提供者、服务、验证规模和读屏体验要分别记录。单台开发机不能证明其他 Mac、Windows、Linux 或大型 MoE 的实际表现。
