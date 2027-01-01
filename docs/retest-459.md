# Would you send it? · 这份回答能直接发出去吗？

**First LLM Studio · 9.459.0-dev.1 · Source preview / 源码预览**

[Quick start](../README.md#quick-start) · [快速开始](../README.zh-CN.md#快速开始) · [Run files / 实测文件](../examples/device-459/README.md) · [Checks / 验收范围](./resolve-validation.md) · [Media kit / 其他素材](./media-kit.md)

**Try it with two replies you already have.** Start the app, then open [Agent](http://127.0.0.1:3011/agent) → Retest a failure → Paste replies or open files → Paste two answers. No new generation is required. To see the paste option, start with both answer slots empty.

**用两份现成答卷试一次。** 启动后打开 [Agent](http://127.0.0.1:3011/agent) → 旧错复测 → 粘贴回答或打开文件 → 粘贴两份回答。两侧都还没选答卷时可直接粘贴。以下图片均可打开原图。

## 01 · Did 12 become 21? / 周会纪要多写了 9 台样机

The requirement is 12 devices by Tuesday evening. Both summaries read naturally. Inspect the quantity in the actual sentence, check the context and mark each answer. A confirmed high-risk error pauses the decision.

两份纪要读起来都通顺。把“周二下班前备好 12 台样机”中的数量设为关键要求，回到两边的句子核对。数字相似不代表含义一致，只有确认风险后才会暂停换模判断。

[English MP4 · 23s](./assets/retest-459/desk/review-en.mp4) · [English GIF](./assets/retest-459/desk/review-en.gif) · [中文 MP4 · 23 秒](./assets/retest-459/desk/review-zh-CN.mp4) · [中文 GIF](./assets/retest-459/desk/review-zh-CN.gif) · [Input checks / 输入核对](./start-pair-validation.md) · [Rules / 判分边界](./fact-pair-validation.md)

| English | 简体中文 |
|---|---|
| ![Paste two existing answers](./assets/retest-459/desk/paste-en.png) | ![两侧粘贴现成回答](./assets/retest-459/desk/paste-zh-CN.png) |
| ![Preview and approve each excerpt](./assets/retest-459/desk/preview-en.png) | ![核对本次允许使用的选段](./assets/retest-459/desk/preview-zh-CN.png) |
| ![Require 12 devices](./assets/retest-459/desk/rule-en.png) | ![设定数量、单位和风险](./assets/retest-459/desk/rule-zh-CN.png) |
| ![Inspect the sentence on each side](./assets/retest-459/desk/verify-en.png) | ![对照原句中的 12 和 21](./assets/retest-459/desk/verify-zh-CN.png) |
| ![Mark the candidate as failing](./assets/retest-459/desk/risk-en.png) | ![确认候选数量不符](./assets/retest-459/desk/risk-zh-CN.png) |
| ![Pause the decision on confirmed risk](./assets/retest-459/desk/pause-en.png) | ![确认业务风险，暂停换模判断](./assets/retest-459/desk/pause-zh-CN.png) |

## 02 · Change just the candidate / 保留原答，换个候选再查

Keep order `PO-0836` and **24 boxes** fixed. The first candidate said 42. The replacement says 24. Recheck both answers against both requirements. Failures drop from one to zero on this example. The result covers only the checked fields.

保留订单号与箱数两条要求，替换候选答卷。重新核对来源和选段后，两条要求在两侧共需四次判断。新候选把 42 箱改回 24 箱。未通过项从 1 减至 0，其他任务仍需另测。

[![Keep the baseline and review a new candidate / 保留原答换候选](./assets/retest-459/reuse/zh-CN-retest.gif)](./assets/retest-459/reuse/zh-CN-retest.mp4)

[中文 MP4 · 19 秒](./assets/retest-459/reuse/zh-CN-retest.mp4) · [GIF](./assets/retest-459/reuse/zh-CN-retest.gif) · [Reuse and local storage / 复用与本机保存](./repeat-pair-validation.md)

| English | 简体中文 |
|---|---|
| ![Check the original failure](./assets/retest-459/reuse/en-baseline.png) | ![确认第一份候选把 24 写成 42](./assets/retest-459/reuse/zh-CN-baseline.png) |
| ![Replace only the candidate](./assets/retest-459/reuse/en-replace.png) | ![替换候选并重新核对来源](./assets/retest-459/reuse/zh-CN-replace.png) |
| ![Recheck the replacement sentence](./assets/retest-459/reuse/en-review.png) | ![查看新候选的原句](./assets/retest-459/reuse/zh-CN-review.png) |
| ![Compare failure counts on checked rules](./assets/retest-459/reuse/en-result.png) | ![对照两次未通过项](./assets/retest-459/reuse/zh-CN-result.png) |
| ![Preview which missing checks can be resolved](./assets/retest-459/reuse/en-guidance.png) | ![先看还缺什么和需要的权限](./assets/retest-459/reuse/zh-CN-guidance.png) |
| ![Inspect the actual request records](./assets/retest-459/reuse/en-input.png) | ![补充两侧请求，核对实际输入](./assets/retest-459/reuse/zh-CN-input.png) |

**Why inspect inputs?** Pasted replies alone cannot establish that both models saw the same material. In a [scripted case](../tests/resolve-paths.browser.ts) only the candidate's completeness confirmation was missing. Rebinding the file required one more read and one more access confirmation. The guided path used the existing grant and needed neither. Both paths still require confirmation of completeness and yield the same summary.

**换模型，还是换了材料？** 只看答卷无法证明输入相同。已有授权且只漏记候选完整性时，引导可以定位到对应控件。在固定用例中，相比重新绑定文件，少读一次文件、少确认一次读取许可，仍须本人核实完整性。用户可选择仅在本次保留参照。主动保存的浏览器副本含明文规则、计数和关联指纹，请勿在规则中写入机密。

## 03 · Does waiting longer help? / 延长等待能解决问题吗？

[Open the two measured runs and recipe / 查看两轮实测和配方](../examples/device-459/README.md)

On an M1 Max with 32 GiB, local Ollama returned all four replies twice. Only **1/4** and **2/4** were correct within five seconds. Both runs stopped at the first load level. The comparison view explains why the missing windows rule out a capacity ranking.

同机两轮使用 Qwen3.5 0.8B Q8_0 处理含作废记录的中文收据。首轮两题超过时限，一题仍在等首段正文，另一题已经开始输出。试算把时限改成 30 秒，按时答对也只有 2/4。缺少后续窗口时，界面会明确提示暂不能对照。

| English | 简体中文 |
|---|---|
| ![One correct on time in the first window](./assets/retest-459/device/summary-en.png) | ![计划 16 次，首窗执行 4 次，按时答对 1 次](./assets/retest-459/device/summary-zh-CN.png) |
| ![Warmup and results by distractor length](./assets/retest-459/device/load-en.png) | ![预热耗时与干扰行数](./assets/retest-459/device/load-zh-CN.png) |
| ![Locate late answers before or after first text](./assets/retest-459/device/latency-en.png) | ![定位在首字前后超出时限的请求](./assets/retest-459/device/latency-zh-CN.png) |
| ![Try a 30-second limit without rerunning](./assets/retest-459/device/deadline-en.png) | ![试算 30 秒，原实测不变](./assets/retest-459/device/deadline-zh-CN.png) |
| ![Missing windows block the comparison](./assets/retest-459/device/compare-en.png) | ![同机复测缺少窗口，不能比较容量](./assets/retest-459/device/compare-zh-CN.png) |

### Capture notes / 取材说明

Captured on 2027-01-01 in Chromium using the local production build. Sections 01 and 02 use isolated sessions, synthetic replies and scripted keyboard decisions. Neither calls a model. The silent clips are edited for reading. Section 03 uses real inference on public synthetic tasks. Latency and deadline panels use private per-request timing locally. Screenshots show aggregate results only.

前两组为本机真实界面，使用隔离会话、合成答卷和脚本模拟的人工确认。静音视频与动图按阅读节奏剪辑，不能用于估计操作耗时。第三组为真机模型实测。跨设备独立复现、真人读屏、真实换模复访与桌面分发验收仍待完成。
