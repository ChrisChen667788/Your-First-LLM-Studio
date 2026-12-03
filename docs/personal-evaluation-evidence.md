# 个人换模实测 · Local evaluation results

2026 年 12 月 3 日，作者在 Apple Silicon Mac 上用 MLX 对同一组中文任务分别运行两个配置。下面的四次比较共保存 26 份真实原答。材料由作者自拟，覆盖原文引用、采购错例复测和 LoRA 金额抽取。点开数据，既能读到模型的原话，也能看到这次判断需要的证据。

## 四次比较

| 任务 | 基线严格通过 | 候选严格通过 | 这次能作出的判断 |
|---|---:|---:|---|
| 原文引用，每篇 12 段 | 0/4 | 4/4 | 在这四份材料上采用 4B。它按要求逐字引用；材料没有给出的编号和依据都填了 `null`。 |
| 原文引用，每篇 160 段 | 0/4 | 4/4 | 4B 在增长后的材料上仍全部通过。两档共用同四组来源，证据分别放在开头、中段、末尾或完全不给出。 |
| 再测一张旧采购单，另加一张新收据 | 0/2 | 2/2 | 4B 解除了 79 元旧错例，也答对了新收据的 36 元。该次运行缺候选的实际思考模式回执，独立新留出只有一份，场景判为「证据不足」。 |
| 同基座加 LoRA，三份新票据 | 0/3 | 0/3 | 两者均未满足规则。LoRA 三次都输出可解析对象，但金额全是字符串。已付 110 元的一题，基座把金额写成 100 并加了代码围栏，LoRA 回答了 `{"amount":"10"}`。 |

前三行比较 Qwen3-0.6B MLX 6-bit 和 Qwen3-4B-Instruct-2507 MLX 4-bit。最后一行比较同一 0.6B 基座与加载既有 incident-triage LoRA 的配置。引用任务短档实际送达 288–303 个输入 token，生效窗口 4,096；中档送达 3,162–3,177 个，生效窗口 8,192。每份引用答卷中，提交和生成器接收的输入计数相同。20–39B 模型的真机质量、内存和速度有待在对应机器上测量。

## 用自己的电脑复核

1. 下载逐题数据和核验脚本，放在同一目录。数据包含题目全文、预期对象、两侧未经改写的输出、原规则结果及 SHA-256。公开文件从作者的运行记录提取了这些字段。[逐题数据](media/personal-evaluation/data/answers.json) · [核验脚本](media/personal-evaluation/data/verify.py)
2. 运行 `python3 verify.py`。脚本无需模型和第三方库，会检查每份原答的摘要并重算严格通过数。规则要求整段输出可以解析为 JSON 对象，键集合、值及类型都正确。金额 `79` 和字符串 `"79"` 会得到不同结果。最后一列保留运行时记录的场景判定，逐题分数可以与它并列核对。
3. 想测自己的配置，可以下载独立的六题金额抽取包。每题带材料、来源组、分层和判定规则，包含实付、修订和金额缺失等情况。在带有「比较一次升级」的开发预览中可直接导入，也可在自己的评测工具里用这些材料和规则。[六题中文任务包](media/personal-evaluation/data/chinese-device-comparison.json)

## Read the results in English

The author ran four comparisons on an Apple Silicon Mac with MLX. The 26 original answers cover three scenarios, all using author-written Chinese materials. In the citation test, Qwen3-4B-Instruct-2507 (4-bit) passed four of four cases at each length. Qwen3-0.6B (6-bit) passed none. Both lengths use the same four source groups, including a document that withholds the answer.

In the second model trial, the candidate passed both the old 79-yuan failure and a new 36-yuan receipt. The report recorded “insufficient evidence” because the candidate’s actual thinking mode was unknown at the time and there was only one fresh holdout. In a separate comparison on the same 0.6B base, the LoRA produced a parseable object on all three receipts but returned every amount as a string. Both configurations failed all three strict checks.

Download the data and verifier above, then run `python3 verify.py` in their directory. With a repository checkout, run `python3 docs/media/personal-evaluation/data/verify.py` from the project root. The script verifies the answer bytes against the recorded hashes and recomputes per-answer passes. The scenario verdict is the original report’s decision under its frozen policy. The separate six-case download provides tasks and rules for your own model pair.
