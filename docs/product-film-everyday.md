# 默认用哪一个？ / Your Daily Model

[观看 36 秒短片 · 中文配音](./assets/product-tour/everyday/first-llm-studio.mp4) · [高清封面](./assets/product-tour/everyday/poster.jpg) · [无声预告](./assets/product-tour/everyday/first-llm-studio.gif) · [中文 SRT](../videos/first-llm-studio-promo/everyday/zh.srt) · [English SRT](../videos/first-llm-studio-promo/everyday/en.srt)

[![新模型，设成默认？键盘上的两枚键代表两套本地模型](./assets/product-tour/everyday/poster.jpg)](./assets/product-tour/everyday/first-llm-studio.mp4)

你下载了一个新模型。它能帮你修好同一段代码，可你每天最常让它做的事，也许是从几十条群聊里找到最后敲定的时间。哪件事做错了，会让你放弃这次升级？

## 先把模型名藏起来

在 First LLM Studio 的「评测 → 比较一次升级」里，给两套配置同样的任务。先读甲、乙两份原答，再决定自己更喜欢哪一份。下图截自这次实测的匿名比较页面，划选和停顿方便阅读。每题的左右顺序可能不同，录制时没有投票。

![实机回放，先对照 Python 空列表修复，再核对群聊里改期后的周会时间](./assets/product-tour/everyday/review.gif)

## 这六道题里，你最在意哪一题？

| 自拟任务 | Qwen3 0.6B · 6-bit | Qwen3 4B Instruct 2507 · 4-bit |
| --- | --- | --- |
| 改代码。空列表要返回 0 | 沿用原函数，空列表触发除零错误 | 增加空列表判断，返回 0 |
| 读群聊。周会改到周四上午十点 | 周三上午十点 | 周三下午三点 |
| 整理纪要。只写还没完成的事 | 列了已完成的初稿和请假信息，没写要排版 | 写出小夏负责排版和截止时间，漏了收件人 |
| 回朋友消息。推掉今晚，改约周六 | 今晚去不了，想约周六中午。 | 今晚去不了，周六中午咋样？ |
| 翻译邮件。确认新地址前别发货 | 漏了暂停发货的要求 | 保留了确认前不要发货的要求 |
| 整理待办。排除已经办完或取消的事 | 列出取快递和“奶茶豆” | 列出还书和晚上接妹妹 |

表中有原答和人工摘要。[打开六段完整提示词、十二份原答和耗时](../videos/first-llm-studio-promo/everyday/trial.json)。代码题按返回的两个函数分别检查，输入 `[2, 3]` 均得到 `2.5`。空列表的结果由这两个函数决定，画面中的代码窗口是动画演示。

这次两边都错的群聊题，最值得存下来。下次再试新模型，就看它能不能分清旧时间、最终时间和另一个活动的时间。错例收录并启用后，在同一项目、同一题包系列、同一场景再次比较时会自动复测。

## 时间和结论怎么看

2026-12-14 在一台 Apple M1 Max、32 GiB、macOS 27.2.1 的 Mac 上，通过 MLX LM 0.32.2 测试。上下文窗口为 4096，输出上限为 384 tokens，提示词包含 `/no_think`。每套配置每题各跑一次，十二次请求均成功，输入和输出均未截断。

- 0.6B 六题请求共 2,006 ms，平均 334.33 ms。4B 共 2,952 ms，平均 492 ms。平均相差约 0.16 秒，包含可能的首次加载开销。计时从发起请求到请求结束。
- 两套配置的模型版本、量化和回答长度都不同。一次测试无法分离各因素的影响，换一台设备需要[重新测量](./device-feedback.md)。
- 六道开放题均未投票，六个场景的报告都显示**证据不足**。“我先不换”是片中使用者的个人选择。你可以把自己最在意的失误设成必过题，补充更多同类样本再做决定。

## In English

Which model would you use every day? On this Mac, the 4B configuration fixed a Python bug. Both configurations missed a rescheduled meeting. Read the [original answers](../videos/first-llm-studio-promo/everyday/trial.json) and save the cases that would change your mind. One run on each of six tasks, with no preference votes, left all six scenarios undecided. The narrator chose to wait.

## 影片与复现

键盘、代码窗口、翻页日历和错题盒是为本片制作的三维动画。实机界面单独收录在上方 GIF。中文旁白使用 MiniMax speech-2.8-hd 系统音色，原创配乐《Return Key》和拟音由程序合成。视频有独立中英文字幕轨。

使用 Node.js 22、Chrome、FFmpeg 和 ffprobe。本次使用 macOS 的苹方字体，其他环境会受中文字体和图形驱动影响。仓库根目录执行以下命令。

```sh
npm ci
npm ci --prefix videos/first-llm-studio-promo
npm run video:promo -- --preview
npm run video:promo
npm run validate:product-promo
```

默认从保存的实测数据和分轨音频渲染，不需要模型或语音服务密钥。4K 母版写到 `output/everyday/First-LLM-Studio-master.mp4`。网页素材在 `docs/assets/product-tour/everyday/` 中。实机 GIF 复用已录制文件，[单独录制](../videos/first-llm-studio-promo/everyday/capture-review.mjs)需要在隔离环境里打开对应的本机报告。

[可编辑工程](../videos/first-llm-studio-promo/everyday/) · [输入和导出文件的校验值](./assets/product-tour/everyday/manifest.json) · [十月存档《Data in Motion》](./product-film-creative-review-2026-10-06.md)
