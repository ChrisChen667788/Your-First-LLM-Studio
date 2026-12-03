# 复现《换模型，值得吗？》

本片用作者自拟的交接记录和采购收据说明三种配置选择。原始输入与判定的归档摘要保存在 [evidence.json](evidence.json)。长文答卷画面取自本机归档界面，[ui-detail.png](ui-detail.png) 保留两侧原答。开场的采购收据是根据题目排版的插画。旁白使用 Kokoro v1.0 的中文声音 `zf_xiaobei`，在本机合成。[语音模型](https://huggingface.co/hexgrad/Kokoro-82M) · [ONNX 模型与音色文件](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0)

修改 [narration.json](narration.json) 可调整每段口播和字幕。下面的命令使用 Python 3.11、Pillow、FFmpeg、`kokoro-onnx`、`soundfile`、`misaki`、`pypinyin`、`cn2an`、`jieba` 和 `ordered-set`。从本目录运行，将模型和音色参数替换为自己机器上两个文件的位置。

```sh
python narrate.py /path/to/kokoro-v1.0.onnx /path/to/voices-v1.0.bin /tmp/local-llm-film-audio
python render.py /tmp/local-llm-film-audio
```

渲染器会在上一级目录写出 MP4、JPG 封面、中文 SRT 和逐字稿。默认使用 macOS 苹方、宋体和等宽字体；也可以用 `FILM_CJK_FONT`、`FILM_SERIF_FONT` 和 `FILM_MONO_FONT` 指定本机字体文件。普通、粗体和宋体的 TTC 字面索引分别通过 `FILM_REGULAR_INDEX`、`FILM_BOLD_INDEX`、`FILM_SERIF_INDEX` 设置，单字体文件请填 0。

本次成片为 1,821 帧、24 帧/秒、1280 × 720。音频为 48 kHz 双声道 AAC，综合响度 −16.46 LUFS，真峰值 −4.18 dBTP。已完整解码片源，抽查各章节和转场，核对两侧原答与片中的分母。片中语音另用本地中文识别交叉检查了数量与结论；精确文字以同步字幕为准。
