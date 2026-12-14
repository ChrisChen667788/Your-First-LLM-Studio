# Demo Video Workflow / 演示视频流程

[*Your Daily Model*](./assets/product-tour/everyday/first-llm-studio.mp4) asks whether to change the default model after [six everyday tasks on one Mac](./product-film-everyday.md). The Playwright workflow below records an application walkthrough.

[《默认用哪一个？》](./assets/product-tour/everyday/first-llm-studio.mp4)用[六道本机实测题](./product-film-everyday.md)讲述一次默认模型的选择。下方的 Playwright 流程用于录制应用操作过程。

The release video workflow records a deterministic product route with Playwright, keeps the raw WebM under ignored `output/`, and publishes a compact H.264 MP4 with a SHA-256 metadata receipt.

演示视频流程使用 Playwright 录制确定性的产品路由，将原始 WebM 留在已忽略的 `output/`，再用 ffmpeg 输出附带 SHA-256 元数据回执的 H.264 MP4。

## Requirements

- The app is running at `http://localhost:3011`.
- Playwright Chromium is installed.
- `ffmpeg` and `ffprobe` are available. Override paths with `FFMPEG_PATH` and `FFPROBE_PATH` when needed.

## Commands

```bash
npm run dev
npm run video:release -- --flow agent-workbench
npm run video:release -- --flow agent-workbench --gif
```

The MP4 is written to `docs/assets/demo/agent-workbench.mp4`. The optional GIF stays under `output/demo-video/` by default because GIF files are substantially larger. Recording dimensions, route, duration, codec, file size, and digest are defined or recorded through `docs/demo-video-manifest.json` and the adjacent `.metadata.json` receipt.

MP4 输出到 `docs/assets/demo/agent-workbench.mp4`。可选 GIF 默认放在 `output/demo-video/`，避免把体积明显更大的文件直接提交到仓库。录制尺寸、路由、时长、编码、文件大小和摘要由 manifest 与相邻 metadata 回执共同记录。

Current evidence: [`agent-workbench.mp4`](./assets/demo/agent-workbench.mp4) · [`agent-workbench.mp4.metadata.json`](./assets/demo/agent-workbench.mp4.metadata.json)

## Release Check

1. Run route smoke before recording.
2. Record from a clean viewport without private API keys or user data.
3. Inspect the MP4 from beginning to end.
4. Confirm the metadata dimensions, duration, and SHA-256.
5. Keep the published MP4 below the repository large-file threshold.

## README Product Film / README 产品短片

[默认用哪一个？ / Your Daily Model](./product-film-everyday.md) · [MP4](./assets/product-tour/everyday/first-llm-studio.mp4) · [Silent GIF](./assets/product-tour/everyday/first-llm-studio.gif) · [Poster](./assets/product-tour/everyday/poster.jpg) · [Manifest](./assets/product-tour/everyday/manifest.json)

The film uses saved results. See the film notes for rendering and verification. The [UI replay](./assets/product-tour/everyday/review.gif) hides model names while you compare the original answers on a Python bug and a rescheduled meeting.

短片使用已保存的实测结果，渲染与校验方式见制作说明。[界面回放](./assets/product-tour/everyday/review.gif)隐藏了模型名称，可逐题对照 Python 空列表和群聊改期的原答。回放节奏与实际请求耗时无关。

## UI Gallery / 实机图集

Use a fresh, isolated data/workspace directory for the app before refreshing the dated UI captures. Never point the capture script at a personal or production profile. The capture script redacts absolute machine paths in UI text and fails on visible private-path/credential patterns, but the resulting images still require manual review.

先用全新的隔离数据和工作区目录运行应用，再更新带日期的界面截图。不要对个人或生产配置运行抓图脚本。脚本会替换界面文字中的本机绝对路径，并在发现可见的私有路径/密钥模式时失败；导出的图片仍需人工复查。

```bash
LOCAL_AGENT_DATA_DIR=/tmp/first-llm-studio-promo/data \
FIRST_LLM_WORKSPACE_ROOT=/tmp/first-llm-studio-promo/workspace \
./scripts/run-next.sh start 3013

PRODUCT_TOUR_BASE_URL=http://127.0.0.1:3013 npm run screenshots:product-tour
```

Use a new dated folder for each capture. Keep the [October gallery manifest](./assets/product-tour/2026-10-06/manifest.json) and the [October film archive](./product-film-creative-review-2026-10-06.md) together with their original assets.

每次抓图使用新的日期目录，保留十月的图集、短片和原始清单。
