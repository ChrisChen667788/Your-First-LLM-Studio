# 多等 2.737 秒，值得吗？ / Is the extra 2.737 seconds worth it?

**这次先不换。** 在一份交接记录里，4B 补齐了 0.8B 漏掉的字段。把档案室改成器材室，两边都交出了错误的编号。先把这道题留作回归，再用没见过的材料确认。

**Keep testing before switching.** The 4B model returned a required field that the 0.8B model missed. Both picked up the wrong room’s code when the requested code was absent. Save that failure and check fresh records before changing the default.

[复测步骤 / Reproduce](./continuation-w07-w14-2026-12-26.md) · [设备反馈 / Test on another device](./device-feedback.md) · [PNG SHA-256](./assets/local-evaluation-2026-12-26/SHA256SUMS)

## 01　先核对原答 / Inspect the exact answer

要求只返回带有 `answer` 和 `quote` 的 JSON 对象。第 3 题把编号放在文章末尾。两边都引用了正确原句，0.8B 只返回了 `quote`。这一题从发出请求到收到完整答复，分别等了 657 ms 和 3,394 ms。可在原答下方收录错例，下次换模型时再测。

The code appears at the end of the record. Both models quoted it correctly. Only 4B returned both required fields. The extra wait is for this one request. Use **Save this answer for retesting** to keep the example. [English interface](./assets/local-evaluation-2026-12-26/answers-en.png)

![第 3 题原文、两个 JSON 答案与字段差异 / Side-by-side field comparison](./assets/local-evaluation-2026-12-26/case-3-zh.png)

## 02　删掉正确答案 / Remove the evidence

第 4 题里只有器材室的编号。按要求，两个字段都应为 `null`。两边都引用了器材室。4B 还多加了 Markdown 代码围栏，所以页面先标出格式错误。只看错误标签容易漏掉更重要的事实错误。

Only the equipment room has a code in this variant. Both fields should be `null` for the archive room. The 4B response fails the JSON check first. Reading the text also reveals the unsupported answer.

![没有目标编号时，两边都取了另一间房的编号 / Both models chose the wrong room](./assets/local-evaluation-2026-12-26/case-4-zh.png)

## 03　决定前还缺什么 / Check the evidence

同一份材料变换四次，只算一个来源。这次严格通过数为 0/4 和 1/4，独立留出来源为零。按当前设置，若每份新材料各出一题，两侧各跑一轮，补齐三个来源需要 6 次调用。

Four variants share a single source. Neither model has been checked on unseen records here. The report estimates six calls for three fresh sources under these settings.

![已见私题、新私题、公开题与补测成本 / Known tasks, fresh tasks and the cost of a follow-up](./assets/local-evaluation-2026-12-26/decision-zh.png)

## 04　只改窗口 / Change only the context limit

在原报告点「沿用题包换模型」，保留两份配置，把窗口从 4,096 调到 8,192。每次实际输入只有 267 tokens。两档窗口的严格通过数相同。这个短例子不能检验长上下文上限。

Reuse the task pack and compare each model with its own earlier run. Both settings fit the entire input. Increasing the limit left the pass counts unchanged. This short task says little about long-context capacity.

![逐模型核对输入、证据位置和两档窗口 / Matched inputs across two window settings](./assets/local-evaluation-2026-12-26/context-en.png)

## 05　算清等待成本 / Separate startup from response time

8,192 窗口下，每份配置各完成四次请求。平均首字等待约 641 和 1,648 ms，平均整题约 872 和 3,118 ms。冷加载单列。MLX 分配器峰值只反映这一部分内存。

At the larger window setting, each model returned four responses. Average time to first visible text and time to completion are reported separately. Cold load is listed on its own. MLX peak covers allocator usage only.

![冷加载、首字、整题耗时和分配器峰值 / Response latency and MLX allocator peaks](./assets/local-evaluation-2026-12-26/timing-en.png)

## 06　按时答对几题 / Count useful responses

另一次本机 Ollama 检查使用 `qwen3.5:0.8b`，一次只发一个请求。运行 A 收到 12 份答复，5 秒内答对 6 题，全部是短题。长题 0/6。图上半部是另一组四条件对照，3/8 按时正确，两组分开看。

Run A returned all 12 responses. Only six met both the answer rule and the five-second deadline. All six were short tasks. The four-condition comparison above it is a separate run. Single-request measurements cannot establish concurrency capacity.

![运行 A 完成 12 次、按时正确 6 次 / Completed versus correct within budget](./assets/local-evaluation-2026-12-26/device-zh.png)

## 07　LoRA 改善了什么 / Check the adapter

同一退款题，种子 17 返回裸 JSON，种子 43 把 JSON 包进了代码围栏。后一组能读到 110，但规则要求程序直接解析，因此业务值记为未知。挂载前后严格通过数均为 1/9。卸载后 9 份原答均恢复。

The refund should be 110. Seed 17 produced a JSON object. Seed 43 added Markdown fences in all three runs, so the strict parser left the business value unverified. Both base and adapter passed 1/9. All nine answers matched the base after unloading.

![种子 17 的基座、挂载与卸载结果 / Seed 17 passes in all three states](./assets/local-evaluation-2026-12-26/lora-pass-zh.png)

![种子 43 的相同任务与格式错误 / Seed 43 fails the format rule in all three states](./assets/local-evaluation-2026-12-26/lora-error-en.png)

## 08　换种语言复测 / Prepare a bilingual check

在「换模评测 → 查找公开题库」选择本机已有的 Belebele 英语和简体中文题包。每种语言 5 题、两份模型各一轮，预计 20 次调用。这里展示运行前的预算。公开题单独统计。

Select installed English and Simplified Chinese Belebele packs in **Find public tests**. Five questions per language across two models would take 20 calls in one round. This is the setup screen. No bilingual score was measured here.

![已安装的双语题库和预计调用数 / Installed packs and planned calls](./assets/local-evaluation-2026-12-26/catalog-en.png)

## 实测范围 / Scope

2026-12-26 · Apple M1 Max · 32 GiB · 本机网页候选。上述截图来自同一天的实测回放和本机题库，保留界面原文。问答使用合成材料。网页配对使用 Qwen3.5 0.8B、4B 的 MLX 4-bit 配置，输出上限 96 tokens，共 16 次推理。LoRA 为 0.8B 的小规模验证，11 条训练、1 条验证、第 11 步检查点、3 道留出题各跑 3 个种子。没有跨设备或独立复现结论。

Original browser captures of the local web preview, using saved results from this Mac and its installed catalog. The paired run used synthetic records, two Qwen3.5 MLX 4-bit configurations, four variants and two window sizes, with a 96-token output cap. The 0.8B LoRA check used 11 training items, one validation item and checkpoint 11. Three seeds per held-out task still give only three distinct sources. Results apply to this device and these runs.
