# 初测与补测用的是同一份模型吗？ / Can I reuse the original scores?

`9.39.0-dev.5` · 本机源码集成 / Local source preview · [开发顺序](./next-stock-identity.md)

## 第一次使用

启动后[直达库存报告与补测](http://127.0.0.1:3011/benchmarks/device-check#inventory)。页面聚焦文件按钮。没有模型时，先用[随库的中断报告和补测报告](../examples/stock-replay/README.md#zh)试一遍。旧报告没有配置附档，保留原来的人工核对流程。跳转不会自动打开系统文件选择器、读取文件、发起推理或覆盖已填写的答卷。

## 下次换模型时

1. 初测前勾选「另存模型配置」，查看保存项。命令行也可使用 `--identity`。预览仅检查参数，手动运行才会写入文件。自备服务只连接回环地址。若服务可能转发到云端，先检查配置。
2. 例如指定 `--out inventory-first.json` 会另存 `inventory-first-identity.json`。已存在任一同名文件会在发送请求前退出。报告包含答案，附档包含可关联的指纹。请将两者留在本机。
3. [补测](./stock-recovery.md)时先人工确认设备、模型、量化和模板。用相同选项另存一对文件。先导入初测和补测报告，在「核对两次模型配置」中分别打开对应附档，选择「核对差异」。初测附档绑定初测原始字节，补测附档绑定补测原始字节。请勿重排或另存 JSON。
4. 发现冲突时，按「定位首个差异」核对 A、B。必须重新完整测试该配置，不能把这次的补测成绩续到旧配置上。选择另一份补测或替换附档后要重新核对。清空附档与补测可回到初测，关键题选择保留。
5. 只有记录部分匹配时，补测只供试算。目录、驻留实例和请求回包分列，双方缺失的值仍算未知。配置记录一致时仍需人工核对设备、服务与实际加载条件。文件关联无法鉴别伪造记录。

## 核对服务和生成设置

勾选「另存模型配置」后可继续勾选「记录实例、服务版本和生成参数」。命令行对应 `--identity-v2`，不与旧参数 `--identity` 并用。初测和补测选择相同的记录方式。以下第一行仅查询本机 LM Studio 目录，第二行只预览命令。请替换模型键和实例占位符。目录列出本机 ID，请勿公开。

```sh
node --import tsx scripts/compare-inventory.ts lm-studio MODEL_A ollama MODEL_B --list-instances
node --import tsx scripts/compare-inventory.ts lm-studio MODEL_A ollama MODEL_B --identity-v2 --instance-a INSTANCE_A --mode schema --order BA
```

- 同一个模型键下多个实例时，指定可调用的 `--instance-a` 或 `--instance-b`。服务不提供实例信息时手动复核。声明上限、当前加载窗口与实际请求使用的 token 数各有含义。
- 对 vLLM 兼容接口，只接受主动指定的响应别名 `--alias-a` 或 `--alias-b`。相同别名不会合并两侧。未报告的服务版本和响应制品摘要记为未知。
- 可额外指定 `--template standard|compact`、`--temperature`（0–2）、`--top-p`（大于 0 且不超过 1）、`--max-tokens`（1–1024）、`--stop line|paragraph`。小数最多四位。这里的模板指工具提交的系统指令，服务内部渲染模板仍需手动核实。记录请求设置不保证服务一定执行了这些参数。
- 预览通过后，在本机命令末尾添加 `--run --out inventory-study.json` 才会执行。更换文件名后再测。冲突、撤销和重新选档均需重新确认。命令输出含真实答案时请留在本机。
- 使用 `--identity-v2` 时，预览列出生成次数和额外查询上限。单独添加 `--warmup-only` 会立即向两侧各发送一道独立合成题，不落盘、不计分。预热命令不得带 `--run`、`--out` 或补测选项。
- 正式运行中止时，终端 `firstFailure` 显示侧别、题号、阶段、停止类型、响应进度及可确认的身份冲突原因。将同名 `*-failure.json` 与原报告一起留在本机。先打开原报告，再选「打开中断记录」。[如何判断是否可以只补测一题](./stock-interruption-validation.md)

## 窗口、输入截断和请求用时

启用扩展配置后勾选「另存窗口、请求耗时和缓存记录」。两侧期望值可分别留空。只读查询会访问本机目录，普通命令预览不会访问服务。执行前替换模型和实例占位符。示例中的期望窗口仅用于核对，不会修改服务配置。

```sh
node --import tsx scripts/compare-inventory.ts lm-studio MODEL_A ollama MODEL_B --identity-v2 --observe --instance-a INSTANCE_A --expect-context-a 8192 --expect-context-b 65536 --check-context
```

- 正式执行时去掉 `--check-context`，添加 `--run --out inventory-window.json`。如已单独预热，可加 `--after-warmup` 作为人工标注。单独的预热命令只带扩展配置，不带观察参数。更换实例、目标窗口或其他参数后，重新检查生成的命令。
- 初测与补测各用本次报告对应的 `*-observations.json`。打开原报告，展开「响应详情、上下文、用时与缓存」。补测先在补测列表中选中该次记录。每份观测文件上限 16 KiB，含原报告指纹，请留在本机。
- 在「核对另一轮的模型与环境」中提交两份完整初测、对应配置和来源，配置无已知冲突时可分别导入观测记录。换序后分别查看两轮耗时。预热状态未填时保持未知。无明确回执时，输入截断与缓存词元均显示未知。[如何复核差异及实测边界](./stock-context-validation.md)

## 复查格式和字段

如需区分空正文、结束原因和 JSON 错误，在初测或补测命令中加 `--identity-v2 --observe --explain`。请勿与 `--check-context` 或 `--warmup-only` 同用。打开对应的观测附件即可查看详情。初测、补测可分别跳到第一个可核实的错误字段。仅有格式状态的旧文件无法还原原因。[查看多轮复查步骤与证据边界](./stock-findings-validation.md)

想先验证某一条错误，可点「单题复现」。[独立实验](./stock-diagnostic-validation.md)按原顺序执行，最多生成两次。即使改参数或实验通过，也不会改写补测成绩。

需要请别人排查时，可用[诊断交接](./stock-handoff-validation.md)只导出响应和中断阶段计数。原始答卷、配置及诊断附档留在本机。

## 下次换模型

1. 没有答卷时，可先打开旧错清单核对顺序、题号、关键题和时限。读取原报告后查看变化，再决定是否应用。缩选只保留未通过、发生变化和已选关键题，可撤销。遗漏的关键题会单独列出。
2. 换了单侧模型或改了系统指令，应新建完整双侧对照。仅总预算调整时可以保留原题号。两份独立的初测通过「核对另一轮的模型与环境」查看差异，不拼接分数。来源需要人工标注。
3. 「稳定性」区域允许 2–12 份完整初测。先确认设备与配置，任一轮有缺答或不可评分时，该题退出双方分母。完全相同的原文和同分异答分别统计。每次新增记录需要重新确认。旧文件没有独立的运行 ID，因此完全相同的观测只记一次。此区域不自动读取配置附档。
4. 跨报告对照和稳定性结果不产生复访凭据。只有参与者本人完成的真实换模才进入复访核验，演练和公开题不能用于证明私人任务复用。

## Reading a retry

[Open inventory reports](http://127.0.0.1:3011/benchmarks/device-check#inventory) to use the existing file reader. The shortcut preserves drafts. It selects no files and starts no model. [Replay an older example](../examples/stock-replay/README.md#en) without attachments or inference.

For a fresh pair, enable **Save model details separately for both runs** on the original run and again on the retry. Preview before running. Replace both model placeholders with local IDs. A custom port must point to the local service you intend to use.

```sh
node --import tsx scripts/compare-inventory.ts lm-studio "MODEL_A" ollama "MODEL_B" --mode schema --timeout-ms 120000 --identity
```

Add `--run --out inventory-first.json` only when ready. This also writes `inventory-first-identity.json`. Follow the [retry procedure](./stock-recovery.md) with `--identity` and a new output name. Open both reports, then use **Compare model settings** to link the corresponding details files and check the differences.

| What you see | How to use it |
|---|---|
| Changed | Inspect the first difference. A conflict blocks the retry score and its export. Check for swapped sides. Run a fresh full test if either configuration changed. |
| Unknown | A missing field on either side cannot establish a match. Verify the actual models and device manually. Treat a combined score as provisional. |
| Same | The observed fields agree. Catalog or residency data alone cannot identify the artifact used by an individual request. |

Use `--identity-v2` on both runs for explicit LM Studio instances, declared response aliases and request settings. Use `--list-instances` to list local choices. A system prompt change requires a fresh pair. Check another original report with its own attachment and specify the source manually. The stability view requires at least two full, manually confirmed runs. It excludes tasks missing a scorable answer on either side and separates matching grades from matching text.

If a run stops, open the original report and the matching `*-failure.json` file. A missing reply does not prove the server never received the request. Check the queue before retrying. Select just the affected task to rerun both sides, then confirm the settings. Identity conflicts require a fresh comparison. A separate `--warmup-only` command sends one synthetic prompt per side immediately and saves no scores.

For local inventory runs, add `--identity-v2 --observe` and optionally `--expect-context-a N` or `--expect-context-b N`. These are manual targets. Add `--check-context` to query local services without generating answers or writing files. Remove it to preview, then supply `--run --out inventory-window.json` to run. Only add `--after-warmup` to label a run you already warmed up. Open each report’s own `*-observations.json` (up to 16 KiB) separately. Keep it private. Unknown queue, first-token, input truncation and cache values remain unknown. [See local observations and limitations](./stock-context-validation.md).

For body, finish and JSON diagnostics, opt in with `--identity-v2 --observe --explain` on an initial run or a retry. Omit `--explain` for window checks and warm-ups. Open the matching observation file to inspect the affected task. A malformed response has no reliable field attribution. The history keeps earlier errors visible after a later pass and excludes tasks skipped on retries. [Review repeated errors](./stock-findings-validation.md).

[Reproduce one failure](./stock-diagnostic-validation.md) from an error row. The independent diagnostic runs once per side and never modifies original or retry scores.

## 文件边界 / File boundaries

- `studio.stock-identity.v1` / `studio.stock-identity.v2` · `inventory.zh.1` · 4 KiB。仅显式启用，原成绩文件格式不变。额外检查计入单次和总预算，原答耗时不包含附加核查。身份冲突会使本次执行停止，不生成可用附档。
- 来源为报告文件原始字节的 SHA-256。附档按侧记录服务类型、模型标识指纹、量化与变体指纹、可用的完整制品摘要、声明上限和加载窗口。缺失字段保留 `null`。同名的两侧不会自动合并。
- Attachments contain linkable metadata, including model and file fingerprints. Keep them private. No raw IDs, paths, prompts, addresses or answers belong in the attachment. Score exports omit the attachment and its hashes.
- 手动启用后，文件缺失、过大、来源不匹配、读取中、未经确认或字段冲突时，补测不参与试算及导出。重新打开初测会清空页面中的附档、补测与关键题选择。历史文件保留兼容，页面不自动扫描相邻文件。

[本轮本机验收与未完成项 / Validation and remaining work](./stock-cycle-validation.md)
