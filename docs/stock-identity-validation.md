# 9.30.0-dev.5 · 本机验收记录 / Local validation

2026-12-29 · 基线 `b3dc11d` · Apple M1 Max 32 GiB · Node 22.22.2
[使用方法](./stock-identity.md) · [本轮计划与接续位置](./next-stock-identity.md) · [原始回放报告](../examples/stock-replay/README.md)

本机源码集成沿用 9.x。新入口和命令行参数均为增量功能，原成绩与补测文件的读取协议不变。旧客户端不要使用新增参数。未更改公开发行、候选包或分发条件。

## 已验证的范围

| 范围 | 可观察的结果 | 证据 |
|---|---|---|
| 初次打开 | `#inventory` 直达原文件控件。点击、键盘、再次进入均可用，不隐式打开文件或执行任务。修饰过的片段不触发入口。保留已加载报告、草稿和单答卷结果。 | [入口测试](../tests/inventory-entry.browser.ts) |
| 9.30 第 1–5 项来源检查 | 同名保留 A、B 两侧，分列目录、驻留和响应摘要。不同版本或量化可定位。两边都没有的值计为未知。差异摘要和计数导出不含输入标识与指纹。 | [数据检查](../tests/stock-identity.test.ts) · [界面与导出](../tests/stock-identity.browser.ts) |
| Ollama 检查 | 仅完整摘要进入附档。目录与驻留冲突、服务声明远端或执行期间发生变化会中止。兼容接口未提供响应摘要时记录未知。末题后的变化同样拦截。 | [回环夹具](../tests/inventory-identity-cli.test.ts)及下方两次本机请求 |
| 关联与重选 | 初测、补测分别按原始字节关联。只改变换行也要重新核对。同一份内容重新导入只占一条记录。切换补测、错绑或冲突时不显示合并试算，计数导出中 `after` 为空。 | [浏览器验证](../tests/stock-identity.browser.ts) |
| 可访问性 | 简中、繁中、英文、日文、韩文在 Chromium 和 WebKit 通过。配置面板五语均测 320 CSS px、明暗配色、键盘跳转与返回、自动无障碍检查。修正初版隐藏上传输入造成的 9 px 横向溢出。 | 自动检查和焦点断言，未做独立读屏验收 |

## 本机实测与夹具的区别

- 仅使用已经运行的本机 Ollama 0.31.1、`qwen3.5:0.8b` Q8_0。库存第 1 题，JSON Schema，两次单侧串行请求，均收到可解析的完整答复。两次均核对到目录与驻留摘要一致，加载窗口 32,768，回包均未提供完整制品摘要。记录耗时 6,837 ms 和 1,396 ms。未核定冷热启动，样本量不足以推断稳定性、准确率或性能差异。
- 两次调用使用同一侧的实际客户端路径。没有生成假想的另一侧、补测报告或换模记录。LM Studio 服务未运行，目录查询超时终止。未启动或更改其模型。没有实测 vLLM。
- 双端测试通过本机回环夹具构造变更。五语界面导入的是 12 月 28 日保留的原始答卷和人工构造的配置附档。历史答卷本身不提供这些新字段。

## 回归结果

| 检查 | 结果 |
|---|---|
| 生产构建、版本一致性、架构预算、持久化约束、密钥扫描、ESLint、完整 TypeScript | 通过。实验页的内部版本常量已与源码标识同步。 |
| `npm test` | 共 2,087 项，通过 2,085，失败 0，跳过 2。隔离副本无 `.env` 和 `.dockerignore`，对应两项条件检查跳过。 |
| 新入口与配置检查 | Chromium 3/3，WebKit 3/3 |
| 首次选型、二次换模、旧错复测和库存流程 | Chromium 17/17。包含中断、清单、补测、重复导入、分享和取消恢复。 |

生产服务只监听本机回环。启动后可按下列命令复核。设置 `BENCHMARK_BROWSER_BASE_URL` 指向本机服务，默认页面端口 3011。

```sh
node --import tsx --test tests/inventory*.test.ts tests/stock-*.test.ts
node --import tsx --test --test-concurrency=1 tests/inventory-entry.browser.ts tests/stock-identity.browser.ts
CONTINUITY_WEBKIT=1 node --import tsx --test --test-concurrency=1 tests/inventory-entry.browser.ts tests/stock-identity.browser.ts
node --import tsx --test --test-concurrency=1 tests/upgrade-starter.browser.ts tests/switch-cycle.browser.ts tests/retest-review.browser.ts tests/inventory.browser.ts tests/stock-attempts.browser.ts tests/stock-recovery.browser.ts tests/stock-repeat.browser.ts
```

## 下一步

从 `9.31.0-dev.1` 的实机兼容复核开始，优先核对新生成的双侧初测与补测附档。缺少第二个本地服务时，保留实测缺口并推进 `9.32.0-dev.1` 的 LM Studio 实例选择。复用当前目录适配器，区分模型键与具体实例，多个实例时不静默猜选。

9.30–9.39 的 50 项计划尚未全部完成。跨独立报告复核、模板与采样差异、重测范围、跨轮稳定性、复用和独立验收见[分项计划](./next-stock-identity.md)。外部设备与至少五位真实用户的换模机会仍待验证，不计算主动复用率。

### English summary

This local preview adds a direct route to inventory reports and optional model metadata for original and retry files. A mismatch prevents a combined score. Two actual Ollama calls reported matching installed and resident artifacts but no response-level digest. Cross-service failures used loopback fixtures. The original answers came from an earlier run and the browser tests supplied synthetic metadata. The local suite passed 2,085 checks with two environment skips. Chromium and WebKit each passed three new browser tests, plus 17 Chromium workflow regressions. Independent return visits, other machines and new real paired runs remain open.
