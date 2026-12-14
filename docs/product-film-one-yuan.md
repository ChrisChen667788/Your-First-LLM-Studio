# 一元之差 / One Yuan Apart

[观看 36 秒短片 · 中文配音](./assets/product-tour/one-yuan/first-llm-studio.mp4) · [高清封面](./assets/product-tour/one-yuan/poster.jpg) · [无声预告](./assets/product-tour/one-yuan/first-llm-studio.gif) · [真实操作](./assets/product-tour/one-yuan/review.gif) · [中文 SRT](../videos/first-llm-studio-promo/one-yuan/zh.srt) · [English SRT](../videos/first-llm-studio-promo/one-yuan/en.srt)

[![新模型，值得换吗？一张退款收据穿过两只滚轮](./assets/product-tour/one-yuan/poster.jpg)](./assets/product-tour/one-yuan/first-llm-studio.mp4)

你把一份 86 元的订单交给两个本地模型。扣掉 16 元退款，一个答 69 元，另一个答 70 元。再多试三张收据，为了答对那一道题，你愿意多等多久？

Two local models read the same refund receipt. One is off by a yuan. Follow the missed case from the original answer to a LoRA check and a decision about switching. The film includes Mandarin narration and selectable English and Chinese subtitles.

## 亲手查一次

打开「评测 → 比较一次升级」，在报告里展开「LoRA 质量归因 → 逐题核对格式和业务值」。先看两边的金额，再看 JSON 格式是否合格。

![切换四张收据，选中退款题的金额差异](./assets/product-tour/one-yuan/review.gif)

2026-12-14 录制，使用本机生产构建打开 12 月 13 日保存的答卷。画面取自实际操作，调整了每步的停留时间。截图和操作回放均不能用来测算推理速度。

## 片中的数字

| 时间 | 在看什么 | 怎样核对 |
| --- | --- | --- |
| 00:00–00:09 | 收据上的一道题 | 86 元减去 16 元，实付 70 元。四张收据均为自拟题。 |
| 00:09–00:14 | 两个模型的原答 | Qwen3 0.6B 6-bit 答 69 元，Qwen3 4B Instruct 2507 4-bit 答 70 元。 |
| 00:14–00:19 | 挂载 LoRA 的效果 | 同一 0.6B 基座，加上测试适配器后，格式合格 4/4、金额正确 3/4。退款题仍错。[LoRA 摘要](./assets/decision-2026-12-13/lora-summary.json) |
| 00:19–00:26 | 质量和等待 | 两侧分别答对 3 和 4 道题。四次请求的合计耗时从 565 增至 1,564 毫秒，相差 999 毫秒。按这次预设条件，结论为保留当前配置。[换模摘要](./assets/decision-2026-12-13/model-summary.json) |
| 00:26–00:36 | 留下错题 | 将错例保存并启用。下次在同一项目、题包系列和场景内运行比较，系统会重新带入这些题。在跑前预览中能检查复测范围。 |

[完整实测与原始截图](./decision-report-2026-12-13.md) · 2026-12-13，M1 Max 32 GiB，MLX，四个独立来源。这里只展示最后一轮的单机实测。更换任务、量化和设备后请重新测量。[欢迎在其他设备上复测](./device-feedback.md)。

The two timing bars sum four requests per model on a single M1 Max. The extra 999 ms is the difference between those totals. This example supports a decision about these four tasks only. No new inference or cross-device comparison was performed for the film.

## 制作与复现

短片于 2026-12-14 制作。纸带、滚轮、数字翻牌和卡片盒是为本片制作的三维动画。片中两张翻牌的提示音相差半音，对应 MIDI 音高 69 和 70。配乐、机械声和纸张拟音由本地程序合成。旁白由 MiniMax Speech 2.8 HD 的系统音色生成。工程包含七句分轨和混音脚本，重新制作无需密钥。

在仓库根目录使用 Node 22、Chrome、FFmpeg 和 FFprobe。原片在 macOS 上使用苹方、Manrope 和 IBM Plex Mono。其他系统的中文字体和图形驱动可能影响换行与材质。

```sh
npm ci
npm ci --prefix videos/first-llm-studio-promo
npm run video:promo -- --preview
npm run video:promo
npm run validate:product-promo
```

- 预览、检查记录、4K 母版和混音保存在 `output/one-yuan/`。默认导出双字幕轨的 1080p MP4、预告 GIF 和封面至 `docs/assets/product-tour/one-yuan/`。
- [真实操作回放脚本](../videos/first-llm-studio-promo/one-yuan/capture-review.mjs)独立运行，需要包含这四道公开收据题的本地报告。请使用隔离数据目录并逐帧复查后再公开。默认渲染复用已有的操作 GIF，不读取本地报告。
- [可编辑工程](../videos/first-llm-studio-promo/one-yuan/) · [导出文件和输入校验值](./assets/product-tour/one-yuan/manifest.json) · [上版短片《Data in Motion》](./product-film-creative-review-2026-10-06.md)
